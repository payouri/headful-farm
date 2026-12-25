/**
 * Deux façons de faire tourner un profil :
 * - docker : un conteneur par profil (isolation, limites de ressources) — par défaut ;
 * - local  : le même script de démarrage lancé directement sur un hôte Linux avec Xvfb.
 *            Pratique pour le développement ou une machine sans Docker, mais sans isolation.
 */
import { spawn, spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CDP_BASE, DISPLAY_BASE, type ProfileConfig, type ProfileStore, RFB_BASE, VNC_BASE } from "./store.ts";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const ENTRYPOINT = join(ROOT, "docker", "entrypoint.sh");

export const cdpPort = (p: ProfileConfig) => CDP_BASE + p.index;
export const vncPort = (p: ProfileConfig) => VNC_BASE + p.index;
export const endpointOf = (p: ProfileConfig) => `http://127.0.0.1:${cdpPort(p)}`;

export interface StartOptions {
  vnc?: boolean;
}

export interface Runtime {
  readonly kind: "docker" | "local";
  start(p: ProfileConfig, opts: StartOptions): Promise<void>;
  stop(p: ProfileConfig): Promise<void>;
  isRunning(p: ProfileConfig): boolean;
  /** Dernières lignes du journal (script de démarrage + Chrome). */
  logs(p: ProfileConfig, tail?: number): string;
}

/** Variables passées au script de démarrage, communes aux deux runtimes. */
function profileEnv(p: ProfileConfig, opts: StartOptions): Record<string, string> {
  const env: Record<string, string> = {
    TZ: p.tz,
    BROWSER_LANG: p.lang,
    SCREEN_W: String(p.screen.w),
    SCREEN_H: String(p.screen.h),
    VNC: opts.vnc ? "1" : "0",
    GPU: p.gpu ? "1" : "0",
    BROWSER: p.browser ?? "chrome",
  };
  if (process.env.FARM_ALLOW_DOWNGRADE === "1") env.ALLOW_DOWNGRADE = "1";
  if (p.gpuBackend) env.GPU_BACKEND = p.gpuBackend;
  if (p.acceptLang) env.ACCEPT_LANG = p.acceptLang;
  if (p.proxy) env.PROXY = p.proxy;
  return env;
}

