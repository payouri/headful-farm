// Point d'entrée : bin/farm (ou npm run farm --).
/**
 * farm : gère des profils Chrome isolés (un conteneur Docker par profil, ou en local).
 *
 * Profils
 *   farm create <nom> [--browser chrome|chromium|cft] [--tz Europe/Paris] [--lang fr-FR] [--accept-lang …] [--proxy URL]
 *                     [--screen 1280x800] [--memory 1g] [--cpus 1] [--gpu [--gpu-backend vulkan|gl-egl|gl]] [--note …] [--from <modèle>]
 *   farm set <nom> [mêmes options]      modifie les réglages (redémarrage si besoin)
 *   farm ls                             profils, état, bail, dernière activité
 *   farm rm <nom> --yes [--force]       supprime le profil (cookies compris)
 *
 * Exécution
 *   farm start <nom> [--vnc]            lance et affiche l'endpoint CDP
 *   farm stop <nom> [--force]           arrêt propre (refusé si un agent le tient, sauf --force)
 *   farm restart <nom> [--vnc] [--force]
 *   farm endpoint <nom>                 URL à donner à Browser.connect()
 *   farm logs <nom>
 *   farm reap [--idle 15m]              arrête les profils sans bail inactifs depuis --idle
 *   farm release <nom>                  libère de force un bail (agent planté)
 *
 * Contrôle et sauvegarde
 *   farm doctor <nom>                   empreinte annoncée vs réglages du profil
 *   farm incident <nom> <type> [--site exemple.fr] [--note …]
 *                                       types : blocked, checkpoint, logout, captcha, ratelimit, other
 *   farm incident <nom> --undo          retire le dernier incident (faux positif)
 *   farm rank [--since 30d] [--site …]  navigateurs du plus repéré au moins repéré
 *   farm backup <nom> [--out backups] [--stop]
 *   farm restore <archive.tar.gz> [--name <nouveau>]
 *
 * Navigation (pour les agents ; lance le profil si besoin et prend le bail)
 *   farm open <nom> <url>               ouvre l'URL, affiche les éléments interactifs
 *   farm snap <nom> [--full]            éléments interactifs (ou toute la page), refs eNNN
 *   farm diff <nom> [--full]            ce qui a changé depuis le dernier snap
 *   farm click <nom> <ref> [--double]   clic humain, puis ce qui a changé
 *   farm fill <nom> <ref> <texte> [--append]
 *   farm type <nom> <texte>             tape dans l'élément qui a le focus
 *   farm press <nom> <touche>           Enter, Tab, Escape, Ctrl+a…
 *   farm scroll <nom> <pixels|ref>      molette (négatif = vers le haut) ou jusqu'à l'élément
 *   farm hover <nom> <ref> | back <nom> | url <nom> | tabs <nom> | tab <nom> <n>
 *   farm text <nom>                     texte visible de la page
 *   farm shot <nom> [--out f.jpg]       capture JPEG réduite, affiche le chemin
 *   farm eval <nom> <expr>              JS dans un monde isolé (invisible pour le site)
 *   farm acquire <nom>                  prend le bail sans rien faire d'autre
 *   Options : --as <agent> (ou FARM_HOLDER), --ttl 10m, --max <caractères>, --quiet
 *
 * Image
 *   farm build [--browsers "chrome chromium cft"] [--chrome-version X] [--cft-version Y]
 *
 * Environnement : FARM_DIR (défaut ~/.agent-browser-farm/profiles), FARM_RUNTIME (docker | local),
 * FARM_IMAGE, FARM_DOCKER_BIN (docker ou podman), FARM_CHROME_BIN ou FARM_BIN_<NAVIGATEUR> (runtime local), FARM_HOLDER, FARM_LEASE_TTL,
 * FARM_ALLOW_DOWNGRADE=1 (ouvrir un profil écrit par une version plus récente, à tes risques).
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { Farm, INCIDENTS, type IncidentType, type ProfileConfig } from "./farm/index.ts";
import { ROOT } from "./farm/runtime.ts";
import { browserCommands } from "./cli-browser.ts";

type Flags = Record<string, string | boolean | undefined>;

function die(msg: string): never {
  console.error(`farm: ${msg}`);
  process.exit(1);
}

function need(name: string | undefined, usage: string): string {
  if (!name) die(usage);
  return name;
}

/** Options de profil communes à create et set. */
function profileOptions(f: Flags): Partial<ProfileConfig> {
  const o: Partial<ProfileConfig> = {};
  if (f.browser) o.browser = String(f.browser) as ProfileConfig["browser"];
  if (f.tz) o.tz = String(f.tz);
  if (f.lang) o.lang = String(f.lang);
  if (f["accept-lang"]) o.acceptLang = String(f["accept-lang"]);
  if (f.proxy !== undefined) o.proxy = f.proxy === "" || f.proxy === "none" ? undefined : String(f.proxy);
  if (f.memory) o.memory = String(f.memory);
  if (f.cpus) o.cpus = String(f.cpus);
  if (f.gpu !== undefined) o.gpu = !!f.gpu;
  if (f["no-gpu"]) o.gpu = false;
  if (f["gpu-backend"]) {
    const b = String(f["gpu-backend"]);
    if (!["vulkan", "gl-egl", "gl"].includes(b)) die("--gpu-backend : vulkan, gl-egl ou gl");
    o.gpuBackend = b as ProfileConfig["gpuBackend"];
    o.gpu = true;
  }
  if (f.note) o.note = String(f.note);
  if (f.screen) {
    const [w, h] = String(f.screen).split("x").map(Number);
    if (!w || !h) die("--screen attendu sous la forme 1280x800");
    o.screen = { w, h };
  }
  return o;
}

