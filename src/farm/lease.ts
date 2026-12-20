/**
 * Bail exclusif sur un profil : un seul agent le pilote à la fois.
 * Deux agents sur le même onglet se marchent dessus (clics croisés, navigation concurrente)
 * et produisent exactement le comportement erratique que les anti-bots repèrent.
 *
 * Le bail est un fichier lease.json créé de façon atomique (O_EXCL), avec une échéance
 * renouvelée par un heartbeat. Un bail est périmé si son échéance est passée, ou si son
 * processus n'existe plus sur la même machine.
 */
import { openSync, closeSync, unlinkSync, writeSync, readFileSync, existsSync } from "node:fs";
import { hostname } from "node:os";
import { type ProfileStore, writeJson } from "./store.ts";

export interface LeaseRecord {
  holder: string;
  pid: number;
  host: string;
  acquiredAt: string;
  expiresAt: string;
}

export class LeaseBusyError extends Error {
  constructor(
    readonly profile: string,
    readonly current: LeaseRecord,
  ) {
    super(`profil ${profile} déjà pris par « ${current.holder} » (pid ${current.pid} sur ${current.host}) jusqu'à ${current.expiresAt}`);
  }
}

const pidAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};

export function readLease(store: ProfileStore, name: string): LeaseRecord | undefined {
  const f = store.file(name, "lease.json");
  if (!existsSync(f)) return undefined;
  try {
    return JSON.parse(readFileSync(f, "utf8")) as LeaseRecord;
  } catch {
    return undefined; // fichier vide ou corrompu : considéré comme absent
  }
}

export function isStale(l: LeaseRecord | undefined): boolean {
  if (!l) return true;
  if (Date.parse(l.expiresAt) < Date.now()) return true;
  if (l.pid === 0) return false; // bail CLI : lié au détenteur, pas à un processus
  return l.host === hostname() && !pidAlive(l.pid);
}

/**
 * Bail « CLI » : chaque commande est un processus éphémère, le bail est donc lié au nom
 * du détenteur (pid 0) et prolongé à chaque commande. Refuse si un autre détenteur le tient.
 */
export function touchLease(store: ProfileStore, name: string, holder: string, ttlMs: number): LeaseRecord {
  const cur = readLease(store, name);
  if (cur && !isStale(cur) && cur.holder !== holder) throw new LeaseBusyError(name, cur);
  const now = Date.now();
  const record: LeaseRecord = {
    holder,
    pid: 0,
    host: hostname(),
    acquiredAt: cur && !isStale(cur) ? cur.acquiredAt : new Date(now).toISOString(),
    expiresAt: new Date(now + ttlMs).toISOString(),
  };
  if (!cur) {
    try {
      const fd = openSync(store.file(name, "lease.json"), "wx");
      writeSync(fd, JSON.stringify(record, null, 2) + "\n");
      closeSync(fd);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      return touchLease(store, name, holder, ttlMs); // un concurrent vient de le créer
    }
  } else {
    writeJson(store.file(name, "lease.json"), record);
  }
  store.setState(name, { lastUsedAt: new Date(now).toISOString() });
  return record;
}

export class Lease {
  private timer: NodeJS.Timeout | undefined;
  private lost = false;

  constructor(
    private store: ProfileStore,
    readonly profile: string,
    public record: LeaseRecord,
    private ttlMs: number,
  ) {}

  /** Renouvelle automatiquement le bail tant que le processus vit. */
  keepAlive(): this {
    this.timer = setInterval(() => {
      try {
        this.renew();
      } catch {
        this.lost = true;
        clearInterval(this.timer);
      }
    }, Math.max(1000, this.ttlMs / 3));
    this.timer.unref();
    return this;
  }

  get isLost() {
    return this.lost;
  }

  renew(): void {
    const cur = readLease(this.store, this.profile);
    if (!cur || cur.acquiredAt !== this.record.acquiredAt || cur.pid !== this.record.pid) {
      throw new Error(`bail perdu sur ${this.profile}`);
    }
    this.record = { ...cur, expiresAt: new Date(Date.now() + this.ttlMs).toISOString() };
    writeJson(this.store.file(this.profile, "lease.json"), this.record);
    this.store.setState(this.profile, { lastUsedAt: new Date().toISOString() });
  }

  release(): void {
    clearInterval(this.timer);
    const cur = readLease(this.store, this.profile);
    if (cur && cur.acquiredAt === this.record.acquiredAt && cur.pid === this.record.pid) {
      try {
        unlinkSync(this.store.file(this.profile, "lease.json"));
      } catch {
        /* déjà supprimé */
      }
    }
    this.store.setState(this.profile, { lastUsedAt: new Date().toISOString() });
  }
}

export function acquireLease(store: ProfileStore, name: string, holder: string, ttlMs = 120_000): Lease {
  const file = store.file(name, "lease.json");
  const now = Date.now();
  const record: LeaseRecord = {
    holder,
    pid: process.pid,
    host: hostname(),
    acquiredAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ttlMs).toISOString(),
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(file, "wx"); // échoue si le fichier existe : c'est le verrou
      writeSync(fd, JSON.stringify(record, null, 2) + "\n");
      closeSync(fd);
      store.setState(name, { lastUsedAt: record.acquiredAt });
      return new Lease(store, name, record, ttlMs);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const cur = readLease(store, name);
      if (cur && !isStale(cur)) throw new LeaseBusyError(name, cur);
      // Bail périmé : on le libère et on retente une fois. On relit juste avant pour ne pas
      // supprimer le bail tout neuf d'un concurrent (fenêtre résiduelle minime, acceptable
      // pour quelques agents sur une machine).
      const again = readLease(store, name);
      if (again && cur && again.acquiredAt !== cur.acquiredAt) continue;
      try {
        unlinkSync(file);
      } catch {
        /* un autre processus l'a déjà fait */
      }
    }
  }
  const cur = readLease(store, name);
  throw cur ? new LeaseBusyError(name, cur) : new Error(`impossible de prendre le bail sur ${name}`);
}

export function forceRelease(store: ProfileStore, name: string): boolean {
  try {
    unlinkSync(store.file(name, "lease.json"));
    return true;
  } catch {
    return false;
  }
}