export async function waitForCdp(port: number, timeoutMs = 30_000, isAlive?: () => boolean): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  const startedAt = Date.now();
  while (Date.now() < deadline) {
    // Inutile d'attendre 30 s un processus déjà mort (laisse 2 s au conteneur pour apparaître).
    if (isAlive && Date.now() - startedAt > 2000 && !isAlive()) throw new Error("Chrome s'est arrêté pendant le démarrage");
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) return;
    } catch {
      /* pas encore prêt */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Chrome ne répond pas sur le port ${port} après ${timeoutMs / 1000} s`);
}

export async function cdpAlive(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch {
    return false;
  }
}

// --- Docker --------------------------------------------------------------------

export const containerName = (name: string) => `abf-${name}`;

const hasCommand = (c: string) => spawnSync("sh", ["-c", `command -v ${c}`]).status === 0;

/**
 * Moteur de conteneurs : docker, ou podman (Arch, Fedora…). FARM_DOCKER_BIN pour forcer.
 * Podman sans root ne gère pas les UID/GID comme Docker : voir les options dans start().
 */
export function containerEngine(): { bin: string; podman: boolean; rootless: boolean } {
  // Docker seulement si son démon répond : le client peut être installé sans le service.
  const dockerUp = () => hasCommand("docker") && spawnSync("docker", ["info"], { stdio: "ignore", timeout: 5000 }).status === 0;
  const bin = process.env.FARM_DOCKER_BIN ?? (dockerUp() ? "docker" : hasCommand("podman") ? "podman" : "docker");
  const podman = /podman$/.test(bin) || spawnSync(bin, ["--version"], { encoding: "utf8" }).stdout?.toLowerCase().includes("podman") === true;
  const rootless = podman && spawnSync(bin, ["info", "--format", "{{.Host.Security.Rootless}}"], { encoding: "utf8" }).stdout?.trim() === "true";
  return { bin, podman, rootless };
}

export class DockerRuntime implements Runtime {
  readonly kind = "docker" as const;
  private engineCache?: ReturnType<typeof containerEngine>;

  constructor(
    private store: ProfileStore,
    private imageOverride = process.env.FARM_IMAGE,
  ) {}

  get engine() {
    return (this.engineCache ??= containerEngine());
  }

  /** Podman exige un nom complet pour une image locale (pas de résolution de nom court). */
  get image(): string {
    return this.imageOverride ?? `${this.engine.podman ? "localhost/" : ""}agent-browser-farm/chrome:latest`;
  }

  private docker(args: string[], quiet = false): string {
    const r = spawnSync(this.engine.bin, args, { encoding: "utf8" });
    if (r.error) throw new Error(`${this.engine.bin} introuvable : ${r.error.message}`);
    if (r.status !== 0) {
      if (quiet) return "";
      throw new Error(`${this.engine.bin} ${args[0]} a échoué : ${r.stderr.trim()}`);
    }
    return r.stdout.trim();
  }

  status(p: ProfileConfig): string {
    return this.docker(["inspect", "-f", "{{.State.Status}}", containerName(p.name)], true);
  }

  isRunning(p: ProfileConfig): boolean {
    return this.status(p) === "running";
  }

  async start(p: ProfileConfig, opts: StartOptions): Promise<void> {
    if (this.status(p)) this.docker(["rm", "-f", containerName(p.name)], true); // conteneur mort laissé là
    const uid = process.getuid?.() ?? 1000;
    const gid = process.getgid?.() ?? 1000;
    // Podman sans root : keep-id fait correspondre l'utilisateur du conteneur au tien (droits
    // sur le profil monté). Docker et Podman en root : on passe ton UID:GID directement.
    const identity = this.engine.rootless ? ["--userns", "keep-id"] : ["--user", `${uid}:${gid}`];
    const args = [
      "run", "-d",
      "--name", containerName(p.name),
      ...identity,
      "--label", "agent-browser-farm=1",
      "-v", `${this.store.userDataDir(p.name)}:/profile`,
      // Boucle locale seulement : le port CDP donne le contrôle total du navigateur.
      "-p", `127.0.0.1:${cdpPort(p)}:9223`,
      "--shm-size", "1g",
      "--memory", p.memory,
      "--cpus", p.cpus,
      "--stop-timeout", "20",
      ...Object.entries(profileEnv(p, opts)).flatMap(([k, v]) => ["-e", `${k}=${v}`]),
    ];
    if (opts.vnc) args.push("-p", `127.0.0.1:${vncPort(p)}:6080`);
    if (p.gpu) {
      args.push("--device", "/dev/dri");
      // Le conteneur tourne avec l'UID de l'utilisateur : il lui faut le groupe des nœuds du GPU
      // (render, video), sinon Chrome ne peut pas les ouvrir et retombe sur le rendu logiciel.
      // Podman sans root ne peut pas ajouter un GID de l'hôte : keep-groups transmet tes groupes.
      if (this.engine.rootless) args.push("--group-add", "keep-groups");
      else for (const gid of driGroups()) args.push("--group-add", String(gid));
    }
    // Profil seccomp qui autorise les espaces de noms utilisateur : la sandbox de Chrome en a besoin.
    // FARM_SECCOMP=default pour garder celui de Docker, ou un chemin vers un autre profil.
    const seccomp = process.env.FARM_SECCOMP ?? join(ROOT, "docker", "seccomp-chrome.json");
    if (seccomp !== "default") args.push("--security-opt", `seccomp=${seccomp}`);
    // Arguments docker supplémentaires (réseau, hôtes…), ex. en CI : --add-host=host.docker.internal:host-gateway
    if (process.env.FARM_DOCKER_ARGS) args.push(...process.env.FARM_DOCKER_ARGS.split(/\s+/).filter(Boolean));
    args.push(this.image);
    this.docker(args);
  }

  async stop(p: ProfileConfig): Promise<void> {
    this.docker(["stop", containerName(p.name)], true);
    this.docker(["rm", containerName(p.name)], true);
  }

  logs(p: ProfileConfig, tail = 100): string {
    const r = spawnSync(this.engine.bin, ["logs", "--tail", String(tail), containerName(p.name)], { encoding: "utf8" });
    return `${r.stdout ?? ""}${r.stderr ?? ""}`; // le journal de Chrome sort sur stderr
  }
}

function driGroups(): number[] {
  try {
    return [...new Set(readdirSync("/dev/dri").map((f) => statSync(join("/dev/dri", f)).gid))].filter((g) => g !== 0);
  } catch {
    return []; // pas de /dev/dri ici (macOS, machine sans GPU) : Docker le signalera
  }
}

// --- Local ---------------------------------------------------------------------

function findChrome(browser?: string): string {
  // FARM_BIN_CHROMIUM, FARM_BIN_CFT… pour tester plusieurs navigateurs en local.
  const specific = browser ? process.env[`FARM_BIN_${browser.toUpperCase()}`] : undefined;
  if (specific) return specific;
  if (process.env.FARM_CHROME_BIN) return process.env.FARM_CHROME_BIN;
  for (const c of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"]) {
    const r = spawnSync("sh", ["-c", `command -v ${c}`], { encoding: "utf8" });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  }
  throw new Error("Chrome introuvable : définis FARM_CHROME_BIN");
}

const alive = (pid: number | undefined) => {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

export class LocalRuntime implements Runtime {
  readonly kind = "local" as const;

  constructor(private store: ProfileStore) {}

  isRunning(p: ProfileConfig): boolean {
    return alive(this.store.state(p.name).pid);
  }

  async start(p: ProfileConfig, opts: StartOptions): Promise<void> {
    const home = join(this.store.dir(p.name), "home");
    mkdirSync(home, { recursive: true });
    const log = openSync(join(this.store.dir(p.name), "chrome.log"), "a");
    const env = {
      ...process.env,
      ...profileEnv(p, opts),
      PROFILE_DIR: this.store.userDataDir(p.name),
      CHROME_BIN: findChrome(p.browser),
      DEBUG_PORT: String(cdpPort(p)),
      RELAY_PORT: "", // Chrome écoute déjà sur 127.0.0.1 de l'hôte
      DISPLAY_NUM: String(DISPLAY_BASE + p.index),
      // Pas de conteneur pour filtrer : noVNC, sans mot de passe, reste sur la boucle locale.
      VNC_LISTEN: `127.0.0.1:${vncPort(p)}`,
      VNC_RFB_PORT: String(RFB_BASE + p.index),
      HOME: home,
      // En root, la sandbox de Chrome refuse de démarrer.
      ...(process.getuid?.() === 0 ? { CHROME_NO_SANDBOX: "1" } : {}),
    };
    const child = spawn("bash", [ENTRYPOINT], { env, detached: true, stdio: ["ignore", log, log] });
    closeSync(log);
    child.unref();
    this.store.setState(p.name, { pid: child.pid });
  }

  logs(p: ProfileConfig, tail = 100): string {
    const f = join(this.store.dir(p.name), "chrome.log");
    return existsSync(f) ? readFileSync(f, "utf8").split("\n").slice(-tail).join("\n") : "";
  }

  async stop(p: ProfileConfig): Promise<void> {
    const pid = this.store.state(p.name).pid;
    if (!alive(pid)) return;
    process.kill(pid!, "SIGTERM"); // le script arrête Chrome proprement, puis Xvfb
    const deadline = Date.now() + 20_000;
    while (alive(pid) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
    if (alive(pid)) process.kill(-pid!, "SIGKILL"); // tout le groupe de processus
  }
}

export function defaultRuntimeKind(): "docker" | "local" {
  const k = process.env.FARM_RUNTIME ?? "docker";
  if (k !== "local" && k !== "docker") throw new Error(`FARM_RUNTIME inconnu : ${k} (docker ou local)`);
  return k;
}
