/**
 * Une page (onglet) pilotée comme par un humain.
 *
 * Domaines CDP utilisés : Page, DOM (requêtes ponctuelles), Accessibility, Input,
 * et Runtime.evaluate uniquement dans un monde isolé (invisible pour les scripts du site).
 * Jamais Runtime.enable, jamais d'injection dans le monde principal.
 */
import { Connection } from "./connection.ts";
import { type AXNode, type SnapshotOptions, capLines, diffLines, parseRef, renderSnapshot } from "./snapshot.ts";
import { type Point, mousePath, pickPointInBox } from "../human/mouse.ts";
import { charDef, interKeyDelay, keyDef, keyHold } from "../human/keyboard.ts";
import { humanDelay, sleep, uniform } from "../human/random.ts";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GotoOptions {
  waitUntil?: "load" | "DOMContentLoaded" | "networkIdle";
  timeoutMs?: number;
}

/** État à conserver entre deux processus (CLI) : position du curseur, derniers instantanés. */
export interface PageState {
  mouse?: Point;
  lastSnapshot?: { full?: string[]; interactive?: string[] };
}

export interface ActResult<T> {
  value: T;
  /** true si l'action a déclenché le chargement d'un nouveau document. */
  navigated: boolean;
}

export interface ClickResult {
  ref: string;
  point: Point;
  /** false si un autre élément recouvrait le point au moment du clic. */
  hit: boolean;
}

export class Page {
  private mouse: Point = { x: 0, y: 0 };
  /** Dernier instantané par mode (complet / interactif), pour diff(). */
  private lastSnapshot = new Map<boolean, string[]>();
  private isolatedId: number | undefined;

  private constructor(
    readonly conn: Connection,
    readonly sessionId: string,
    readonly targetId: string,
  ) {}

  static async attach(conn: Connection, targetId: string, state?: PageState): Promise<Page> {
    const { sessionId } = await conn.send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
    const page = new Page(conn, sessionId, targetId);
    await page.send("Page.enable");
    await page.send("Page.setLifecycleEventsEnabled", { enabled: true });
    // Le monde isolé meurt avec le document : on l'oublie à chaque navigation du cadre principal.
    conn.on("Page.frameNavigated", (e) => { if (!e.frame.parentId) page.isolatedId = undefined; }, sessionId);
    if (state) page.importState(state);
    if (!state?.mouse) {
      const vp = await page.viewport();
      // Le curseur part d'un endroit plausible, pas de (0,0).
      page.mouse = { x: Math.round(uniform(0.3, 0.7) * vp.width), y: Math.round(uniform(0.3, 0.7) * vp.height) };
    }
    return page;
  }

  exportState(): PageState {
    return {
      mouse: { ...this.mouse },
      lastSnapshot: { full: this.lastSnapshot.get(false), interactive: this.lastSnapshot.get(true) },
    };
  }

  importState(s: PageState): void {
    if (s.mouse) this.mouse = { ...s.mouse };
    if (s.lastSnapshot?.full) this.lastSnapshot.set(false, s.lastSnapshot.full);
    if (s.lastSnapshot?.interactive) this.lastSnapshot.set(true, s.lastSnapshot.interactive);
  }

  /**
   * Exécute une action puis attend que la page se stabilise : si un chargement
   * a démarré (clic sur un lien, envoi de formulaire), on attend sa fin.
   */
  async act<T>(fn: () => Promise<T>, opts: { settleMs?: number; timeoutMs?: number } = {}): Promise<ActResult<T>> {
    const { frameId } = await this.mainFrame();
    // Plusieurs signaux, car Chrome en déprécie et en ajoute selon les versions
    // (frameStartedLoading est déprécié, frameStartedNavigating est récent).
    let pending = false; // une navigation est demandée ou en cours
    let committed = false; // un nouveau document a remplacé l'ancien
    let requestedAt = 0;
    const main = (e: any) => (e.frameId ?? e.frame?.id) === frameId;
    const offs = [
      this.conn.on("Page.frameRequestedNavigation", (e) => { if (main(e)) { pending = true; requestedAt = Date.now(); } }, this.sessionId),
      this.conn.on("Page.frameStartedNavigating", (e) => { if (main(e)) pending = true; }, this.sessionId),
      this.conn.on("Page.frameStartedLoading", (e) => { if (main(e)) pending = true; }, this.sessionId),
      this.conn.on("Page.frameNavigated", (e) => { if (!e.frame.parentId && e.type !== "BackForwardCacheRestore") { committed = true; pending = true; } }, this.sessionId),
      this.conn.on("Page.lifecycleEvent", (e) => { if (e.frameId === frameId && e.name === "load" && committed) pending = false; }, this.sessionId),
      this.conn.on("Page.frameStoppedLoading", (e) => { if (main(e) && committed) pending = false; }, this.sessionId),
    ];
    try {
      const value = await fn();
      await sleep(opts.settleMs ?? 400);
      const deadline = Date.now() + (opts.timeoutMs ?? 15_000);
      while (pending && Date.now() < deadline) {
        // Navigation demandée mais jamais engagée (annulée, téléchargement…) : on n'attend pas 15 s.
        if (!committed && requestedAt && Date.now() - requestedAt > 5000) break;
        await sleep(100);
      }
      if (committed) await sleep(250); // rendu après chargement
      return { value, navigated: committed };
    } finally {
      offs.forEach((off) => off());
    }
  }

