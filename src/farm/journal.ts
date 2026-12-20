/**
 * Journal d'usage, pour comparer les navigateurs en conditions réelles :
 * pages chargées, incidents (captcha, vérification, blocage…), résultats de doctor.
 * Un fichier JSONL en ajout seul : <FARM_DIR>/journal.jsonl.
 */
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const INCIDENTS = {
  /** Compte suspendu, accès refusé, IP bannie. */
  blocked: 10,
  /** Vérification d'identité imposée (checkpoint, code par e-mail/SMS, pièce d'identité). */
  checkpoint: 4,
  /** Déconnexion forcée alors que la session était valide. */
  logout: 3,
  /** Captcha ou défi « êtes-vous humain ». */
  captcha: 2,
  /** Limite de fréquence, « trop de requêtes », fonctionnalité bridée. */
  ratelimit: 2,
  /** Autre signal suspect (avertissement, e-mail de sécurité…). */
  other: 1,
} as const;

export type IncidentType = keyof typeof INCIDENTS;

export interface JournalEvent {
  ts: string;
  profile: string;
  browser: string;
  version?: string;
  kind: "page" | "incident" | "doctor";
  site?: string;
  type?: IncidentType;
  /** true si détecté automatiquement (heuristique), false si signalé à la main. */
  auto?: boolean;
  note?: string;
  warnings?: number;
  fails?: number;
}

export const journalFile = (root: string) => join(root, "journal.jsonl");

export function appendEvent(root: string, ev: Omit<JournalEvent, "ts">): void {
  appendFileSync(journalFile(root), JSON.stringify({ ts: new Date().toISOString(), ...ev }) + "\n");
}

export function readEvents(root: string, sinceMs?: number): JournalEvent[] {
  const f = journalFile(root);
  if (!existsSync(f)) return [];
  const min = sinceMs ? Date.now() - sinceMs : 0;
  return readFileSync(f, "utf8")
    .split("\n")
    .filter(Boolean)
    .flatMap((l) => {
      try {
        return [JSON.parse(l) as JournalEvent];
      } catch {
        return []; // ligne tronquée par un arrêt brutal
      }
    })
    .filter((e) => Date.parse(e.ts) >= min);
}

export interface BrowserRank {
  browser: string;
  versions: string[];
  profiles: number;
  pages: number;
  incidents: Record<IncidentType, number>;
  /** Somme pondérée des incidents pour 100 pages chargées. Plus haut = plus repéré. */
  score: number;
  /** Moyenne des avertissements du dernier doctor de chaque profil. */
  doctorWarnings?: number;
}

export function rankBrowsers(events: JournalEvent[], site?: string): BrowserRank[] {
  const by = new Map<string, JournalEvent[]>();
  for (const e of events) {
    if (site && e.kind !== "doctor" && !(e.site ?? "").endsWith(site)) continue;
    let list = by.get(e.browser);
    if (!list) by.set(e.browser, (list = []));
    list.push(e);
  }
  const ranks: BrowserRank[] = [];
  for (const [browser, list] of by) {
    const incidents = Object.fromEntries(Object.keys(INCIDENTS).map((k) => [k, 0])) as Record<IncidentType, number>;
    let weighted = 0;
    for (const e of list) {
      if (e.kind === "incident" && e.type && e.type in INCIDENTS) {
        incidents[e.type]++;
        weighted += INCIDENTS[e.type];
      }
    }
    const pages = list.filter((e) => e.kind === "page").length;
    const lastDoctor = new Map<string, JournalEvent>();
    for (const e of list) if (e.kind === "doctor") lastDoctor.set(e.profile, e);
    const docs = [...lastDoctor.values()];
    ranks.push({
      browser,
      versions: [...new Set(list.map((e) => e.version).filter(Boolean) as string[])].sort(),
      profiles: new Set(list.map((e) => e.profile)).size,
      pages,
      incidents,
      // Lissage : 1 page fictive pour ne pas diviser par zéro ni exagérer un incident isolé.
      score: Math.round(((weighted * 100) / Math.max(pages, 1)) * 10) / 10,
      doctorWarnings: docs.length ? Math.round((docs.reduce((s, d) => s + (d.warnings ?? 0) + 2 * (d.fails ?? 0), 0) / docs.length) * 10) / 10 : undefined,
    });
  }
  // Du plus repéré au moins repéré.
  return ranks.sort((a, b) => b.score - a.score || (b.doctorWarnings ?? 0) - (a.doctorWarnings ?? 0));
}

/**
 * Détection automatique d'incidents sur la page courante. Volontairement prudente :
 * seulement des signaux sans ambiguïté (fournisseurs de captcha, URL de vérification,
 * pages d'accès refusé). Le reste se signale à la main avec `farm incident`.
 */
export function detectIncident(page: { url: string; title: string; text: string; iframes: string }): { type: IncidentType; reason: string } | undefined {
  const { url, title, text, iframes } = page;
  if (/(recaptcha|hcaptcha|challenges\.cloudflare\.com|turnstile|arkoselabs|funcaptcha|geo\.captcha-delivery|datadome)/i.test(iframes)) {
    return { type: "captcha", reason: "iframe d'un fournisseur de captcha" };
  }
  if (/(verify you are human|vérifiez que vous êtes humain|je ne suis pas un robot|i'?m not a robot|just a moment\.\.\.|un instant…|checking your browser)/i.test(`${title}\n${text}`)) {
    return { type: "captcha", reason: "défi « êtes-vous humain »" };
  }
  let path = "";
  try {
    path = new URL(url).pathname;
  } catch {
    /* URL non analysable */
  }
  if (/\/(checkpoint|challenge|captcha)(\/|$)/i.test(path)) {
    return { type: "checkpoint", reason: "URL de vérification" };
  }
  if (/^(access denied|accès refusé|403 forbidden|attention required!|you have been blocked|votre compte (a été )?(restreint|suspendu)|your account (has been )?(restricted|suspended))/i.test(title.trim())) {
    return { type: "blocked", reason: "page d'accès refusé ou de compte restreint" };
  }
  if (/(too many requests|trop de requêtes|rate limit)/i.test(title)) {
    return { type: "ratelimit", reason: "limite de fréquence" };
  }
  return undefined;
}

/** Retire le dernier incident d'un profil (faux positif). Renvoie l'incident retiré. */
export function removeLastIncident(root: string, profile: string): JournalEvent | undefined {
  const f = journalFile(root);
  if (!existsSync(f)) return undefined;
  const lines = readFileSync(f, "utf8").split("\n").filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const e = JSON.parse(lines[i]!) as JournalEvent;
      if (e.kind === "incident" && e.profile === profile) {
        lines.splice(i, 1);
        writeFileSync(`${f}.tmp`, lines.join("\n") + (lines.length ? "\n" : ""));
        renameSync(`${f}.tmp`, f);
        return e;
      }
    } catch {
      /* ligne illisible : ignorée */
    }
  }
  return undefined;
}
