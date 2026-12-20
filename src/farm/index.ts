/**
 * API de gestion des profils. La CLI `farm` n'est qu'une façade ;
 * un serveur MCP ou un orchestrateur d'agents appelle directement cette classe.
 *
 *   const farm = new Farm();
 *   const { endpoint, lease } = await farm.acquire("p1", { holder: "agent-42" });
 *   const browser = await Browser.connect(endpoint);
 *   ...
 *   lease.release();
 */
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { backupProfile, restoreProfile } from "./backup.ts";
import { type Check, probeProfile } from "./doctor.ts";
import { type BrowserRank, INCIDENTS, type IncidentType, appendEvent, rankBrowsers, readEvents, removeLastIncident } from "./journal.ts";
import { Lease, type LeaseRecord, acquireLease, forceRelease, isStale, readLease } from "./lease.ts";
import {
  DockerRuntime, LocalRuntime, type Runtime, cdpAlive, cdpPort, defaultRuntimeKind, endpointOf, vncPort, waitForCdp,
} from "./runtime.ts";
import { type CreateOptions, type ProfileConfig, type ProfileState, ProfileStore } from "./store.ts";

export interface ProfileStatus {
  config: ProfileConfig;
  state: ProfileState;
  running: boolean;
  endpoint: string;
  /** Bail actif, s'il y en a un (les baux périmés sont ignorés). */
  lease?: LeaseRecord;
}

export interface AcquireOptions {
  /** Qui prend le profil (nom d'agent, id de tâche) : affiché aux autres. */
  holder: string;
  /** Durée du bail sans heartbeat. Défaut : 2 min. */
  ttlMs?: number;
  vnc?: boolean;
  /** Lance le profil s'il est arrêté. Défaut : true. */
  autoStart?: boolean;
}

/** Réglages dont le changement demande un redémarrage. */
const RESTART_KEYS: (keyof ProfileConfig)[] = ["browser", "tz", "lang", "acceptLang", "proxy", "screen", "memory", "cpus", "gpu", "gpuBackend"];

export class Farm {
  readonly store: ProfileStore;
  private runtimes: Record<"docker" | "local", Runtime>;
  readonly defaultRuntime: "docker" | "local";

  constructor(opts: { root?: string; runtime?: "docker" | "local" } = {}) {
    // Hors du dépôt par défaut : la CLI est lancée depuis n'importe quel dossier, et les
    // profils contiennent des sessions connectées qui n'ont rien à faire dans un projet.
    this.store = new ProfileStore(resolve(opts.root ?? process.env.FARM_DIR ?? join(homedir(), ".agent-browser-farm", "profiles")));
    this.runtimes = { docker: new DockerRuntime(this.store), local: new LocalRuntime(this.store) };
    this.defaultRuntime = opts.runtime ?? defaultRuntimeKind();
  }

  /** Le runtime qui a lancé le profil (pour l'arrêter avec le bon), sinon celui par défaut. */
  private runtimeOf(name: string): Runtime {
    return this.runtimes[this.store.state(name).runtime ?? this.defaultRuntime];
  }

  runtime(kind?: "docker" | "local"): Runtime {
    return this.runtimes[kind ?? this.defaultRuntime];
  }

  get docker(): DockerRuntime {
    return this.runtimes.docker as DockerRuntime;
  }

  // --- Cycle de vie ------------------------------------------------------------

  create(name: string, opts: CreateOptions = {}): ProfileConfig {
    if (opts.from) {
      this.store.get(opts.from);
      if (this.isRunning(opts.from)) throw new Error(`arrête d'abord ${opts.from} pour copier un profil cohérent`);
    }
    return this.store.create(name, opts);
  }

  list(): ProfileStatus[] {
    return this.store.list().map((p) => this.status(p.name));
  }

  isRunning(name: string): boolean {
    return this.runtimeOf(name).isRunning(this.store.get(name));
  }

  status(name: string): ProfileStatus {
    const config = this.store.get(name);
    const lease = readLease(this.store, name);
    return {
      config,
      state: this.store.state(name),
      running: this.runtimeOf(name).isRunning(config),
      endpoint: endpointOf(config),
      lease: lease && !isStale(lease) ? lease : undefined,
    };
  }

