import { test } from "node:test";
import assert from "node:assert/strict";
import { type AXNode, capLines, diffLines, parseRef, renderSnapshot } from "../../src/cdp/snapshot.ts";

const v = (value: unknown) => ({ type: "string", value });
const nodes: AXNode[] = [
  { nodeId: "1", ignored: false, role: v("RootWebArea"), name: v("Connexion"), childIds: ["2", "3"] },
  { nodeId: "2", ignored: false, role: v("generic"), parentId: "1", childIds: ["4", "5", "6"] },
  { nodeId: "3", ignored: true, role: v("generic"), parentId: "1", childIds: ["7"] },
  { nodeId: "4", ignored: false, role: v("heading"), name: v("Bienvenue"), parentId: "2", properties: [{ name: "level", value: v(1) }], childIds: ["8"] },
  { nodeId: "5", ignored: false, role: v("textbox"), name: v("E-mail"), value: v("a@b.c"), parentId: "2", backendDOMNodeId: 42, properties: [{ name: "required", value: v(true) }] },
  { nodeId: "6", ignored: false, role: v("StaticText"), name: v("  Un   texte  "), parentId: "2" },
  { nodeId: "7", ignored: false, role: v("button"), name: v("Envoyer"), parentId: "3", backendDOMNodeId: 99, properties: [{ name: "disabled", value: v(false) }] },
  { nodeId: "8", ignored: false, role: v("StaticText"), name: v("Bienvenue"), parentId: "4" },
];

test("rendu complet : conteneurs transparents remontés, refs, états, texte nettoyé", () => {
  assert.deepEqual(renderSnapshot(nodes), [
    "# Connexion",
    '- heading "Bienvenue" [level=1]',
    '- textbox "E-mail" [ref=e42] [required] value="a@b.c"',
    "- text: Un texte",
    '- button "Envoyer" [ref=e99]',
  ]);
});

test("mode interactif : ni texte libre, ni enfants des feuilles", () => {
  const out = renderSnapshot(nodes, { interactiveOnly: true });
  assert.ok(!out.some((l) => l.includes("text:")));
  assert.deepEqual(out.filter((l) => l.includes("ref=")), ['- textbox "E-mail" [ref=e42] [required] value="a@b.c"', '- button "Envoyer" [ref=e99]']);
});

test("textes tronqués à maxTextLength", () => {
  const long: AXNode[] = [{ nodeId: "1", ignored: false, role: v("RootWebArea"), name: v("x".repeat(500)) }];
  assert.equal(renderSnapshot(long, { maxTextLength: 10 })[0], `# ${"x".repeat(9)}…`);
});

test("diff : ajouts, retraits, doublons, aucun changement", () => {
  assert.equal(diffLines(["- a", "- b"], ["- a", "- b"]), "(aucun changement)");
  assert.equal(diffLines(["- a", "- b"], ["- a", "- c"]), "- b\n+ c");
  assert.equal(diffLines(["- a"], ["- a", "- a"]), "+ a");
});

test("refs : aller-retour et rejet des refs invalides", () => {
  assert.equal(parseRef("e123"), 123);
  assert.throws(() => parseRef("123"));
  assert.throws(() => parseRef("e12x"));
});

test("capLines coupe proprement", () => {
  const out = capLines(["aaaa", "bbbb", "cccc"], 10);
  assert.match(out, /^aaaa\nbbbb\n… \(1 lignes coupées/);
});