function parseDuration(s: string): number {
  const m = /^(\d+)\s*(s|m|h|d)?$/.exec(s.trim());
  if (!m) die(`durée invalide : ${s} (ex. 30s, 15m, 2h)`);
  return Number(m[1]) * { s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[(m[2] ?? "m") as "s" | "m" | "h" | "d"];
}

function ago(iso?: string): string {
  if (!iso) return "-";
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return `il y a ${s} s`;
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  return `il y a ${Math.round(s / 86400)} j`;
}

const ICON = { ok: "✓", warn: "!", fail: "✗", info: "·" } as const;

const farm = new Farm();

const commands: Record<string, (pos: string[], f: Flags) => Promise<void> | void> = {
  build(_pos, f) {
    const args = ["build", "-t", farm.docker.image];
    if (f.browsers) args.push("--build-arg", `BROWSERS=${f.browsers}`);
    if (f["chrome-version"]) args.push("--build-arg", `CHROME_VERSION=${f["chrome-version"]}`);
    if (f["cft-version"]) args.push("--build-arg", `CFT_VERSION=${f["cft-version"]}`);
    args.push(join(ROOT, "docker"));
    execFileSync(farm.docker.engine.bin, args, { stdio: "inherit" });
  },

  create([name], f) {
    const p = farm.create(need(name, "farm create <nom>"), { ...profileOptions(f), from: f.from ? String(f.from) : undefined });
    console.log(`profil ${p.name} créé (CDP sur 127.0.0.1:${9300 + p.index})`);
    if (!p.proxy) console.error("attention : sans --proxy, le profil sort avec l'IP de la machine");
  },

  set([name], f) {
    const patch = profileOptions(f);
    if (!Object.keys(patch).length && f.proxy === undefined) die("rien à modifier (ex. farm set p1 --proxy http://ip:port)");
    const { config, needsRestart } = farm.set(need(name, "farm set <nom> [options]"), patch);
    console.log(JSON.stringify(config, null, 2));
    if (needsRestart) console.error(`le profil tourne : farm restart ${config.name} pour appliquer`);
  },

  ls() {
    const rows = farm.list().map((s) => ({
      nom: s.config.name,
      état: s.running ? `en marche (${s.state.runtime})` : "arrêté",
      navigateur: `${s.config.browser ?? "chrome"}${s.state.browserVersion ? " " + s.state.browserVersion.split(".")[0] : ""}`,
      bail: s.lease?.holder ?? "-",
      cdp: `127.0.0.1:${9300 + s.config.index}`,
      fuseau: s.config.tz,
      langue: s.config.lang,
      proxy: s.config.proxy ?? "-",
      activité: ago(s.state.lastUsedAt),
      note: s.config.note ?? "",
    }));
    if (!rows.length) console.log("aucun profil (farm create <nom>)");
    else console.table(rows);
  },

  async start([name], f) {
    const n = need(name, "farm start <nom> [--vnc]");
    console.log(await farm.start(n, { vnc: !!f.vnc }));
    if (f.vnc) console.error(`noVNC : ${farm.vncUrl(n)}`);
  },

  async stop([name], f) {
    const n = need(name, "farm stop <nom>");
    await farm.stop(n, { force: !!f.force });
    console.log(`${n} arrêté`);
  },

  async restart([name], f) {
    console.log(await farm.restart(need(name, "farm restart <nom>"), { vnc: !!f.vnc, force: !!f.force }));
  },

  endpoint([name]) {
    console.log(farm.status(need(name, "farm endpoint <nom>")).endpoint);
  },

  logs([name]) {
    const n = need(name, "farm logs <nom>");
    const st = farm.status(n);
    console.log(farm.runtime(st.state.runtime).logs(st.config, 100) || "(pas de journal)");
  },

  async reap(_pos, f) {
    const stopped = await farm.reap(parseDuration(String(f.idle ?? "15m")));
    console.log(stopped.length ? `arrêtés : ${stopped.join(", ")}` : "rien à arrêter");
  },

  release([name]) {
    // Libère le bail quel que soit son détenteur (agent planté, ou fin de travail en CLI).
    const n = need(name, "farm release <nom>");
    console.log(farm.forceRelease(n) ? `bail de ${n} libéré` : `${n} n'avait pas de bail`);
  },

  async doctor([name]) {
    const checks = await farm.doctor(need(name, "farm doctor <nom>"));
    const w = Math.max(...checks.map((c) => c.name.length));
    for (const c of checks) console.log(`${ICON[c.level]} ${c.name.padEnd(w)}  ${c.detail}`);
    if (checks.some((c) => c.level === "fail")) process.exitCode = 1;
  },

  incident([name, type], f) {
    const n = need(name, "farm incident <nom> <type> [--site s] [--note n] | farm incident <nom> --undo");
    if (f.undo) {
      const e = farm.undoIncident(n);
      console.log(e ? `retiré : ${e.type} du ${e.ts}${e.site ? " sur " + e.site : ""}` : "aucun incident à retirer");
      return;
    }
    const t = need(type, `type attendu : ${Object.keys(INCIDENTS).join(", ")}`) as IncidentType;
    farm.reportIncident(n, t, { site: f.site ? String(f.site) : undefined, note: f.note ? String(f.note) : undefined });
    console.log(`incident ${t} noté pour ${n}`);
  },

  rank(_pos, f) {
    const rows = farm.rank({ sinceMs: f.since ? parseDuration(String(f.since)) : undefined, site: f.site ? String(f.site) : undefined });
    if (!rows.length) {
      console.log("journal vide : les pages et incidents s'y ajoutent au fil de l'utilisation");
      return;
    }
    console.table(
      rows.map((r, i) => ({
        rang: i + 1,
        navigateur: r.browser,
        versions: r.versions.map((v) => v.split(".")[0]).filter((v, j, a) => a.indexOf(v) === j).join(", ") || "-",
        profils: r.profiles,
        pages: r.pages,
        captcha: r.incidents.captcha,
        vérif: r.incidents.checkpoint,
        blocage: r.incidents.blocked,
        déco: r.incidents.logout,
        limite: r.incidents.ratelimit,
        autre: r.incidents.other,
        "score /100 p.": r.score,
        "alertes doctor": r.doctorWarnings ?? "-",
      })),
    );
    const small = rows.filter((r) => r.pages < 100).map((r) => r.browser);
    if (small.length) console.error(`peu de pages pour ${small.join(", ")} : classement encore peu fiable`);
  },

  async backup([name], f) {
    const out = await farm.backup(need(name, "farm backup <nom>"), String(f.out ?? "backups"), { stopFirst: !!f.stop });
    console.log(out);
    console.error("l'archive contient les sessions connectées : stocke-la chiffrée (ex. age -r <clé> archive.tar.gz)");
  },

  restore([archive], f) {
    const p = farm.restore(need(archive, "farm restore <archive.tar.gz> [--name <nom>]"), f.name ? String(f.name) : undefined);
    console.log(`profil ${p.name} restauré (CDP sur 127.0.0.1:${9300 + p.index})`);
  },

  async rm([name], f) {
    const n = need(name, "farm rm <nom> --yes");
    farm.store.get(n);
    if (!f.yes) die(`supprime aussi les cookies et sessions de ${n} : relance avec --yes`);
    await farm.remove(n, { force: !!f.force });
    console.log(`${n} supprimé`);
  },
};

Object.assign(commands, browserCommands(farm));

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    browser: { type: "string" },
    tz: { type: "string" },
    lang: { type: "string" },
    "accept-lang": { type: "string" },
    proxy: { type: "string" },
    screen: { type: "string" },
    memory: { type: "string" },
    cpus: { type: "string" },
    gpu: { type: "boolean" },
    "no-gpu": { type: "boolean" },
    "gpu-backend": { type: "string" },
    note: { type: "string" },
    from: { type: "string" },
    vnc: { type: "boolean" },
    yes: { type: "boolean" },
    force: { type: "boolean" },
    stop: { type: "boolean" },
    out: { type: "string" },
    name: { type: "string" },
    idle: { type: "string" },
    "chrome-version": { type: "string" },
    "cft-version": { type: "string" },
    undo: { type: "boolean" },
    site: { type: "string" },
    since: { type: "string" },
    browsers: { type: "string" },
    full: { type: "boolean" },
    max: { type: "string" },
    as: { type: "string" },
    ttl: { type: "string" },
    append: { type: "boolean" },
    quiet: { type: "boolean" },
    double: { type: "boolean" },
    wait: { type: "string" },
    width: { type: "string" },
    quality: { type: "string" },
  },
});

const [cmd, ...rest] = positionals;
const run = cmd ? commands[cmd] : undefined;
if (!run) {
  const doc = readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0]!;
  console.log(doc.replace(/^[^\n]*\n\/\*\*?\n?/, "").replace(/^ \* ?/gm, ""));
  process.exit(cmd ? 1 : 0);
}
try {
  await run(rest, values);
} catch (e) {
  die((e as Error).message);
}
