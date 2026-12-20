export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, ms)));

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export const uniform = (min: number, max: number) => min + Math.random() * (max - min);

/** Loi normale (Box-Muller). */
export function gaussian(mean = 0, sd = 1): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Délai humain : normal tronqué, jamais négatif. */
export const humanDelay = (mean: number, sd = mean * 0.3, min = mean * 0.3) =>
  Math.max(min, gaussian(mean, sd));
