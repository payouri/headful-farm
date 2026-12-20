import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir, hostname } from "node:os";
import { join } from "node:path";
import { ProfileStore } from "../../src/farm/store.ts";
import { LeaseBusyError, acquireLease, readLease, touchLease } from "../../src/farm/lease.ts";
import { backupProfile, restoreProfile } from "../../src/farm/backup.ts";

const tmpStore = () => new ProfileStore(mkdtempSync(join(tmpdir(), "farm-")));

test("store : création, index libres, mise à jour, noms invalides", () => {
  const s = tmpStore();
  assert.equal(s.create("a").index, 0);
  assert.equal(s.create("b", { tz: "America/Bogota" }).tz, "America/Bogota");
  s.remove("a");
  assert.equal(s.create("c").index, 0, "l'index libéré est réutilisé");
  assert.equal(s.update("b", { proxy: "http://x:1", index: 99 } as never).index, 1, "l'index n'est pas modifiable");
  assert.throws(() => s.create("Pas Bon"));
  assert.throws(() => s.create("b"));
});

test("store : --from copie sans verrous ni caches", () => {
  const s = tmpStore();
  s.create("modele");
  const ud = s.userDataDir("modele");
  mkdirSync(join(ud, "Default", "Cache"), { recursive: true });
  writeFileSync(join(ud, "Default", "Cookies"), "x");
  writeFileSync(join(ud, "SingletonLock"), "x");
  s.create("copie", { from: "modele" });
  const cd = s.userDataDir("copie");
  assert.ok(existsSync(join(cd, "Default", "Cookies")));
  assert.ok(!existsSync(join(cd, "Default", "Cache")));
  assert.ok(!existsSync(join(cd, "SingletonLock")));
});

test("bail : exclusif, repris si le processus est mort", () => {
  const s = tmpStore();
  s.create("p");
  const l = acquireLease(s, "p", "agent-a", 60_000);
  assert.throws(() => acquireLease(s, "p", "agent-b"), LeaseBusyError);
  l.release();
  assert.equal(readLease(s, "p"), undefined);
  writeFileSync(s.file("p", "lease.json"), JSON.stringify({ holder: "mort", pid: 999999, host: hostname(), acquiredAt: "x", expiresAt: new Date(Date.now() + 3600e3).toISOString() }));
  acquireLease(s, "p", "agent-c").release();
});

test("bail CLI : lié au détenteur, prolongé, refusé aux autres, repris après échéance", () => {
  const s = tmpStore();
  s.create("p");
  const first = touchLease(s, "p", "claude", 60_000);
  const again = touchLease(s, "p", "claude", 60_000);
  assert.equal(again.acquiredAt, first.acquiredAt);
  assert.throws(() => touchLease(s, "p", "autre", 60_000), LeaseBusyError);
  touchLease(s, "p", "claude", -1); // échéance passée
  assert.equal(touchLease(s, "p", "autre", 60_000).holder, "autre");
});

test("sauvegarde puis restauration sous un autre nom, sans caches", () => {
  const s = tmpStore();
  s.create("src", { note: "compte A" });
  const ud = s.userDataDir("src");
  mkdirSync(join(ud, "Default", "GPUCache"), { recursive: true });
  writeFileSync(join(ud, "Default", "Cookies"), "cookies");
  const archive = backupProfile(s, "src", join(s.root, "..", "bk-" + Date.now()));
  assert.throws(() => restoreProfile(s, archive), /existe déjà/);
  const r = restoreProfile(s, archive, "dst");
  assert.equal(r.note, "compte A");
  assert.notEqual(r.index, s.get("src").index);
  assert.ok(existsSync(join(s.userDataDir("dst"), "Default", "Cookies")));
  assert.ok(!existsSync(join(s.userDataDir("dst"), "Default", "GPUCache")));
});
