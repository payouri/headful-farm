/**
 * Session d'agent pour la CLI : chaque commande est un processus court qui se reconnecte
 * en CDP (quelques ms). Ce qui doit survivre entre deux commandes est gardé sur disque :
 *   session.json            onglet courant, position du curseur
 *   snapshots/full.txt      dernier instantané complet        } pour `diff`
 *   snapshots/interactive.txt  dernier instantané interactif  }
 * Les sorties volumineuses (instantané entier, texte, capture) sont aussi écrites dans
 * le dossier du profil : la commande n'en affiche qu'un extrait et le chemin du fichier.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Browser } from "../browser.ts";
import type { Page, PageState } from "../cdp/page.ts";
import type { Point } from "../human/mouse.ts";
import type { Farm } from "./index.ts";
import { touchLease } from "./lease.ts";
import { writeJson } from "./store.ts";

interface SessionFile {
  targetId?: string;
  mouse?: Point;
}

export interface AgentSession {
  profile: string;
  /** Navigateur du profil (chrome, chromium, cft). */
  browserKind: string;
  browserVersion?: string;
  /** Dossier racine des profils (où vit le journal). */
  root: string;
  page: Page;
  browser: Browser;
  /** Dossier où écrire les sorties volumineuses. */
  outDir: string;
  selectTab(index: number): Promise<Page>;
  close(): void;
}

export async function openSession(
  farm: Farm,
  name: string,
  opts: { holder: string; ttlMs: number },
): Promise<AgentSession> {
  touchLease(farm.store, name, opts.holder, opts.ttlMs);
  const endpoint = await farm.start(name); // idempotent : lance le profil s'il dort

  const dir = farm.store.dir(name);
  const snapDir = join(dir, "snapshots");
  mkdirSync(snapDir, { recursive: true });
  const sessionFile = join(dir, "session.json");
  const saved: SessionFile = existsSync(sessionFile) ? JSON.parse(readFileSync(sessionFile, "utf8")) : {};

  const readLines = (f: string) => (existsSync(join(snapDir, f)) ? readFileSync(join(snapDir, f), "utf8").split("\n").filter(Boolean) : undefined);
  const state: PageState = {
    mouse: saved.mouse,
    lastSnapshot: { full: readLines("full.txt"), interactive: readLines("interactive.txt") },
  };

  const browser = await Browser.connect(endpoint);
  const tabs = await browser.tabs();
  const target = tabs.find((t) => t.targetId === saved.targetId) ?? tabs[0];
  let page = target ? await browser.attach(target.targetId, state) : await browser.newPage();
  // Onglet changé : les anciens instantanés ne valent plus rien pour le diff.
  if (target && target.targetId !== saved.targetId) page.importState({ mouse: saved.mouse, lastSnapshot: { full: [], interactive: [] } });

  const cfg = farm.store.get(name);
  const session: AgentSession = {
    profile: name,
    browserKind: cfg.browser ?? "chrome",
    browserVersion: farm.store.state(name).browserVersion,
    root: farm.store.root,
    get page() {
      return page;
    },
    browser,
    outDir: dir,
    async selectTab(index: number) {
      const list = await browser.tabs();
      const t = list[index];
      if (!t) throw new Error(`pas d'onglet ${index} (${list.length} ouverts)`);
      page = await browser.attach(t.targetId, { mouse: page.exportState().mouse });
      await browser.conn.send("Target.activateTarget", { targetId: t.targetId });
      return page;
    },
    close() {
      const st = page.exportState();
      writeJson(sessionFile, { targetId: page.targetId, mouse: st.mouse } satisfies SessionFile);
      if (st.lastSnapshot?.full) writeFileSync(join(snapDir, "full.txt"), st.lastSnapshot.full.join("\n"));
      if (st.lastSnapshot?.interactive) writeFileSync(join(snapDir, "interactive.txt"), st.lastSnapshot.interactive.join("\n"));
      browser.close();
    },
  };
  return session;
}
