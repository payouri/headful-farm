/**
 * Stockage des profils sur disque :
 *   <root>/<nom>/profile.json   réglages (modifiables à la main)
 *   <root>/<nom>/state.json     état d'exécution (écrit par la farm)
 *   <root>/<nom>/lease.json     bail en cours, s'il y en a un
 *   <root>/<nom>/user-data/     le --user-data-dir de Chrome
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const CDP_BASE = 9300;
export const VNC_BASE = 6300;
/** Port interne de x11vnc en runtime local (en Docker, chaque conteneur a le sien). */
export const RFB_BASE = 6600;
export const DISPLAY_BASE = 100;

export const BROWSERS = ["chrome", "chromium", "cft"] as const;
export type BrowserKind = (typeof BROWSERS)[number];

export interface ProfileConfig {
  name: string;
  /** Navigateur de l'image à utiliser (chrome stable, chromium, Chrome for Testing). */
  browser?: BrowserKind;
  /** Décide des ports (CDP 9300+i, noVNC 6300+i) et de l'écran local (:100+i). */
  index: number;
  tz: string;
  lang: string;
  acceptLang?: string;
  proxy?: string;
  screen: { w: number; h: number };
  memory: string;
  cpus: string;
  gpu: boolean;
  /** Avec gpu : chemin vers le GPU (vulkan par défaut, gl-egl, gl). */
  gpuBackend?: "vulkan" | "gl-egl" | "gl";
  createdAt: string;
  /** Texte libre : compte associé, usage… */
  note?: string;
}

export interface ProfileState {
  runtime?: "docker" | "local";
  /** PID du script de démarrage (runtime local). */
  pid?: number;
  vnc?: boolean;
  lastStartedAt?: string;
  lastStoppedAt?: string;
  /** Version du navigateur au dernier démarrage (lue sur /json/version). */
  browserVersion?: string;
  /** Dernière activité d'un agent (fin de bail, heartbeat). Sert à l'arrêt des profils inactifs. */
  lastUsedAt?: string;
}

export type CreateOptions = Partial<Omit<ProfileConfig, "name" | "index" | "createdAt">> & { from?: string };

export const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,40}$/;

const DEFAULTS = {
  browser: "chrome" as BrowserKind,
  tz: "Europe/Paris",
  lang: "fr-FR",
  screen: { w: 1280, h: 800 },
  memory: "1g",
  cpus: "1",
  gpu: false,
};

/** Écriture atomique : un crash au milieu ne laisse jamais un JSON à moitié écrit. */
export function writeJson(file: string, data: unknown) {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  renameSync(tmp, file);
}

function readJson<T>(file: string): T | undefined {
  if (!existsSync(file)) return undefined;
  return JSON.parse(readFileSync(file, "utf8")) as T;
}

export class ProfileStore {
  constructor(readonly root: string) {}

  dir(name: string) {
    return join(this.root, name);
  }
  userDataDir(name: string) {
    return join(this.dir(name), "user-data");
  }
  file(name: string, f: "profile.json" | "state.json" | "lease.json") {
    return join(this.dir(name), f);
  }

  exists(name: string) {
    return existsSync(this.file(name, "profile.json"));
  }

  get(name: string): ProfileConfig {
    const cfg = readJson<ProfileConfig>(this.file(name, "profile.json"));
    if (!cfg) throw new Error(`profil inconnu : ${name}`);
    return cfg;
  }

  list(): ProfileConfig[] {
    if (!existsSync(this.root)) return [];
    return readdirSync(this.root)
      .filter((d) => existsSync(join(this.root, d, "profile.json")))
      .sort()
      .map((d) => this.get(d));
  }

  nextIndex(): number {
    const used = new Set(this.list().map((p) => p.index));
    let i = 0;
    while (used.has(i)) i++;
    return i;
  }

  create(name: string, opts: CreateOptions = {}, cloneUserData?: (from: string, to: string) => void): ProfileConfig {
    if (!NAME_RE.test(name)) throw new Error("nom attendu : minuscules, chiffres, - et _ (41 caractères max)");
    if (opts.browser && !BROWSERS.includes(opts.browser)) throw new Error(`navigateur inconnu : ${opts.browser} (${BROWSERS.join(", ")})`);
    if (this.exists(name)) throw new Error(`le profil ${name} existe déjà`);
    const { from, ...rest } = opts;
    const cfg: ProfileConfig = {
      ...DEFAULTS,
      ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)),
      name,
      index: this.nextIndex(),
      createdAt: new Date().toISOString(),
    };
    mkdirSync(this.userDataDir(name), { recursive: true });
    if (from) (cloneUserData ?? copyTemplate)(this.userDataDir(from), this.userDataDir(name));
    writeJson(this.file(name, "profile.json"), cfg);
    return cfg;
  }

  update(name: string, patch: Partial<ProfileConfig>): ProfileConfig {
    if (patch.browser && !BROWSERS.includes(patch.browser)) throw new Error(`navigateur inconnu : ${patch.browser} (${BROWSERS.join(", ")})`);
    const { name: _n, index: _i, createdAt: _c, ...allowed } = patch;
    const cfg = { ...this.get(name), ...allowed };
    writeJson(this.file(name, "profile.json"), cfg);
    return cfg;
  }

  remove(name: string) {
    rmSync(this.dir(name), { recursive: true, force: true });
  }

  state(name: string): ProfileState {
    return readJson<ProfileState>(this.file(name, "state.json")) ?? {};
  }

  setState(name: string, patch: Partial<ProfileState>): ProfileState {
    const next = { ...this.state(name), ...patch };
    for (const k of Object.keys(next) as (keyof ProfileState)[]) if (next[k] === undefined) delete next[k];
    writeJson(this.file(name, "state.json"), next);
    return next;
  }
}

/** Fichiers et dossiers jetables d'un user-data-dir (verrous, caches, rapports de crash). */
export const DISPOSABLE = [
  "SingletonLock", "SingletonSocket", "SingletonCookie", "Cache", "Code Cache", "GPUCache",
  "ShaderCache", "GrShaderCache", "GraphiteDawnCache", "DawnWebGPUCache", "DawnGraphiteCache",
  "Crashpad", "component_crx_cache",
];

const DISPOSABLE_RE = new RegExp(`(^|/)(${DISPOSABLE.map((d) => d.replace(/ /g, "\\ ")).join("|")})$`);

/** Copie un profil modèle sans ses verrous ni ses caches. */
export function copyTemplate(from: string, to: string) {
  if (!existsSync(from)) throw new Error(`profil modèle introuvable : ${from}`);
  cpSync(from, to, { recursive: true, filter: (src) => !DISPOSABLE_RE.test(src), verbatimSymlinks: true });
}