  /** Lance le profil (idempotent) et attend que le CDP réponde. Renvoie l'endpoint. */
  async start(name: string, opts: { vnc?: boolean } = {}): Promise<string> {
    const p = this.store.get(name);
    const rt = this.runtimeOf(name);
    if (rt.isRunning(p) && (await cdpAlive(cdpPort(p)))) return endpointOf(p);
    if (rt.isRunning(p)) await rt.stop(p); // tourne mais Chrome ne répond plus : on repart propre

    const conflict = this.store.list().find((o) => o.name !== name && o.index === p.index);
    if (conflict) throw new Error(`index ${p.index} partagé avec ${conflict.name} : ports en conflit`);

    const runtime = this.runtimes[this.defaultRuntime];
    await runtime.start(p, opts);
    this.store.setState(name, {
      runtime: runtime.kind,
      vnc: !!opts.vnc,
      lastStartedAt: new Date().toISOString(),
      lastUsedAt: new Date().toISOString(),
    });
    try {
      await waitForCdp(cdpPort(p), 30_000, () => runtime.isRunning(p));
      const v = (await (await fetch(`${endpointOf(p)}/json/version`)).json()) as { Browser?: string };
      this.store.setState(name, { browserVersion: v.Browser?.split("/")[1] });
    } catch (e) {
      // Récupère le journal avant de tout arrêter : sinon la cause disparaît avec le conteneur.
      const log = runtime.logs(p, 40).trim();
      await runtime.stop(p).catch(() => {});
      throw new Error(`${(e as Error).message}${log ? `\n--- journal de ${name} ---\n${log}` : ""}`);
    }
    return endpointOf(p);
  }

  /** Arrêt propre. Refuse si un agent tient le profil, sauf `force`. */
  async stop(name: string, opts: { force?: boolean } = {}): Promise<void> {
    const st = this.status(name);
    if (st.lease && !opts.force) throw new Error(`${name} est pris par « ${st.lease.holder} » : attends la fin ou utilise --force`);
    if (st.running) await this.runtimeOf(name).stop(st.config);
    if (opts.force) forceRelease(this.store, name);
    this.store.setState(name, { pid: undefined, lastStoppedAt: new Date().toISOString() });
  }

  async restart(name: string, opts: { vnc?: boolean; force?: boolean } = {}): Promise<string> {
    await this.stop(name, opts);
    return this.start(name, opts);
  }

  /** Modifie des réglages. `needsRestart` si le profil tourne et qu'un réglage lu au démarrage a changé. */
  set(name: string, patch: Partial<ProfileConfig>): { config: ProfileConfig; needsRestart: boolean } {
    const before = this.store.get(name);
    const config = this.store.update(name, patch);
    const changed = RESTART_KEYS.some((k) => JSON.stringify(before[k]) !== JSON.stringify(config[k]));
    return { config, needsRestart: changed && this.isRunning(name) };
  }

  async remove(name: string, opts: { force?: boolean } = {}): Promise<void> {
    await this.stop(name, opts);
    this.store.remove(name);
  }

  // --- Baux ----------------------------------------------------------------------

  /**
   * Prend le profil pour un agent : bail exclusif renouvelé automatiquement,
   * profil lancé s'il le faut. Appeler `lease.release()` à la fin.
   */
  async acquire(name: string, opts: AcquireOptions): Promise<{ endpoint: string; lease: Lease }> {
    const lease = acquireLease(this.store, name, opts.holder, opts.ttlMs).keepAlive();
    try {
      const endpoint =
        opts.autoStart === false ? this.requireRunning(name) : await this.start(name, { vnc: opts.vnc });
      return { endpoint, lease };
    } catch (e) {
      lease.release();
      throw e;
    }
  }

  /** Premier profil libre parmi `candidates` (ou tous). Pratique pour un pool d'agents. */
  async acquireAny(opts: AcquireOptions & { candidates?: string[] }): Promise<{ name: string; endpoint: string; lease: Lease }> {
    const names = opts.candidates ?? this.store.list().map((p) => p.name);
    // Les profils déjà lancés d'abord : pas de démarrage à attendre.
    const sorted = names.map((n) => this.status(n)).filter((s) => !s.lease).sort((a, b) => Number(b.running) - Number(a.running));
    for (const s of sorted) {
      try {
        return { name: s.config.name, ...(await this.acquire(s.config.name, opts)) };
      } catch {
        /* pris entre-temps ou démarrage raté : suivant */
      }
    }
    throw new Error("aucun profil libre");
  }

  forceRelease(name: string): boolean {
    return forceRelease(this.store, name);
  }

