/**
 * Commandes navigateur de la CLI, pensées pour un agent qui a un shell (Claude Code…).
 *
 * Principes, pour dépenser peu de tokens :
 * - chaque action affiche seulement ce qui a changé (diff des éléments interactifs),
 *   ou, si elle a changé de page, l'URL, le titre et les éléments interactifs ;
 * - toute sortie est plafonnée ; le contenu complet part dans un fichier dont le chemin est affiché ;
 * - pas de schéma d'outils à charger : le SKILL.md décrit les commandes, lu seulement si besoin.
 */
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { ActResult, Page } from "./cdp/page.ts";
import { type Farm, openSession } from "./farm/index.ts";
import type { AgentSession } from "./farm/session.ts";
import { appendEvent, detectIncident } from "./farm/journal.ts";

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname || url.split(":")[0];
  } catch {
    return "";
  }
};

/**
 * À chaque nouvelle page : on la compte dans le journal et on cherche les incidents
 * évidents (captcha, vérification, blocage). Renvoie un avertissement à afficher, ou "".
 */
async function recordPage(s: AgentSession): Promise<string> {
  const info = await s.page.evaluateIsolated<{ url: string; title: string; text: string; iframes: string }>(`({
    url: location.href,
    title: document.title,
    text: (document.body ? document.body.innerText : '').slice(0, 3000),
    iframes: [...document.querySelectorAll('iframe')].map(f => f.src + ' ' + (f.title || '')).join(' '),
  })`);
  const base = { profile: s.profile, browser: s.browserKind, version: s.browserVersion, site: hostOf(info.url) };
  appendEvent(s.root, { ...base, kind: "page" });
  const hit = detectIncident(info);
  if (!hit) return "";
  appendEvent(s.root, { ...base, kind: "incident", type: hit.type, auto: true, note: hit.reason });
  return `⚠ incident probable : ${hit.type} (${hit.reason}). Arrête-toi et préviens l'humain. ` +
    `Faux positif ? farm incident ${s.profile} --undo\n`;
}

type Flags = Record<string, string | boolean | undefined>;

const num = (v: unknown, d: number) => (v === undefined ? d : Number(v));

function parseDuration(s: string): number {
  const m = /^(\d+)\s*(s|m|h)?$/.exec(s.trim());
  if (!m) throw new Error(`durée invalide : ${s} (ex. 30s, 10m, 2h)`);
  return Number(m[1]) * { s: 1e3, m: 6e4, h: 36e5 }[(m[2] ?? "m") as "s" | "m" | "h"];
}

/** Plafonne une sortie ; au-delà, le texte complet est écrit dans `spill`. */
function cap(text: string, max: number, spill: string): string {
  if (text.length <= max) return text;
  writeFileSync(spill, text);
  const cut = text.lastIndexOf("\n", max);
  const head = text.slice(0, cut > max * 0.5 ? cut : max);
  return `${head}\n… (+${text.length - head.length} caractères, complet dans ${spill})`;
}

function need(v: string | undefined, usage: string): string {
  if (!v) throw new Error(usage);
  return v;
}

async function withSession(farm: Farm, name: string | undefined, f: Flags, fn: (s: AgentSession) => Promise<string>) {
  const n = need(name, "nom de profil manquant");
  const holder = String(f.as ?? process.env.FARM_HOLDER ?? "cli");
  const ttlMs = parseDuration(String(f.ttl ?? process.env.FARM_LEASE_TTL ?? "10m"));
  const s = await openSession(farm, n, { holder, ttlMs });
  try {
    const out = await fn(s);
    if (out) console.log(out);
  } finally {
    s.close();
  }
}

/** Ce qu'on montre après une action : la nouvelle page, ou seulement ce qui a changé. */
async function report(s: AgentSession, r: ActResult<unknown>, f: Flags, prefix = ""): Promise<string> {
  if (f.quiet) return ((r.navigated ? await recordPage(s).catch(() => "") : "") + prefix).trim();
  const page = s.page;
  const max = num(f.max, 3000);
  if (r.navigated) {
    const warning = await recordPage(s).catch(() => "");
    const head = `→ ${await page.url()} « ${await page.title()} »`;
    const snap = await page.snapshot({ interactiveOnly: true, maxChars: 1e9 });
    return warning + prefix + head + "\n" + cap(snap, max, join(s.outDir, "snapshot.txt"));
  }
  const d = await page.diff({ interactiveOnly: true, maxChars: 1e9 });
  return prefix + cap(d, Math.min(max, 1500), join(s.outDir, "diff.txt"));
}

function parseKey(spec: string): { key: string; mods: { ctrl?: boolean; shift?: boolean; alt?: boolean; meta?: boolean } } {
  const parts = spec.split("+");
  const key = parts.pop()!;
  const m = parts.map((p) => p.toLowerCase());
  return {
    key: key.length === 1 && m.length ? key.toLowerCase() : key,
    mods: { ctrl: m.includes("ctrl") || m.includes("control"), shift: m.includes("shift"), alt: m.includes("alt"), meta: m.includes("meta") || m.includes("cmd") },
  };
}

const hitWarning = (hit: boolean) => (hit ? "" : "attention : un autre élément recouvrait la cible au moment du clic\n");

