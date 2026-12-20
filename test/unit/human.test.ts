import { test } from "node:test";
import assert from "node:assert/strict";
import { mousePath, pickPointInBox } from "../../src/human/mouse.ts";
import { charDef, keyDef } from "../../src/human/keyboard.ts";

const total = (pts: { dt: number }[]) => pts.reduce((s, p) => s + p.dt, 0);

test("la trajectoire finit exactement sur la cible, en entiers", () => {
  for (let i = 0; i < 50; i++) {
    const to = { x: 200 + i * 13, y: 600 - i * 7 };
    const p = mousePath({ x: 10, y: 10 }, to);
    const last = p[p.length - 1]!;
    assert.deepEqual({ x: last.x, y: last.y }, to);
    assert.ok(p.every((q) => Number.isInteger(q.x) && Number.isInteger(q.y) && q.dt > 0));
  }
});

test("loi de Fitts : plus loin et plus petit = plus long (en moyenne)", () => {
  const avg = (d: number, w: number) => {
    let s = 0;
    for (let i = 0; i < 200; i++) s += total(mousePath({ x: 0, y: 0 }, { x: d, y: 0 }, { targetWidth: w, overshootChance: 0 }));
    return s / 200;
  };
  assert.ok(avg(800, 20) > avg(100, 20) * 1.4);
  assert.ok(avg(400, 10) > avg(400, 200) * 1.2);
});

test("pas d'événements redondants (deux points identiques à la suite)", () => {
  const p = mousePath({ x: 0, y: 0 }, { x: 300, y: 200 });
  for (let i = 1; i < p.length - 1; i++) assert.ok(p[i]!.x !== p[i - 1]!.x || p[i]!.y !== p[i - 1]!.y);
});

test("point de clic dans la zone intérieure de l'élément", () => {
  const box = { x: 100, y: 50, width: 200, height: 40 };
  for (let i = 0; i < 500; i++) {
    const p = pickPointInBox(box);
    assert.ok(p.x >= 130 && p.x <= 270 && p.y >= 58 && p.y <= 82, JSON.stringify(p));
  }
});

test("touches : lettres, chiffres, accents, spéciales", () => {
  assert.deepEqual(charDef("a"), { key: "a", code: "KeyA", keyCode: 65, text: "a" });
  assert.deepEqual(charDef("7"), { key: "7", code: "Digit7", keyCode: 55, text: "7" });
  assert.equal(charDef("é").text, "é");
  assert.equal(keyDef("Enter").keyCode, 13);
});
