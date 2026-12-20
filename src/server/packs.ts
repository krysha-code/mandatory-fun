/**
 * Theme packs. A pack changes the words, art, voice and music; the rules are the same in every pack.
 * Packs live in data/packs/<id>/ and are listed in data/packs/index.json. Schema: design/packs.md.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EngineText } from '../engine/text.ts';
import type { PackPlayers } from '../engine/game.ts';
import type { RulesConfig } from '../engine/types.ts';

/** The parts of a pack the server needs. The browser reads the rest of pack.json itself. */
export interface Pack {
  id: string;
  name: string;
  botNames: string[];
  /** The pack's names for the sides: `employees`, `spies`, `neutral`. */
  factions?: Record<string, string>;
  engineText?: Partial<EngineText>;
  /** The pack's own rule switches, laid over data/balance.json `rules` when a room deals a game. */
  rules?: Partial<RulesConfig>;
  /** The pack's own table sizes: a higher player limit and the role deals for the extra sizes. */
  players?: PackPlayers;
  /** Scene art per slot; a slot with a list has several interchangeable versions. */
  art?: Record<string, string | string[]>;
  /**
   * How many versions each story beat has: narrator lines by narration.json key, and scenes as
   * `art:<slot>` for art slots with more than one version. The director deals from these.
   */
  variants: Record<string, number>;
  /** How many chapters each intro story has (narration.json `stories`); empty for a pack without stories. */
  storyChapters: number[];
  /** The answers on offer for each survey question (narration.json `surveyAnswers`); test bots pick from them. */
  surveyAnswers: string[][];
}

/** Art slots the director may rotate when pack.json lists several versions for them. */
export const SCENE_SLOTS = ['night', 'morning', 'day', 'votedOut'] as const;

/** Counts the versions of every narrator beat and rotating scene in a pack. */
export function countVariants(narration: Record<string, unknown>, art: Record<string, string | string[]> = {}): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, list] of Object.entries(narration)) if (!k.startsWith('_') && k !== 'stories' && Array.isArray(list)) out[k] = list.length;
  for (const slot of SCENE_SLOTS) {
    const v = art[slot];
    if (Array.isArray(v)) out[`art:${slot}`] = v.length;
  }
  return out;
}

/** The number of chapters in each of a pack's intro stories, in file order. */
export function countChapters(narration: Record<string, unknown>): number[] {
  const stories = Array.isArray(narration.stories) ? (narration.stories as { chapters?: unknown[] }[]) : [];
  return stories.map((s) => (Array.isArray(s?.chapters) ? s.chapters.length : 0));
}

export interface PackSet {
  defaultId: string;
  packs: Map<string, Pack>;
}

/** Reads every pack listed in data/packs/index.json under `root` (the repo folder). */
export function loadPacks(root: string): PackSet {
  const dir = join(root, 'data/packs');
  const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')) as { default: string; packs: string[] };
  const packs = new Map<string, Pack>();
  for (const id of index.packs) {
    const pack = JSON.parse(readFileSync(join(dir, id, 'pack.json'), 'utf8')) as Pack;
    const narration = JSON.parse(readFileSync(join(dir, id, 'narration.json'), 'utf8')) as Record<string, unknown>;
    pack.variants = countVariants(narration, pack.art);
    pack.storyChapters = countChapters(narration);
    pack.surveyAnswers = Array.isArray(narration.surveyAnswers) ? (narration.surveyAnswers as string[][]) : [];
    packs.set(id, pack);
  }
  if (!packs.has(index.default)) throw new Error(`Default pack "${index.default}" is not listed in data/packs/index.json`);
  return { defaultId: index.default, packs };
}