export function browserCommands(farm: Farm): Record<string, (pos: string[], f: Flags) => Promise<void>> {
  return {
    async open([name, url], f) {
      await withSession(farm, name, f, async (s) => {
        const target = need(url, "farm open <profil> <url>");
        const r = await s.page.act(() => s.page.goto(/^[a-z]+:/i.test(target) ? target : `https://${target}`, { waitUntil: f.wait === "networkIdle" ? "networkIdle" : "load" }));
        return report(s, { ...r, navigated: true }, f);
      });
    },

    async snap([name], f) {
      await withSession(farm, name, f, async (s) => {
        const full = await s.page.snapshot({ interactiveOnly: !f.full, maxChars: 1e9 });
        writeFileSync(join(s.outDir, "snapshot.txt"), full);
        return cap(full, num(f.max, f.full ? 6000 : 3000), join(s.outDir, "snapshot.txt"));
      });
    },

    async diff([name], f) {
      await withSession(farm, name, f, async (s) =>
        cap(await s.page.diff({ interactiveOnly: !f.full, maxChars: 1e9 }), num(f.max, 2000), join(s.outDir, "diff.txt")),
      );
    },

    async click([name, ref], f) {
      await withSession(farm, name, f, async (s) => {
        const r = await s.page.act(() => s.page.click(need(ref, "farm click <profil> <ref>"), { clickCount: f.double ? 2 : 1 }));
        return report(s, r, f, hitWarning(r.value.hit));
      });
    },

    async hover([name, ref], f) {
      await withSession(farm, name, f, async (s) => report(s, await s.page.act(() => s.page.hover(need(ref, "farm hover <profil> <ref>"))), f));
    },

    async fill([name, ref, text], f) {
      await withSession(farm, name, f, async (s) => {
        const r = await s.page.act(() => s.page.fill(need(ref, "farm fill <profil> <ref> <texte>"), text ?? "", { clear: !f.append }));
        return report(s, r, f);
      });
    },

    async type([name, text], f) {
      await withSession(farm, name, f, async (s) => report(s, await s.page.act(() => s.page.type(need(text, "farm type <profil> <texte>"))), f));
    },

    async press([name, spec], f) {
      await withSession(farm, name, f, async (s) => {
        const { key, mods } = parseKey(need(spec, "farm press <profil> <touche> (ex. Enter, Ctrl+a)"));
        return report(s, await s.page.act(() => s.page.press(key, mods)), f);
      });
    },

    async scroll([name, arg], f) {
      await withSession(farm, name, f, async (s) => {
        const a = need(arg, "farm scroll <profil> <pixels|ref>");
        const r = await s.page.act(() => (/^e\d+$/.test(a) ? s.page.hover(a) : s.page.scroll(Number(a))));
        return report(s, r, f);
      });
    },

    async back([name], f) {
      await withSession(farm, name, f, async (s) => {
        const r = await s.page.act(async () => {
          const h = await s.page.send("Page.getNavigationHistory");
          const prev = h.entries[h.currentIndex - 1];
          if (!prev) throw new Error("pas de page précédente");
          await s.page.send("Page.navigateToHistoryEntry", { entryId: prev.id });
        });
        return report(s, { ...r, navigated: true }, f);
      });
    },

    async text([name], f) {
      await withSession(farm, name, f, async (s) => {
        const t = await s.page.text(1e9);
        return cap(t, num(f.max, 4000), join(s.outDir, "text.txt"));
      });
    },

    async shot([name], f) {
      await withSession(farm, name, f, async (s) => {
        const out = resolve(String(f.out ?? join(s.outDir, "shot.jpg")));
        writeFileSync(out, Buffer.from(await s.page.screenshot({ maxWidth: num(f.width, 800), quality: num(f.quality, 50) }), "base64"));
        return out;
      });
    },

    async eval([name, expr], f) {
      await withSession(farm, name, f, async (s) => {
        const v = await s.page.evaluateIsolated(need(expr, "farm eval <profil> <expression>"));
        return cap(typeof v === "string" ? v : JSON.stringify(v, null, 1), num(f.max, 4000), join(s.outDir, "eval.txt"));
      });
    },

    async url([name], f) {
      await withSession(farm, name, f, async (s) => `${await s.page.url()} « ${await s.page.title()} »`);
    },

    async tabs([name], f) {
      await withSession(farm, name, f, async (s) => {
        const list = await s.browser.tabs();
        return list.map((t, i) => `${t.targetId === s.page.targetId ? "*" : " "} ${i}  ${t.title.slice(0, 60)}  ${t.url.slice(0, 100)}`).join("\n");
      });
    },

    async tab([name, index], f) {
      await withSession(farm, name, f, async (s) => {
        const p: Page = await s.selectTab(Number(need(index, "farm tab <profil> <n>")));
        return `${await p.url()} « ${await p.title()} »`;
      });
    },

    async acquire([name], f) {
      await withSession(farm, name, f, async () => {
        const l = farm.status(need(name, "farm acquire <profil> [--as nom]")).lease!;
        return `${name} pris par « ${l.holder} » jusqu'à ${l.expiresAt} (prolongé à chaque commande)`;
      });
    },
  };
}
