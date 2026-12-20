/**
 * Frappe au clavier via Input.dispatchKeyEvent (keydown/keypress/input/keyup réels),
 * pas Input.insertText qui ne déclenche aucun événement clavier.
 */
import { humanDelay, uniform } from "./random.ts";

export interface KeyDef {
  key: string;
  code: string;
  keyCode: number;
  text?: string;
}

const SPECIAL: Record<string, KeyDef> = {
  Enter: { key: "Enter", code: "Enter", keyCode: 13, text: "\r" },
  Tab: { key: "Tab", code: "Tab", keyCode: 9 },
  Backspace: { key: "Backspace", code: "Backspace", keyCode: 8 },
  Escape: { key: "Escape", code: "Escape", keyCode: 27 },
  ArrowDown: { key: "ArrowDown", code: "ArrowDown", keyCode: 40 },
  ArrowUp: { key: "ArrowUp", code: "ArrowUp", keyCode: 38 },
  ArrowLeft: { key: "ArrowLeft", code: "ArrowLeft", keyCode: 37 },
  ArrowRight: { key: "ArrowRight", code: "ArrowRight", keyCode: 39 },
  PageDown: { key: "PageDown", code: "PageDown", keyCode: 34 },
  PageUp: { key: "PageUp", code: "PageUp", keyCode: 33 },
};

const PUNCT: Record<string, [string, number]> = {
  " ": ["Space", 32],
  ".": ["Period", 190],
  ",": ["Comma", 188],
  "-": ["Minus", 189],
  "'": ["Quote", 222],
  "/": ["Slash", 191],
  ";": ["Semicolon", 186],
  "=": ["Equal", 187],
  "@": ["Digit2", 50],
};

export function keyDef(name: string): KeyDef {
  const special = SPECIAL[name];
  if (special) return special;
  return charDef(name);
}

export function charDef(ch: string): KeyDef {
  if (/^[a-z]$/i.test(ch)) {
    const up = ch.toUpperCase();
    return { key: ch, code: `Key${up}`, keyCode: up.charCodeAt(0), text: ch };
  }
  if (/^[0-9]$/.test(ch)) return { key: ch, code: `Digit${ch}`, keyCode: ch.charCodeAt(0), text: ch };
  const p = PUNCT[ch];
  if (p) return { key: ch, code: p[0], keyCode: p[1], text: ch };
  // Accents, emoji, etc. : pas de code physique fiable, le texte suffit.
  return { key: ch, code: "", keyCode: 0, text: ch };
}

/** Délai avant le caractère suivant : plus long après un espace ou une ponctuation, pauses de réflexion rares. */
export function interKeyDelay(prev: string | undefined, wpm = 55): number {
  const base = 60000 / (wpm * 5); // ms par caractère
  let d = humanDelay(base, base * 0.35, 25);
  if (prev === " ") d += uniform(20, 90);
  if (prev && /[.,;:!?]/.test(prev)) d += uniform(120, 350);
  if (Math.random() < 0.03) d += uniform(300, 900);
  return d;
}

/** Durée d'appui sur une touche. */
export const keyHold = () => humanDelay(85, 25, 35);
