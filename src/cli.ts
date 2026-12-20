#!/usr/bin/env -S npx tsx
/**
 * farm : gère des profils Chrome, un conteneur Docker par profil.
 *
 *   farm build [--chrome-version 158.0.8127.107]
 *   farm create <nom> [--tz Europe/Paris] [--lang fr-FR] [--proxy URL] [--screen 1280x800]
 *                     [--memory 1g] [--cpus 1] [--gpu] [--from <profil-modèle>]
 *   farm start <nom> [--vnc]      lance le conteneur, affiche l'endpoint CDP
 *   farm stop <nom>               arrêt propre (Chrome a 20 s pour tout écrire)
 *   farm ls                       profils et état
 *   farm endpoint <nom>           URL http://127.0.0.1:PORT à donner à Browser.connect()
 *   farm logs <nom>
 *   farm rm <nom> --yes           supprime le profil (cookies compris)
 *
 * Les profils vivent dans $FARM_DIR (par défaut ./profiles) :
 *   profiles/<nom>/profile.json   réglages
 *   profiles/<nom>/user-data/     le --user-data-dir de Chrome
 */
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FARM_DIR = resolve(process.env.FARM_DIR ?? join(process.cwd(), "profiles"));
const IMAGE = process.env.FARM_IMAGE ?? "agent-browser-farm/chrome:latest";
const CDP_BASE = 9300;
const VNC_BASE = 6300;

interface ProfileConfig {
  name: string;
  index: number;
  tz: string;
  lang: string;
  acceptLang?: string;
  proxy?: string;
  screen: { w: number; h: number };
  memory: string;
  cpus: string;
  gpu: boolean;
  createdAt: string;
}

const cdpPort = (p: ProfileConfig) => CDP_BASE + p.index;
const vncPort = (p: ProfileConfig) => VNC_BASE + p.index;
const container = (name: string) => `abf-${name}`;
const profileDir = (name: string) => join(FARM_DIR, name);
const userDataDir = (name: string) => join(profileDir(name), "user-data");

function die(msg: string): never {
  console.error(`farm: ${msg}`);
  process.exit(1);
}

function loadProfile(name: string): ProfileConfig {
  const f = join(profileDir(name), "profile.json");
  if (!existsSync(f)) die(`profil inconnu : ${name} (farm create ${name})`);
  return JSON.parse(readFileSync(f, "utf8"));
}

function allProfiles(): ProfileConfig[] {
  if (!existsSync(FARM_DIR)) return [];
  return readdirSync(FARM_DIR)
    .filter((d) => existsSync(join(FARM_DIR, d, "profile.json")))
    .map((d) => loadProfile(d));
}

function docker(args: string[], opts: { quiet?: boolean } = {}): string {
  const r = spawnSync("docker", args, { encoding: "utf8" });
  if (r.error) die(`docker introuvable : ${r.error.message}`);
  if (r.status !== 0) {
    if (opts.quiet) return "";
    die(`docker ${args[0]} a échoué :\n${r.stderr.trim()}`);
  }
  return r.stdout.trim();
}

function state(name: string): string {
  return docker(["inspect", "-f", "{{.State.Status}}", container(name)], { quiet: true }) || "arrêté";
}

