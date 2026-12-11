/**
 * Theme packs. A pack changes the words, art, voice and music; the rules are the same in every pack.
 * Packs live in data/packs/<id>/ and are listed in data/packs/index.json. Schema: design/packs.md.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EngineText } from '../engine/text.ts';

/** The parts of a pack the server needs. The browser reads the rest of pack.json itself. */
export interface Pack {
  id: string;
  name: string;
  botNames: string[];
  engineText?: Partial<EngineText>;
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
  for (const id of index.packs) packs.set(id, JSON.parse(readFileSync(join(dir, id, 'pack.json'), 'utf8')) as Pack);
  if (!packs.has(index.default)) throw new Error(`Default pack "${index.default}" is not listed in data/packs/index.json`);
  return { defaultId: index.default, packs };
}
