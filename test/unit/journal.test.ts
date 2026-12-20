import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendEvent, detectIncident, rankBrowsers, readEvents, removeLastIncident, type JournalEvent } from "../../src/farm/journal.ts";

const ev = (browser: string, kind: JournalEvent["kind"], extra: Partial<JournalEvent> = {}): JournalEvent => ({ ts: new Date().toISOString(), profile: `${browser}-1`, browser, kind, ...extra });

test("classement : incidents pondérés pour 100 pages, du plus repéré au moins repéré", () => {
  const events = [
    ...Array.from({ length: 100 }, () => ev("chrome", "page", { site: "exemple.fr" })),
    ev("chrome", "incident", { type: "captcha", site: "exemple.fr" }),
    ...Array.from({ length: 50 }, () => ev("cft", "page", { site: "exemple.fr" })),
    ev("cft", "incident", { type: "checkpoint", site: "exemple.fr" }),
    ev("cft", "doctor", { warnings: 3, fails: 0 }),
  ];
  const r = rankBrowsers(events);
  assert.deepEqual(r.map((x) => x.browser), ["cft", "chrome"]);
  assert.equal(r[0]!.score, 8); // checkpoint (4) sur 50 pages
  assert.equal(r[1]!.score, 2); // captcha (2) sur 100 pages
  assert.equal(r[0]!.doctorWarnings, 3);
  assert.equal(rankBrowsers(events, "autre.fr").every((x) => x.pages === 0), true);
});

test("journal : ajout, lecture, retrait du dernier incident", () => {
  const root = mkdtempSync(join(tmpdir(), "journal-"));
  appendEvent(root, { profile: "p", browser: "chrome", kind: "page" });
  appendEvent(root, { profile: "p", browser: "chrome", kind: "incident", type: "captcha", auto: true });
  assert.equal(readEvents(root).length, 2);
  assert.equal(removeLastIncident(root, "p")?.type, "captcha");
  assert.equal(readEvents(root).length, 1);
  assert.equal(removeLastIncident(root, "p"), undefined);
});

test("détection : signaux clairs uniquement", () => {
  const base = { url: "https://www.exemple.fr/accueil/", title: "Accueil", text: "", iframes: "" };
  assert.equal(detectIncident(base), undefined);
  assert.equal(detectIncident({ ...base, iframes: "https://www.google.com/recaptcha/api2/anchor" })?.type, "captcha");
  assert.equal(detectIncident({ ...base, title: "Just a moment..." })?.type, "captcha");
  assert.equal(detectIncident({ ...base, url: "https://www.exemple.fr/checkpoint/challenge/abc" })?.type, "checkpoint");
  assert.equal(detectIncident({ ...base, title: "Access Denied" })?.type, "blocked");
  assert.equal(detectIncident({ ...base, text: "Article sur les captchas modernes" }), undefined, "le mot seul ne suffit pas");
});