async function waitForCdp(port: number, timeoutMs = 30_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) return `http://127.0.0.1:${port}`;
    } catch {
      /* pas encore prêt */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Chrome ne répond pas sur le port ${port} après ${timeoutMs / 1000} s (farm logs)`);
}

/** Copie un profil modèle sans ses verrous ni ses caches. */
function cloneUserData(from: string, to: string) {
  const skip = /(^|\/)(Singleton(Lock|Socket|Cookie)|Cache|Code Cache|GPUCache|ShaderCache|GrShaderCache|GraphiteDawnCache|Crashpad)$/;
  cpSync(from, to, { recursive: true, filter: (src) => !skip.test(src), verbatimSymlinks: true });
}

// --- Commandes -----------------------------------------------------------------

const commands: Record<string, (pos: string[], flags: Record<string, string | boolean | undefined>) => Promise<void> | void> = {
  build(_pos, flags) {
    const args = ["build", "-t", IMAGE, join(ROOT, "docker")];
    if (flags["chrome-version"]) args.splice(1, 0, "--build-arg", `CHROME_VERSION=${flags["chrome-version"]}`);
    execFileSync("docker", args, { stdio: "inherit" });
  },

  create([name], flags) {
    if (!name || !/^[a-z0-9][a-z0-9_-]{0,40}$/.test(name)) die("nom attendu : minuscules, chiffres, - et _");
    if (existsSync(profileDir(name))) die(`le profil ${name} existe déjà`);
    const used = new Set(allProfiles().map((p) => p.index));
    let index = 0;
    while (used.has(index)) index++;
    const [w, h] = String(flags.screen ?? "1280x800").split("x").map(Number);
    if (!w || !h) die("--screen attendu sous la forme 1280x800");
    const cfg: ProfileConfig = {
      name,
      index,
      tz: String(flags.tz ?? "Europe/Paris"),
      lang: String(flags.lang ?? "fr-FR"),
      acceptLang: flags["accept-lang"] ? String(flags["accept-lang"]) : undefined,
      proxy: flags.proxy ? String(flags.proxy) : undefined,
      screen: { w, h },
      memory: String(flags.memory ?? "1g"),
      cpus: String(flags.cpus ?? "1"),
      gpu: !!flags.gpu,
      createdAt: new Date().toISOString(),
    };
    mkdirSync(userDataDir(name), { recursive: true });
    if (flags.from) {
      const src = String(flags.from);
      loadProfile(src);
      if (state(src) === "running") die(`arrête d'abord ${src} (farm stop ${src}) pour copier un profil cohérent`);
      cloneUserData(userDataDir(src), userDataDir(name));
    }
    writeFileSync(join(profileDir(name), "profile.json"), JSON.stringify(cfg, null, 2));
    console.log(`profil ${name} créé (CDP sur 127.0.0.1:${cdpPort(cfg)})`);
  },

  async start([name], flags) {
    if (!name) die("farm start <nom>");
    const p = loadProfile(name);
    const st = state(name);
    if (st === "running") {
      console.log(`http://127.0.0.1:${cdpPort(p)}`);
      return;
    }
    if (st !== "arrêté") docker(["rm", container(name)], { quiet: true });

    const uid = process.getuid?.() ?? 1000;
    const gid = process.getgid?.() ?? 1000;
    const env: Record<string, string> = {
      TZ: p.tz,
      BROWSER_LANG: p.lang,
      SCREEN_W: String(p.screen.w),
      SCREEN_H: String(p.screen.h),
      VNC: flags.vnc ? "1" : "0",
      GPU: p.gpu ? "1" : "0",
    };
    if (p.acceptLang) env.ACCEPT_LANG = p.acceptLang;
    if (p.proxy) env.PROXY = p.proxy;

    const args = [
      "run", "-d",
      "--name", container(name),
      "--user", `${uid}:${gid}`,
      "--label", "agent-browser-farm=1",
      "-v", `${userDataDir(name)}:/profile`,
      // Publié seulement sur la boucle locale : le port CDP donne le contrôle total du navigateur.
      "-p", `127.0.0.1:${cdpPort(p)}:9223`,
      "--shm-size", "1g",
      "--memory", p.memory,
      "--cpus", p.cpus,
      "--stop-timeout", "20",
      ...Object.entries(env).flatMap(([k, v]) => ["-e", `${k}=${v}`]),
    ];
    if (flags.vnc) args.push("-p", `127.0.0.1:${vncPort(p)}:6080`);
    if (p.gpu) args.push("--device", "/dev/dri");
    args.push(IMAGE);

    docker(args);
    const endpoint = await waitForCdp(cdpPort(p));
    console.log(endpoint);
    if (flags.vnc) console.error(`noVNC : http://127.0.0.1:${vncPort(p)}/vnc.html`);
  },

  stop([name]) {
    if (!name) die("farm stop <nom>");
    loadProfile(name);
    docker(["stop", container(name)], { quiet: true });
    docker(["rm", container(name)], { quiet: true });
    console.log(`${name} arrêté`);
  },

  ls() {
    const rows = allProfiles().map((p) => ({
      nom: p.name,
      état: state(p.name),
      cdp: `127.0.0.1:${cdpPort(p)}`,
      tz: p.tz,
      langue: p.lang,
      proxy: p.proxy ?? "-",
      écran: `${p.screen.w}x${p.screen.h}`,
    }));
    if (!rows.length) console.log("aucun profil (farm create <nom>)");
    else console.table(rows);
  },

  endpoint([name]) {
    if (!name) die("farm endpoint <nom>");
    console.log(`http://127.0.0.1:${cdpPort(loadProfile(name))}`);
  },

  logs([name]) {
    if (!name) die("farm logs <nom>");
    execFileSync("docker", ["logs", "--tail", "100", container(name)], { stdio: "inherit" });
  },

  rm([name], flags) {
    if (!name) die("farm rm <nom> --yes");
    loadProfile(name);
    if (!flags.yes) die(`supprime aussi les cookies et sessions de ${name} : relance avec --yes`);
    docker(["rm", "-f", container(name)], { quiet: true });
    rmSync(profileDir(name), { recursive: true, force: true });
    console.log(`${name} supprimé`);
  },
};

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    tz: { type: "string" },
    lang: { type: "string" },
    "accept-lang": { type: "string" },
    proxy: { type: "string" },
    screen: { type: "string" },
    memory: { type: "string" },
    cpus: { type: "string" },
    gpu: { type: "boolean" },
    from: { type: "string" },
    vnc: { type: "boolean" },
    yes: { type: "boolean" },
    "chrome-version": { type: "string" },
  },
});

const [cmd, ...rest] = positionals;
const run = cmd ? commands[cmd] : undefined;
if (!run) {
  console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0]!.replace(/^#!.*\n\/\*\*?/, "").replace(/^ \* ?/gm, ""));
  process.exit(cmd ? 1 : 0);
}
await run(rest, values);
