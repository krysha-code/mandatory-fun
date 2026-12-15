/** Deep Space pack abilities: Decontamination (protectClearsFrame) and the Perfect Copy (silencerFirstAuditClear). Design: design/packs.md. */
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import balance from '../data/balance.json' with { type: 'json' };
import { advance, createGame, submit, type BalanceData } from '../src/engine/game.ts';
import type { GameState, Intent, Role, RulesConfig } from '../src/engine/types.ts';
import { loadPacks } from '../src/server/packs.ts';

const B = balance as unknown as BalanceData;
const ROLES: Role[] = ['spy', 'blackmailer', 'auditor', 'hr', 'employee', 'employee', 'employee'];
const [SPY, PRIME, AUD, HR, E1] = ['p0', 'p1', 'p2', 'p3', 'p4'];

/** A seven-player game with roles forced in roster order and the given pack rules switched on. */
function rig(rules: Partial<RulesConfig>): GameState {
  const roster = ROLES.map((_, i) => ({ id: `p${i}`, name: `P${i}` }));
  const s = createGame(roster, { seed: 3, balance: B, rules });
  s.players.forEach((p, i) => (p.role = ROLES[i]));
  return s;
}

function act(s: GameState, id: string, intent: Intent): void {
  const r = submit(s, id, intent);
  assert.ok(r.ok, r.ok ? '' : `${id}: ${r.error}`);
}

/** Plays one night: the Echoes frame `framed`, the Medic protects `kept`, the Xenobiologist scans `scanned`. */
function night(s: GameState, framed: string, kept: string, scanned: string): void {
  for (const id of [SPY, PRIME]) act(s, id, { type: 'spy', action: 'frame', target: framed });
  act(s, PRIME, { type: 'silence', target: E1 });
  act(s, HR, { type: 'protect', target: kept });
  act(s, AUD, { type: 'audit', target: scanned });
  for (const p of s.players.filter((x) => x.role === 'employee')) act(s, p.id, { type: 'survey', answer: 'fine' });
  advance(s);
}

const lastNote = (s: GameState, id: string) => s.notes[id].at(-1)!.text;

test('Deep Space switches on both abilities, and only Deep Space does', () => {
  const set = loadPacks(fileURLToPath(new URL('../', import.meta.url)));
  assert.deepEqual(set.packs.get('deep-space')!.rules, { protectClearsFrame: true, silencerFirstAuditClear: true });
  for (const id of ['mafia-classic', 'corporate-hell']) {
    const rules = set.packs.get(id)!.rules ?? {};
    assert.ok(!rules.protectClearsFrame && !rules.silencerFirstAuditClear, id);
  }
});

test('Decontamination: protecting a framed player removes the frame and tells the protector', () => {
  const s = rig({ protectClearsFrame: true });
  night(s, E1, E1, E1);
  assert.match(lastNote(s, AUD), /NOT A SPY/, 'the frame no longer fools the investigator');
  assert.match(lastNote(s, HR), /tried to frame P4/);
  assert.deepEqual(s.dayEffects.framed, [], 'no hidden vote tomorrow');
});

test('Decontamination: a frame on someone the protector did not visit still lands', () => {
  const s = rig({ protectClearsFrame: true });
  night(s, E1, AUD, E1);
  assert.match(lastNote(s, AUD), /: SPY/);
  assert.deepEqual(s.dayEffects.framed, [E1]);
  assert.ok(!s.notes[HR].some((n) => /frame/.test(n.text)));
});

test('without the switch, a protected player can still be framed (base rules unchanged)', () => {
  const s = rig({});
  night(s, E1, E1, E1);
  assert.match(lastNote(s, AUD), /: SPY/);
  assert.deepEqual(s.dayEffects.framed, [E1]);
});

test('Perfect Copy: the first scan of the silencer reads clear, the second reads true', () => {
  const s = rig({ silencerFirstAuditClear: true });
  night(s, E1, HR, PRIME);
  assert.match(lastNote(s, AUD), /Audit of P1: NOT A SPY/);
  assert.match(lastNote(s, PRIME), /read as clean/, 'the silencer learns the disguise is spent');
  for (let i = 0; i < 4; i++) advance(s); // morning, discussion, vote (nobody votes), results -> night 2
  assert.equal(s.phase, 'night');
  night(s, E1, AUD, PRIME);
  assert.match(lastNote(s, AUD), /Audit of P1: SPY/);
});

test('Perfect Copy covers only the silencer: an ordinary spy reads true the first time', () => {
  const s = rig({ silencerFirstAuditClear: true });
  night(s, E1, HR, SPY);
  assert.match(lastNote(s, AUD), /Audit of P0: SPY/);
});

test('without the switch, the silencer reads true on the first scan (base rules unchanged)', () => {
  const s = rig({});
  night(s, E1, HR, PRIME);
  assert.match(lastNote(s, AUD), /Audit of P1: SPY/);
});

test('Perfect Copy needs a second hidden-side player: a lone silencer reads true the first time', () => {
  const s = rig({ silencerFirstAuditClear: true });
  s.players[0].role = 'employee';
  for (const id of [PRIME]) act(s, id, { type: 'spy', action: 'frame', target: E1 });
  act(s, PRIME, { type: 'silence', target: E1 });
  act(s, HR, { type: 'protect', target: HR });
  act(s, AUD, { type: 'audit', target: PRIME });
  for (const p of s.players.filter((x) => x.role === 'employee')) act(s, p.id, { type: 'survey', answer: 'fine' });
  advance(s);
  assert.match(lastNote(s, AUD), /Audit of P1: SPY/);
});