  async title(): Promise<string> {
    return this.evaluateIsolated<string>("document.title");
  }

  send<T = any>(method: string, params: object = {}, timeoutMs?: number): Promise<T> {
    return this.conn.send<T>(method, params, this.sessionId, timeoutMs);
  }

  // --- Navigation --------------------------------------------------------------

  async goto(url: string, opts: GotoOptions = {}): Promise<void> {
    const waitUntil = opts.waitUntil ?? "load";
    const timeoutMs = opts.timeoutMs ?? 30_000;
    const { frameId } = await this.mainFrame();
    const res = await this.send<{ loaderId?: string; errorText?: string }>("Page.navigate", { url });
    if (res.errorText) throw new Error(`navigation vers ${url} : ${res.errorText}`);
    if (!res.loaderId) return; // navigation dans le même document (#ancre)
    await this.conn.waitFor(
      "Page.lifecycleEvent",
      this.sessionId,
      timeoutMs,
      (e) => e.frameId === frameId && e.loaderId === res.loaderId && e.name === waitUntil,
    );
  }

  async url(): Promise<string> {
    const { frameTree } = await this.send("Page.getFrameTree");
    return frameTree.frame.url;
  }

  // --- Lecture (économe en tokens) ---------------------------------------------

  /** Arbre d'accessibilité compact, avec des refs cliquables. */
  async snapshot(opts: SnapshotOptions = {}): Promise<string> {
    const lines = await this.snapshotLines(opts);
    this.lastSnapshot.set(!!opts.interactiveOnly, lines);
    return capLines(lines, opts.maxChars ?? 12_000);
  }

  /** Seulement ce qui a changé depuis le dernier snapshot()/diff() du même mode. */
  async diff(opts: SnapshotOptions = {}): Promise<string> {
    const lines = await this.snapshotLines(opts);
    const out = diffLines(this.lastSnapshot.get(!!opts.interactiveOnly) ?? [], lines);
    this.lastSnapshot.set(!!opts.interactiveOnly, lines);
    return capLines(out.split("\n"), opts.maxChars ?? 6_000);
  }

  /** Texte visible de la page (innerText), tronqué. Le moins cher pour « lire ». */
  async text(maxChars = 8_000): Promise<string> {
    const t = await this.evaluateIsolated<string>("document.body ? document.body.innerText : ''");
    const clean = t.replace(/\n{3,}/g, "\n\n").trim();
    return clean.length > maxChars ? `${clean.slice(0, maxChars)}\n… (tronqué)` : clean;
  }

  /** Capture JPEG réduite, à garder pour les cas bloquants. Renvoie du base64. */
  async screenshot(opts: { maxWidth?: number; quality?: number } = {}): Promise<string> {
    const m = await this.send("Page.getLayoutMetrics");
    const v = m.cssVisualViewport;
    const scale = Math.min(1, (opts.maxWidth ?? 800) / v.clientWidth);
    const { data } = await this.send<{ data: string }>("Page.captureScreenshot", {
      format: "jpeg",
      quality: opts.quality ?? 50,
      clip: { x: v.pageX, y: v.pageY, width: v.clientWidth, height: v.clientHeight, scale },
    });
    return data;
  }

