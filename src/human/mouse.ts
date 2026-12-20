/**
 * Trajectoires de souris crédibles :
 * - courbe de Bézier cubique, points de contrôle décalés d'un côté du segment ;
 * - durée selon la loi de Fitts (cible loin ou petite = plus long) ;
 * - profil de vitesse « minimum jerk » (accélère, puis freine à l'approche) ;
 * - léger tremblement au milieu du trajet, nul à l'arrivée ;
 * - parfois un dépassement de la cible, suivi d'une petite correction.
 */
import { clamp, gaussian, uniform } from "./random.ts";

export interface Point {
  x: number;
  y: number;
}

export interface TimedPoint extends Point {
  /** Délai en ms depuis le point précédent. */
  dt: number;
}

export interface MouseOptions {
  /** Largeur de la cible en px (pour Fitts). */
  targetWidth?: number;
  /** Fréquence d'échantillonnage simulée (Hz). Une souris réelle remonte ~60-125 Hz. */
  hz?: number;
  /** Probabilité de dépasser une cible lointaine. */
  overshootChance?: number;
}

const FITTS_A = 120; // ms
const FITTS_B = 140; // ms par bit

const minimumJerk = (t: number) => t * t * t * (10 - 15 * t + 6 * t * t);

function bezier(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
}

function segment(from: Point, to: Point, width: number, hz: number): TimedPoint[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return [{ ...to, dt: 1000 / hz }];

  const duration = (FITTS_A + FITTS_B * Math.log2(dist / Math.max(width, 1) + 1)) * uniform(0.85, 1.2);
  const steps = clamp(Math.round((duration / 1000) * hz), 3, 200);

  // Normale au segment : la courbe part d'un côté, comme un poignet qui pivote.
  const nx = -dy / dist;
  const ny = dx / dist;
  const spread = Math.min(dist * 0.25, 180);
  const side = Math.random() < 0.5 ? -1 : 1;
  const c1 = {
    x: from.x + dx * uniform(0.2, 0.4) + nx * side * spread * uniform(0.3, 1),
    y: from.y + dy * uniform(0.2, 0.4) + ny * side * spread * uniform(0.3, 1),
  };
  const c2 = {
    x: from.x + dx * uniform(0.6, 0.8) + nx * side * spread * uniform(0, 0.6),
    y: from.y + dy * uniform(0.6, 0.8) + ny * side * spread * uniform(0, 0.6),
  };

  const out: TimedPoint[] = [];
  let last = { x: Math.round(from.x), y: Math.round(from.y) };
  for (let i = 1; i <= steps; i++) {
    const t = minimumJerk(i / steps);
    const p = bezier(from, c1, c2, to, t);
    const tremor = Math.sin(Math.PI * (i / steps)) * 0.8; // nul aux extrémités
    const pt = {
      x: Math.round(p.x + gaussian(0, tremor)),
      y: Math.round(p.y + gaussian(0, tremor)),
    };
    const dt = (duration / steps) * uniform(0.8, 1.25);
    // Une vraie souris n'émet pas d'événement quand elle ne bouge pas.
    if (pt.x === last.x && pt.y === last.y && i < steps) continue;
    out.push({ ...pt, dt });
    last = pt;
  }
  const end = out[out.length - 1];
  if (!end || end.x !== Math.round(to.x) || end.y !== Math.round(to.y)) {
    out.push({ x: Math.round(to.x), y: Math.round(to.y), dt: 1000 / hz });
  }
  return out;
}

/** Calcule le chemin complet de `from` à `to`. */
export function mousePath(from: Point, to: Point, opts: MouseOptions = {}): TimedPoint[] {
  const width = opts.targetWidth ?? 40;
  const hz = opts.hz ?? 75;
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  const overshoot = dist > 250 && Math.random() < (opts.overshootChance ?? 0.25);

  if (!overshoot) return dedupe(segment(from, to, width, hz));

  const ux = (to.x - from.x) / dist;
  const uy = (to.y - from.y) / dist;
  const extra = uniform(8, 25) + width * 0.3;
  const past = {
    x: to.x + ux * extra + gaussian(0, 4),
    y: to.y + uy * extra + gaussian(0, 4),
  };
  const first = segment(from, past, width, hz);
  const correction = segment(past, to, width * 2, hz);
  if (correction[0]) correction[0].dt += uniform(60, 160); // micro-pause avant de corriger
  return dedupe([...first, ...correction]);
}

/** Fusionne les points identiques consécutifs (une vraie souris n'émet rien sans bouger). */
function dedupe(points: TimedPoint[]): TimedPoint[] {
  const out: TimedPoint[] = [];
  let carry = 0;
  for (const p of points) {
    const prev = out[out.length - 1];
    if (prev && prev.x === p.x && prev.y === p.y) {
      carry += p.dt;
      continue;
    }
    out.push({ ...p, dt: p.dt + carry });
    carry = 0;
  }
  return out;
}

/** Point de clic dans une boîte : autour du centre, jamais pile au centre ni au bord. */
export function pickPointInBox(box: { x: number; y: number; width: number; height: number }): Point {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  return {
    x: Math.round(clamp(gaussian(cx, box.width / 6), box.x + box.width * 0.15, box.x + box.width * 0.85)),
    y: Math.round(clamp(gaussian(cy, box.height / 6), box.y + box.height * 0.2, box.y + box.height * 0.8)),
  };
}
