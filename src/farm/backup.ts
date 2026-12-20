/**
 * Sauvegarde et restauration d'un profil en .tar.gz (tar du système).
 * L'archive contient les cookies et donc des sessions connectées : sous Linux avec
 * --password-store=basic, leur chiffrement est symbolique. Traite l'archive comme un secret.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { DISPOSABLE, NAME_RE, type ProfileConfig, type ProfileStore, writeJson } from "./store.ts";

function tar(args: string[]) {
  const r = spawnSync("tar", args, { encoding: "utf8" });
  if (r.error) throw new Error(`tar introuvable : ${r.error.message}`);
  if (r.status !== 0) throw new Error(`tar a échoué : ${r.stderr.trim()}`);
}

export function backupProfile(store: ProfileStore, name: string, outDir: string): string {
  store.get(name);
  mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const out = resolve(outDir, `${name}-${stamp}.tar.gz`);
  tar([
    "-czf", out,
    ...DISPOSABLE.map((d) => `--exclude=${d}`),
    "-C", store.dir(name),
    "profile.json", "user-data",
  ]);
  return out;
}

export function restoreProfile(store: ProfileStore, archive: string, newName?: string): ProfileConfig {
  if (!existsSync(archive)) throw new Error(`archive introuvable : ${archive}`);
  mkdirSync(store.root, { recursive: true });
  const tmp = mkdtempSync(join(store.root, ".restore-"));
  try {
    tar(["-xzf", resolve(archive), "-C", tmp]);
    const f = join(tmp, "profile.json");
    if (!existsSync(f) || !existsSync(join(tmp, "user-data"))) throw new Error("archive invalide : profile.json ou user-data manquant");
    const cfg = JSON.parse(readFileSync(f, "utf8")) as ProfileConfig;
    const name = newName ?? cfg.name;
    if (!NAME_RE.test(name)) throw new Error(`nom invalide : ${name}`);
    if (store.exists(name)) throw new Error(`le profil ${name} existe déjà (utilise --name)`);
    // L'index (donc les ports) est réattribué : celui d'origine peut être pris ici.
    const restored: ProfileConfig = { ...cfg, name, index: store.nextIndex() };
    writeJson(f, restored);
    renameSync(tmp, store.dir(name));
    return restored;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