  /** Arrête les profils sans bail et inactifs depuis `idleMs`. Renvoie les noms arrêtés. */
  async reap(idleMs: number): Promise<string[]> {
    const stopped: string[] = [];
    for (const s of this.list()) {
      if (!s.running || s.lease) continue;
      const last = Date.parse(s.state.lastUsedAt ?? s.state.lastStartedAt ?? "") || 0;
      if (Date.now() - last < idleMs) continue;
      await this.stop(s.config.name);
      stopped.push(s.config.name);
    }
    return stopped;
  }

  // --- Contrôles et sauvegardes --------------------------------------------------

  async doctor(name: string): Promise<Check[]> {
    const st = this.status(name);
    const checks: Check[] = [];
    checks.push({ name: "exécution", level: st.running ? "ok" : "fail", detail: st.running ? `${st.state.runtime ?? this.defaultRuntime}, ${st.endpoint}` : "arrêté" });
    checks.push({ name: "bail", level: "info", detail: st.lease ? `pris par ${st.lease.holder} jusqu'à ${st.lease.expiresAt}` : "libre" });
    const du = spawnSync("du", ["-sh", this.store.userDataDir(name)], { encoding: "utf8" });
    if (du.status === 0) checks.push({ name: "disque", level: "info", detail: du.stdout.split("\t")[0]! });
    if (!st.running) return checks;
    if (!(await cdpAlive(cdpPort(st.config)))) {
      checks.push({ name: "cdp", level: "fail", detail: `pas de réponse sur ${st.endpoint}` });
      return checks;
    }
    // Port de Chrome à l'intérieur du conteneur (9222), ou le port du profil en local.
    const internalPort = (st.state.runtime ?? this.defaultRuntime) === "docker" ? 9222 : cdpPort(st.config);
    const all = [...checks, ...(await probeProfile(st.endpoint, st.config, internalPort))];
    appendEvent(this.store.root, {
      profile: name,
      browser: st.config.browser ?? "chrome",
      version: this.store.state(name).browserVersion,
      kind: "doctor",
      warnings: all.filter((c) => c.level === "warn").length,
      fails: all.filter((c) => c.level === "fail").length,
    });
    return all;
  }

  /** Signale un incident constaté à la main (le journal sert au classement des navigateurs). */
  reportIncident(name: string, type: IncidentType, opts: { site?: string; note?: string } = {}): void {
    if (!(type in INCIDENTS)) throw new Error(`type inconnu : ${type} (${Object.keys(INCIDENTS).join(", ")})`);
    const cfg = this.store.get(name);
    appendEvent(this.store.root, {
      profile: name,
      browser: cfg.browser ?? "chrome",
      version: this.store.state(name).browserVersion,
      kind: "incident",
      type,
      auto: false,
      site: opts.site,
      note: opts.note,
    });
  }

  undoIncident(name: string) {
    this.store.get(name);
    return removeLastIncident(this.store.root, name);
  }

  /** Classement des navigateurs, du plus repéré au moins repéré. */
  rank(opts: { sinceMs?: number; site?: string } = {}): BrowserRank[] {
    return rankBrowsers(readEvents(this.store.root, opts.sinceMs), opts.site);
  }

  /** Sauvegarde. Le profil doit être arrêté (bases SQLite cohérentes), sauf `stopFirst`. */
  async backup(name: string, outDir: string, opts: { stopFirst?: boolean } = {}): Promise<string> {
    if (this.isRunning(name)) {
      if (!opts.stopFirst) throw new Error(`${name} tourne : arrête-le ou utilise --stop`);
      await this.stop(name);
    }
    return backupProfile(this.store, name, outDir);
  }

  restore(archive: string, newName?: string): ProfileConfig {
    return restoreProfile(this.store, archive, newName);
  }

  vncUrl(name: string): string {
    return `http://127.0.0.1:${vncPort(this.store.get(name))}/vnc.html`;
  }

  private requireRunning(name: string): string {
    const st = this.status(name);
    if (!st.running) throw new Error(`${name} est arrêté`);
    return st.endpoint;
  }
}

export { Lease, LeaseBusyError, type LeaseRecord, touchLease } from "./lease.ts";
export { openSession, type AgentSession } from "./session.ts";
export { type ProfileConfig, type ProfileState, type CreateOptions, type BrowserKind, BROWSERS } from "./store.ts";
export { type Check, type Level } from "./doctor.ts";
export { INCIDENTS, type IncidentType, type BrowserRank, type JournalEvent } from "./journal.ts";