  /**
   * Évalue une expression dans un monde isolé : même DOM, mais globals séparés,
   * donc invisible pour les scripts du site.
   */
  async evaluateIsolated<T = unknown>(expression: string): Promise<T> {
    const run = async () =>
      this.send("Runtime.evaluate", { expression, contextId: await this.isolatedContext(), returnByValue: true, awaitPromise: true });
    let r;
    try {
      r = await run();
    } catch {
      this.isolatedId = undefined; // contexte périmé : on en recrée un
      r = await run();
    }
    if (r.exceptionDetails) throw new Error(`evaluateIsolated : ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result.value as T;
  }

  // --- Actions -----------------------------------------------------------------

  async click(ref: string, opts: { clickCount?: number } = {}): Promise<ClickResult> {
    const nodeId = parseRef(ref);
    const box = await this.scrollIntoView(nodeId);
    let point = pickPointInBox(box);
    await this.moveTo(point, box.width);
    let hit = await this.isHittable(nodeId, point);
    if (!hit) {
      // Un bandeau ou un overlay gêne peut-être : on retente un autre point de l'élément.
      point = pickPointInBox(await this.box(nodeId));
      await this.moveTo(point, box.width);
      hit = await this.isHittable(nodeId, point);
    }
    await sleep(humanDelay(90, 40, 30));
    const clickCount = opts.clickCount ?? 1;
    for (let i = 1; i <= clickCount; i++) {
      await this.mouseEvent("mousePressed", point, { button: "left", buttons: 1, clickCount: i });
      await sleep(humanDelay(85, 25, 40));
      await this.mouseEvent("mouseReleased", point, { button: "left", buttons: 0, clickCount: i });
      if (i < clickCount) await sleep(humanDelay(110, 30, 60));
    }
    return { ref, point, hit };
  }

  async hover(ref: string): Promise<void> {
    const nodeId = parseRef(ref);
    const box = await this.scrollIntoView(nodeId);
    await this.moveTo(pickPointInBox(box), box.width);
  }

  /** Clique dans le champ, vide-le si demandé, puis tape le texte. */
  async fill(ref: string, text: string, opts: { clear?: boolean } = {}): Promise<void> {
    await this.click(ref);
    if (opts.clear ?? true) {
      await this.press("a", { ctrl: true });
      await sleep(humanDelay(120));
      await this.press("Backspace");
      await sleep(humanDelay(200));
    }
    await this.type(text);
  }

  /** Tape au clavier dans l'élément qui a le focus. */
  async type(text: string, opts: { wpm?: number } = {}): Promise<void> {
    let prev: string | undefined;
    for (const ch of text) {
      if (prev !== undefined) await sleep(interKeyDelay(prev, opts.wpm));
      if (ch === "\n") await this.press("Enter");
      else {
        const k = charDef(ch);
        const shift = /^[A-Z]$/.test(ch);
        await this.keyEvent("keyDown", k, shift ? 8 : 0);
        await sleep(keyHold());
        await this.keyEvent("keyUp", k, shift ? 8 : 0);
      }
      prev = ch;
    }
  }

  async press(key: string, mods: { ctrl?: boolean; shift?: boolean; alt?: boolean; meta?: boolean } = {}): Promise<void> {
    const modifiers = (mods.alt ? 1 : 0) | (mods.ctrl ? 2 : 0) | (mods.meta ? 4 : 0) | (mods.shift ? 8 : 0);
    const k = keyDef(key);
    // Avec Ctrl/Meta, la touche ne produit pas de texte.
    const def = modifiers & 6 ? { ...k, text: undefined } : k;
    await this.keyEvent("keyDown", def, modifiers);
    await sleep(keyHold());
    await this.keyEvent("keyUp", def, modifiers);
  }

  /** Défile à la molette, par crans, à la position actuelle du curseur. */
  async scroll(deltaY: number): Promise<void> {
    const notch = 100;
    let remaining = deltaY;
    while (Math.abs(remaining) >= notch / 2) {
      const step = Math.sign(remaining) * notch;
      await this.mouseEvent("mouseWheel", this.mouse, { deltaX: 0, deltaY: step });
      remaining -= step;
      await sleep(humanDelay(70, 30, 20));
      if (Math.random() < 0.1) await sleep(uniform(200, 600)); // pause de lecture
    }
  }

  // --- Interne -----------------------------------------------------------------

  private async snapshotLines(opts: SnapshotOptions): Promise<string[]> {
    const { nodes } = await this.send<{ nodes: AXNode[] }>("Accessibility.getFullAXTree");
    return renderSnapshot(nodes, opts);
  }

  private async mainFrame(): Promise<{ frameId: string }> {
    const { frameTree } = await this.send("Page.getFrameTree");
    return { frameId: frameTree.frame.id };
  }

  private async isolatedContext(): Promise<number> {
    if (this.isolatedId !== undefined) return this.isolatedId;
    const { frameId } = await this.mainFrame();
    const { executionContextId } = await this.send("Page.createIsolatedWorld", { frameId, worldName: "__farm" });
    this.isolatedId = executionContextId;
    return executionContextId;
  }

  async viewport(): Promise<{ width: number; height: number }> {
    const m = await this.send("Page.getLayoutMetrics");
    return { width: m.cssLayoutViewport.clientWidth, height: m.cssLayoutViewport.clientHeight };
  }

  /** Boîte de l'élément dans le viewport (coordonnées CSS). */
  async box(backendNodeId: number): Promise<Box> {
    const { quads } = await this.send<{ quads: number[][] }>("DOM.getContentQuads", { backendNodeId });
    const q = quads.find((q) => q.length === 8);
    if (!q) throw new Error(`élément e${backendNodeId} sans surface visible`);
    const xs = [q[0]!, q[2]!, q[4]!, q[6]!];
    const ys = [q[1]!, q[3]!, q[5]!, q[7]!];
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  }

  private async scrollIntoView(backendNodeId: number): Promise<Box> {
    let box = await this.box(backendNodeId);
    const vp = await this.viewport();
    const margin = 40;
    const visible = (b: Box) => b.y >= margin && b.y + b.height <= vp.height - margin && b.x >= 0 && b.x + b.width <= vp.width;
    if (visible(box)) return box;

    // Curseur dans la page avant de tourner la molette.
    if (this.mouse.x < 0 || this.mouse.x > vp.width || this.mouse.y < 0 || this.mouse.y > vp.height) {
      await this.moveTo({ x: Math.round(vp.width * uniform(0.35, 0.65)), y: Math.round(vp.height * uniform(0.4, 0.6)) });
    }
    for (let i = 0; i < 6 && !visible(box); i++) {
      const target = box.y + box.height / 2 - vp.height * uniform(0.35, 0.55);
      const before = box.y;
      await this.scroll(target);
      await sleep(humanDelay(250, 80, 120)); // laisse finir le défilement fluide
      box = await this.box(backendNodeId);
      if (Math.abs(box.y - before) < 2) break; // la molette ne fait plus rien (conteneur, fin de page)
    }
    if (!visible(box)) {
      await this.send("DOM.scrollIntoViewIfNeeded", { backendNodeId });
      await sleep(humanDelay(200));
      box = await this.box(backendNodeId);
    }
    return box;
  }

  /** Vérifie, depuis le monde isolé, que le point tombe bien sur l'élément (ou un descendant). */
  private async isHittable(backendNodeId: number, p: Point): Promise<boolean> {
    try {
      const executionContextId = await this.isolatedContext();
      const { object } = await this.send("DOM.resolveNode", { backendNodeId, executionContextId });
      const r = await this.send("Runtime.callFunctionOn", {
        objectId: object.objectId,
        functionDeclaration: `function (x, y) {
          const el = document.elementFromPoint(x, y);
          return !!el && (el === this || this.contains(el) || (el.closest && el.closest('label')?.control === this));
        }`,
        arguments: [{ value: p.x }, { value: p.y }],
        returnByValue: true,
      });
      await this.send("Runtime.releaseObject", { objectId: object.objectId }).catch(() => {});
      return r.result.value === true;
    } catch {
      return true; // dans le doute, on clique quand même
    }
  }

  private async moveTo(to: Point, targetWidth = 40): Promise<void> {
    for (const p of mousePath(this.mouse, to, { targetWidth })) {
      await sleep(p.dt);
      await this.mouseEvent("mouseMoved", p, { buttons: 0 });
      this.mouse = { x: p.x, y: p.y };
    }
  }

  private mouseEvent(type: string, p: Point, extra: object = {}) {
    return this.send("Input.dispatchMouseEvent", { type, x: p.x, y: p.y, pointerType: "mouse", ...extra });
  }

  private keyEvent(type: "keyDown" | "keyUp", k: { key: string; code: string; keyCode: number; text?: string }, modifiers: number) {
    return this.send("Input.dispatchKeyEvent", {
      type,
      key: k.key,
      code: k.code,
      windowsVirtualKeyCode: k.keyCode,
      nativeVirtualKeyCode: k.keyCode,
      modifiers,
      ...(type === "keyDown" && k.text ? { text: k.text, unmodifiedText: k.text.toLowerCase() } : {}),
    });
  }
}
