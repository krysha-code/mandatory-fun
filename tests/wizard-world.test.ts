/** Wizard World's own rule: the Potioneer's Un-toading Tonic (rules.protectorRevive). Design: design/packs.md. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import balance from '../data/balance.json' with { type: 'json' };
import { advance, autofillNight, createGame, nightTasks, submit, type BalanceData } from '../src/engine/game.ts';
import { playerView, publicView } from '../src/engine/views.ts';
import type { GameState, Role } from '../src/engine/types.ts';

const B = balance as unknown as BalanceData;
const pack = JSON.parse(readFileSync(new URL('../data/packs/wizard-world/pack.json', import.meta.url), 'utf8'));
const ROLES: Role[] = ['spy', 'spy', 'auditor', 'hr', 'employee', 'employee', 'employee', 'employee'];
const [SPY, SPY2, SEER, POTIONEER, VICTIM, OTHER] = ROLES.map((_, i) => `p${i}`);

/** A game with known seats: p0 and p1 Coven, p2 Seer, p3 Potioneer, the rest Hedge Wizards. */
function rig(rules: object | undefined = pack.rules): GameState {
  const s = createGame(ROLES.map((_, i) => ({ id: `p${i}`, name: `P${i}` })), { seed: 3, balance: B, rules, text: pack.engineText });
  s.players.forEach((p, i) => (p.role = ROLES[i]));
  return s;
}

/** Plays the night with the Coven toading `target` (or jinxing on night one), then walks to the next night with no banishment. */
function nightThenDay(s: GameState, target: string | null): void {
  for (const id of [SPY, SPY2]) submit(s, id, target ? { type: 'spy', action: 'offboard', target } : { type: 'spy', action: 'outage', target: null });
  // The Potioneer looks after somebody else, so the hex always lands.
  for (const t of [SEER, OTHER]) if (t !== target && submit(s, POTIONEER, { type: 'protect', target: t }).ok) break;
  autofillNight(s);
  advance(s); // morning
  if (s.phase === 'ended') return;
  advance(s); // discussion
  advance(s); // vote
  advance(s); // results (nobody voted)
  advance(s); // next night
}

test('the pack switches the tonic on and doubles the Jinx; other packs do not have it', () => {
  assert.equal(pack.rules.protectorRevive, true);
  assert.equal(rig().settings.rules.frameExtraVotes, 2);
  const base = rig({});
  nightThenDay(base, null);
  nightThenDay(base, VICTIM);
  assert.deepEqual(playerView(base, POTIONEER)!.reviveTargets, []);
  assert.equal(submit(base, POTIONEER, { type: 'revive', target: VICTIM }).ok, false);
});

test('the Un-toading Tonic brings a toad back once, and is the last potion the Potioneer brews', () => {
  const s = rig();
  nightThenDay(s, null);
  assert.deepEqual(playerView(s, POTIONEER)!.reviveTargets, [], 'nobody to bring back yet');
  nightThenDay(s, VICTIM);
  assert.equal(s.players.find((p) => p.id === VICTIM)!.alive, false);
  assert.deepEqual(playerView(s, POTIONEER)!.reviveTargets, [VICTIM]);
  assert.deepEqual(playerView(s, SEER)!.reviveTargets, [], 'only the Potioneer is offered it');
  assert.equal(submit(s, SEER, { type: 'revive', target: VICTIM }).ok, false);
  assert.equal(submit(s, POTIONEER, { type: 'revive', target: OTHER }).ok, false, 'a living wizard is not a toad');

  assert.equal(submit(s, POTIONEER, { type: 'revive', target: VICTIM }).ok, true);
  assert.deepEqual(nightTasks(s, POTIONEER), [], 'the tonic is the Potioneer\'s whole night');
  for (const id of [SPY, SPY2]) submit(s, id, { type: 'spy', action: 'outage', target: null });
  autofillNight(s);
  advance(s);
  const back = s.players.find((p) => p.id === VICTIM)!;
  assert.equal(back.alive, true);
  assert.equal(back.out, null);
  assert.equal(s.morning!.revived, VICTIM);
  const pub = publicView(s);
  assert.equal(pub.morning!.revived, VICTIM);
  assert.equal(pub.players.find((p) => p.id === VICTIM)!.alive, true);
  assert.match(s.notes[POTIONEER].at(-1)!.text, /Un-toading Tonic/);

  // Afterwards: no second tonic, no more antidotes; the phone gets the decoy question instead.
  advance(s); advance(s); advance(s); advance(s);
  assert.equal(s.phase, 'night');
  assert.deepEqual(nightTasks(s, POTIONEER), ['survey']);
  assert.equal(submit(s, POTIONEER, { type: 'protect', target: OTHER }).ok, false);
  assert.deepEqual(playerView(s, POTIONEER)!.reviveTargets, []);
});

test('a Potioneer toaded the same night never finishes the tonic, and a banished wizard cannot be brought back', () => {
  const s = rig();
  nightThenDay(s, null);
  nightThenDay(s, VICTIM);
  assert.equal(submit(s, POTIONEER, { type: 'revive', target: VICTIM }).ok, true);
  for (const id of [SPY, SPY2]) submit(s, id, { type: 'spy', action: 'offboard', target: POTIONEER });
  autofillNight(s);
  advance(s);
  assert.equal(s.players.find((p) => p.id === VICTIM)!.alive, false);
  assert.equal(s.morning!.revived, null);

  const t = rig();
  nightThenDay(t, null);
  for (const id of [SPY, SPY2]) submit(t, id, { type: 'spy', action: 'outage', target: null });
  autofillNight(t);
  advance(t); advance(t); advance(t);
  for (const p of t.players.filter((x) => x.id !== OTHER)) submit(t, p.id, { type: 'vote', target: OTHER });
  advance(t); advance(t);
  assert.equal(t.players.find((p) => p.id === OTHER)!.out?.how, 'voted');
  assert.equal(submit(t, POTIONEER, { type: 'revive', target: OTHER }).ok, false);
});
