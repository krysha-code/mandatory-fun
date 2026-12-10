/** Small seeded RNG (mulberry32). State lives in GameState.rng so games replay exactly. */

export interface RngHolder {
  rng: number;
}

/** Returns a float in [0, 1) and advances the holder's RNG state. */
export function nextFloat(h: RngHolder): number {
  h.rng = (h.rng + 0x6d2b79f5) | 0;
  let t = h.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Random integer in [0, n). */
export function nextInt(h: RngHolder, n: number): number {
  return Math.floor(nextFloat(h) * n);
}

/** Picks one item at random; undefined for an empty list. */
export function pick<T>(h: RngHolder, items: readonly T[]): T | undefined {
  if (items.length === 0) return undefined;
  return items[nextInt(h, items.length)];
}

/** Fisher-Yates shuffle into a new array. */
export function shuffle<T>(h: RngHolder, items: readonly T[]): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = nextInt(h, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
