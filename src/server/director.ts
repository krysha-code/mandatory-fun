/**
 * The director decides which variant of each narrator line and scene a room hears and sees next.
 *
 * Every story beat (a night opening, a death, a verdict...) has several recorded variants. Picking by
 * plain chance repeats lines far too soon, so each beat keeps a "bag": all of its variants in a shuffled
 * order, dealt one at a time. A variant cannot come back until every other variant of that beat has
 * been used, and a refilled bag never opens with the variant that was just used. The bags belong to the
 * room, so they carry across replays; `recent` lets a host screen hand over what it played in earlier
 * rooms, so a brand-new game also opens with material this TV has not used lately.
 * Design: design/replay.md.
 */
import { nextInt, shuffle, type RngHolder } from '../engine/rng.ts';

export interface Director extends RngHolder {
  /** Variants still to come per beat, next one first. */
  bags: Record<string, number[]>;
  /** How many variants each bag was filled for; a bag is rebuilt if its beat gains or loses variants. */
  sizes: Record<string, number>;
  /** The variant each beat used most recently. */
  last: Record<string, number>;
  /** What earlier rooms on the same TV played, oldest first, per beat. Used once, to order the first bag. */
  recent: Record<string, number[]>;
}

/** Longest history per beat a host screen may hand over. */
export const RECENT_LIMIT = 40;

/**
 * Cleans a "recently played" history sent by a browser: `{ beat: [variant, ...] }`, oldest first.
 * Anything that is not a short list of small whole numbers is dropped.
 */
export function sanitizeRecent(raw: unknown): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, list] of Object.entries(raw as Record<string, unknown>).slice(0, 200)) {
    if (key.length > 80 || !Array.isArray(list)) continue;
    const clean = list.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < 1000).slice(-RECENT_LIMIT);
    if (clean.length) out[key] = clean;
  }
  return out;
}

/** Starts a director. `seed` makes its choices repeatable in tests; rooms pass a random one. */
export function createDirector(seed: number, recent: Record<string, number[]> = {}): Director {
  return { rng: seed | 0, bags: {}, sizes: {}, last: {}, recent };
}

/**
 * Deals the next variant (0 to count-1) for `beat`.
 * The first bag for a beat puts variants this TV has not played recently first, then the recently played
 * ones from longest ago to most recent.
 */
export function draw(d: Director, beat: string, count: number): number {
  if (count <= 1) return 0;
  let bag = d.bags[beat];
  if (!bag || bag.length === 0 || d.sizes[beat] !== count) {
    const all = Array.from({ length: count }, (_, i) => i);
    const heard = d.recent[beat];
    if (heard?.length) {
      delete d.recent[beat];
      // Most recent position of each variant in the history; unheard variants come first.
      const at = new Map<number, number>();
      heard.forEach((v, i) => v < count && at.set(v, i));
      const fresh = shuffle(d, all.filter((v) => !at.has(v)));
      const stale = all.filter((v) => at.has(v)).sort((a, b) => at.get(a)! - at.get(b)!);
      bag = [...fresh, ...stale];
    } else {
      bag = shuffle(d, all);
      if (bag[0] === d.last[beat]) {
        const j = 1 + nextInt(d, count - 1);
        [bag[0], bag[j]] = [bag[j], bag[0]];
      }
    }
    d.sizes[beat] = count;
  }
  const v = bag.shift()!;
  d.bags[beat] = bag;
  d.last[beat] = v;
  return v;
}
