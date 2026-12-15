import { test } from 'node:test';
import assert from 'node:assert/strict';
import balance from '../data/balance.json' with { type: 'json' };
import { advance, createGame, submit, type BalanceData } from '../src/engine/game.ts';
import { auditAccused } from '../src/sim/bots.ts';
import type { GameState, Role } from '../src/engine/types.ts';

const B = balance as unknown as BalanceData;
const ROLES: Role[] = ['spy', 'blackmailer', 'auditor', 'hr', 'employee', 'employee'];
const AUDITOR = 'p2';

/** A six-player game with roles forced in roster order, where the Auditor audits `target` on night one. */
function auditedGame(target: string): GameState {
  const roster = ROLES.map((_, i) => ({ id: `p${i}`, name: `P${i}` }));
  const s = createGame(roster, { seed: 1, balance: B });
  s.players.forEach((p, i) => (p.role = ROLES[i]));
  assert.ok(submit(s, AUDITOR, { type: 'audit', target }).ok);
  advance(s); // night -> morning, which writes the audit note
  return s;
}

function auditNote(s: GameState) {
  const note = s.notes[AUDITOR].find((n) => n.kind === 'audit');
  assert.ok(note, 'the Auditor should have an audit note');
  return note;
}

test('sim bots: a clear audit ("NOT A SPY") accuses nobody', () => {
  const s = auditedGame('p4');
  const note = auditNote(s);
  assert.ok(note.text.includes(s.text.verdictClear));
  assert.equal(auditAccused(s, note, s.players), undefined);
});

test('sim bots: a Spy audit accuses the audited player', () => {
  const s = auditedGame('p0');
  assert.equal(auditAccused(s, auditNote(s), s.players)?.id, 'p0');
});

test('sim bots: a perjury audit accuses the audited player', () => {
  const s = auditedGame('p4');
  const note = auditNote(s);
  const perjury = { ...note, text: note.text.replace(s.text.verdictClear, s.text.verdictPerjury) };
  assert.equal(auditAccused(s, perjury, s.players)?.id, 'p4');
});
