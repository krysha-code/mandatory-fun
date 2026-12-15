import { test } from 'node:test';
import assert from 'node:assert/strict';
import balance from '../data/balance.json' with { type: 'json' };
import { advance, createGame, leakChance, nightComplete, submit, type BalanceData } from '../src/engine/game.ts';
import { playerView, publicView } from '../src/engine/views.ts';
import type { GameState, Intent, Role } from '../src/engine/types.ts';

const B = balance as unknown as BalanceData;

/** Builds a game and then forces roles in roster order, for exact scenarios. */
function rig(roles: Role[], seed = 1): GameState {
  const roster = roles.map((_, i) => ({ id: `p${i}`, name: `P${i}` }));
  const s = createGame(roster, { seed, balance: B });
  s.players.forEach((p, i) => (p.role = roles[i]));
  return s;
}

function act(s: GameState, id: string, intent: Intent): void {
  const r = submit(s, id, intent);
  assert.ok(r.ok, r.ok ? '' : `${id}: ${r.error}`);
}

/** Night where everyone without a listed action answers the survey. */
function night(s: GameState, actions: [string, Intent][]): void {
  assert.equal(s.phase, 'night');
  for (const [id, intent] of actions) act(s, id, intent);
  for (const p of s.players.filter((x) => x.alive)) {
    if (['employee', 'seeker'].includes(p.role)) act(s, p.id, { type: 'survey', answer: 'fine' });
  }
}

function toVote(s: GameState): void {
  advance(s); // night -> morning
  advance(s); // morning -> discussion
  advance(s); // discussion -> vote
  assert.equal(s.phase, 'vote');
}

const SIX: Role[] = ['spy', 'spy', 'auditor', 'hr', 'employee', 'employee'];

test('every preset deals exactly its player count', () => {
  for (let n = B.minPlayers; n <= B.maxPlayers; n++) {
    const roster = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
    const s = createGame(roster, { seed: n, balance: B });
    assert.equal(s.players.length, n);
    assert.ok(s.players.some((p) => p.role === 'spy' || p.role === 'blackmailer'));
  }
});

test('the same seed deals the same roles', () => {
  const roster = Array.from({ length: 9 }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
  const a = createGame(roster, { seed: 42, balance: B }).players.map((p) => p.role);
  const b = createGame(roster, { seed: 42, balance: B }).players.map((p) => p.role);
  assert.deepEqual(a, b);
});

test('no Offboarding on orientation night', () => {
  const s = rig(SIX);
  const r = submit(s, 'p0', { type: 'spy', action: 'offboard', target: 'p4' });
  assert.equal(r.ok, false);
});

test('frame makes the Auditor read Spy and adds a hidden vote', () => {
  const s = rig(SIX);
  night(s, [
    ['p0', { type: 'spy', action: 'frame', target: 'p4' }],
    ['p1', { type: 'spy', action: 'frame', target: 'p4' }],
    ['p2', { type: 'audit', target: 'p4' }],
    ['p3', { type: 'protect', target: 'p5' }],
  ]);
  assert.ok(nightComplete(s));
  toVote(s);
  assert.match(s.notes.p2.at(-1)!.text, /P4: SPY/);
  act(s, 'p0', { type: 'vote', target: 'p4' });
  act(s, 'p1', { type: 'vote', target: 'p5' });
  act(s, 'p2', { type: 'vote', target: 'p5' });
  advance(s);
  // p4 has 1 real vote + 1 frame vote = 2, tied with p5 -> tiebreak
  assert.equal(s.phase, 'tiebreak');
  assert.deepEqual(s.tiebreakIds.sort(), ['p4', 'p5']);
});

test('HR protection stops an Offboarding', () => {
  const s = rig(SIX);
  night(s, [
    ['p0', { type: 'spy', action: 'outage', target: null }],
    ['p1', { type: 'spy', action: 'outage', target: null }],
    ['p2', { type: 'audit', target: 'p0' }],
    ['p3', { type: 'protect', target: 'p4' }],
  ]);
  toVote(s);
  for (const id of ['p0', 'p1', 'p2', 'p3', 'p4', 'p5']) act(s, id, { type: 'vote', target: null });
  advance(s); // results, nobody out
  assert.equal(s.lastVote?.noElimination, 'too_few_votes');
  advance(s); // night 2
  night(s, [
    ['p0', { type: 'spy', action: 'offboard', target: 'p5' }],
    ['p1', { type: 'spy', action: 'offboard', target: 'p5' }],
    ['p2', { type: 'audit', target: 'p1' }],
    ['p3', { type: 'protect', target: 'p5' }],
  ]);
  advance(s);
  assert.equal(s.morning?.protectedSave, true);
  assert.ok(s.players.every((p) => p.alive));
});

test('HR cannot protect the same player twice in a row', () => {
  const s = rig(SIX);
  night(s, [
    ['p0', { type: 'spy', action: 'outage', target: null }],
    ['p1', { type: 'spy', action: 'outage', target: null }],
    ['p2', { type: 'audit', target: 'p0' }],
    ['p3', { type: 'protect', target: 'p4' }],
  ]);
  toVote(s);
  advance(s);
  advance(s);
  assert.equal(submit(s, 'p3', { type: 'protect', target: 'p4' }).ok, false);
});

test('a false Sworn Statement reads as Perjury', () => {
  const s = rig(SIX);
  night(s, [
    ['p0', { type: 'spy', action: 'outage', target: null }],
    ['p1', { type: 'spy', action: 'outage', target: null }],
    ['p2', { type: 'audit', target: 'p0' }],
    ['p3', { type: 'protect', target: 'p4' }],
  ]);
  toVote(s);
  act(s, 'p5', { type: 'swear', role: 'hr' });
  advance(s);
  advance(s);
  night(s, [
    ['p0', { type: 'spy', action: 'outage', target: null }],
    ['p1', { type: 'spy', action: 'outage', target: null }],
    ['p2', { type: 'audit', target: 'p5' }],
    ['p3', { type: 'protect', target: 'p2' }],
  ]);
  advance(s);
  assert.match(s.notes.p2.at(-1)!.text, /PERJURY/);
});

test('a second tie means no elimination', () => {
  const s = rig(SIX);
  night(s, [
    ['p0', { type: 'spy', action: 'outage', target: null }],
    ['p1', { type: 'spy', action: 'outage', target: null }],
    ['p2', { type: 'audit', target: 'p0' }],
    ['p3', { type: 'protect', target: 'p4' }],
  ]);
  toVote(s);
  act(s, 'p0', { type: 'vote', target: 'p4' });
  act(s, 'p1', { type: 'vote', target: 'p4' });
  act(s, 'p2', { type: 'vote', target: 'p0' });
  act(s, 'p3', { type: 'vote', target: 'p0' });
  advance(s);
  assert.equal(s.phase, 'tiebreak');
  act(s, 'p0', { type: 'vote', target: 'p4' });
  act(s, 'p1', { type: 'vote', target: 'p4' });
  act(s, 'p2', { type: 'vote', target: 'p0' });
  act(s, 'p3', { type: 'vote', target: 'p0' });
  advance(s);
  assert.equal(s.lastVote?.noElimination, 'second_tie');
  assert.ok(s.players.every((p) => p.alive));
});

test('voting out the Severance Seeker gives them a solo win and the game goes on', () => {
  const roles: Role[] = ['spy', 'spy', 'blackmailer', 'auditor', 'hr', 'it', 'seeker', 'employee', 'employee', 'employee'];
  const s = rig(roles);
  night(s, [
    ['p0', { type: 'spy', action: 'outage', target: null }],
    ['p1', { type: 'spy', action: 'outage', target: null }],
    ['p2', { type: 'spy', action: 'outage', target: null }],
    ['p2', { type: 'silence', target: 'p3' }],
    ['p3', { type: 'audit', target: 'p0' }],
    ['p4', { type: 'protect', target: 'p3' }],
    ['p5', { type: 'logs', target: 'p2' }],
  ]);
  toVote(s);
  assert.equal(s.dayEffects.silenced, 'p3');
  assert.match(s.notes.p5.at(-1)!.text, /targeted/);
  for (const id of ['p0', 'p1', 'p2', 'p3', 'p4']) act(s, id, { type: 'vote', target: 'p6' });
  advance(s);
  assert.equal(s.lastVote?.seekerWin, true);
  assert.deepEqual(s.seekerWinners, ['p6']);
  advance(s);
  assert.equal(s.phase, 'night');
});

test('Spies win at parity; Employees win when the last Spy is out', () => {
  const s = rig(SIX);
  night(s, [
    ['p0', { type: 'spy', action: 'outage', target: null }],
    ['p1', { type: 'spy', action: 'outage', target: null }],
    ['p2', { type: 'audit', target: 'p0' }],
    ['p3', { type: 'protect', target: 'p4' }],
  ]);
  toVote(s);
  for (const id of ['p0', 'p1', 'p2', 'p3']) act(s, id, { type: 'vote', target: 'p5' });
  advance(s); // p5 out: 2 spies vs 3 others
  advance(s); // night 2
  night(s, [
    ['p0', { type: 'spy', action: 'offboard', target: 'p4' }],
    ['p1', { type: 'spy', action: 'offboard', target: 'p4' }],
    ['p2', { type: 'audit', target: 'p1' }],
    ['p3', { type: 'protect', target: 'p2' }],
  ]);
  advance(s); // p4 offboarded: 2 vs 2 -> spies win
  assert.equal(s.winner, 'spies');
  assert.equal(s.phase, 'ended');
  assert.equal(publicView(s).players.find((p) => p.id === 'p0')?.role, 'spy');
});

test('ghosts spend one Severance Vote', () => {
  const s = rig(SIX);
  night(s, [
    ['p0', { type: 'spy', action: 'outage', target: null }],
    ['p1', { type: 'spy', action: 'outage', target: null }],
    ['p2', { type: 'audit', target: 'p0' }],
    ['p3', { type: 'protect', target: 'p4' }],
  ]);
  toVote(s);
  for (const id of ['p0', 'p1', 'p2', 'p3']) act(s, id, { type: 'vote', target: 'p5' });
  advance(s);
  advance(s);
  night(s, [
    ['p0', { type: 'spy', action: 'frame', target: 'p4' }],
    ['p1', { type: 'spy', action: 'frame', target: 'p4' }],
    ['p2', { type: 'audit', target: 'p1' }],
    ['p3', { type: 'protect', target: 'p2' }],
  ]);
  toVote(s);
  act(s, 'p5', { type: 'vote', target: 'p0' });
  assert.equal(playerView(s, 'p5')?.canVote, true);
  advance(s);
  advance(s);
  advance(s);
  advance(s);
  advance(s);
  // later vote: ghost has no vote left
  if (s.phase === 'vote') assert.equal(submit(s, 'p5', { type: 'vote', target: 'p0' }).ok, false);
});

test('the TV view never leaks living roles or who acted at night', () => {
  const s = rig(SIX);
  const v = publicView(s);
  assert.ok(v.players.every((p) => p.role === null && p.revealedFaction === null));
  assert.deepEqual(Object.keys(v.progress).sort(), ['done', 'total']);
});

test('awards count the first vote of a standoff, not just the revote', async () => {
  const roster = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
  const s = createGame(roster, { seed: 11, balance: balance as unknown as BalanceData });
  while (s.phase !== 'vote') advance(s);
  const town = s.players.filter((p) => p.alive && p.role !== 'spy' && p.role !== 'blackmailer' && p.role !== 'seeker');
  const [a, b, ...rest] = town;
  // Two each: a tie between a and b.
  submit(s, a.id, { type: 'vote', target: b.id });
  submit(s, rest[0].id, { type: 'vote', target: b.id });
  submit(s, b.id, { type: 'vote', target: a.id });
  submit(s, rest[1].id, { type: 'vote', target: a.id });
  advance(s);
  assert.equal(s.phase, 'tiebreak');
  // Revote: everyone but b picks b.
  for (const p of s.players.filter((x) => x.alive && x.id !== b.id)) submit(s, p.id, { type: 'vote', target: b.id });
  advance(s);
  assert.equal(s.lastVote!.eliminated, b.id);
  assert.deepEqual(s.lastVote!.firstRound!.totals, { [b.id]: 2, [a.id]: 2 });
  // The engine leaks at most one ballot for the whole voting turn.
  assert.ok(publicView(s).lastVote!.leaks.length <= 1);
  // Finish the game by voting out every hidden-side player, then check a's two first-round votes still count.
  for (let guard = 0; s.phase !== 'ended' && guard < 80; guard++) {
    if (s.phase === 'vote') {
      const target = s.players.find((p) => p.alive && (p.role === 'spy' || p.role === 'blackmailer'))!;
      for (const p of s.players.filter((x) => x.alive && x.id !== target.id)) submit(s, p.id, { type: 'vote', target: target.id });
    }
    advance(s);
  }
  const quiet = publicView(s).awards!.find((w) => w.title === 'Quietest Threat');
  assert.notEqual(quiet?.name, a.name);
});

/** Balance with the given leak rules, everything else from data/balance.json. */
function withLeakRules(rules: Partial<BalanceData['rules']>): BalanceData {
  return { ...B, rules: { ...B.rules, surveyLeakChance: undefined, surveyLeakFirstChance: undefined, ...rules } };
}

/** Plays day votes on a big table where everyone abstains, so nobody leaves, and returns whether each vote leaked. */
function leakPattern(balance: BalanceData, seed: number, votes: number): boolean[] {
  const roles: Role[] = ['spy', 'auditor', 'hr', 'employee', 'employee', 'employee', 'employee', 'employee'];
  const roster = roles.map((_, i) => ({ id: `p${i}`, name: `P${i}` }));
  const s = createGame(roster, { seed, balance });
  s.players.forEach((p, i) => (p.role = roles[i]));
  const out: boolean[] = [];
  while (out.length < votes) {
    if (s.phase === 'vote') {
      for (const p of s.players.filter((x) => x.alive)) submit(s, p.id, { type: 'vote', target: null });
      advance(s);
      out.push(s.lastVote!.leaks.length > 0);
    } else advance(s);
  }
  return out;
}

const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);
const VOTES = 6;

test('with no leak chance configured, every vote leaks one ballot', () => {
  for (const seed of SEEDS.slice(0, 20)) assert.deepEqual(leakPattern(withLeakRules({}), seed, VOTES), Array(VOTES).fill(true));
});

test('the leak chance follows the run of quiet votes, and the first vote has its own chance', () => {
  const chances = [0, 1];
  const s = createGame(Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, name: `P${i}` })), { seed: 1, balance: withLeakRules({ surveyLeakChance: chances, surveyLeakFirstChance: 1 }) });
  assert.equal(leakChance(s), 1);
  // Chance 1 on the first vote, 0 right after a leak, 1 after a quiet vote: strict alternation.
  for (const seed of SEEDS.slice(0, 20)) {
    assert.deepEqual(leakPattern(withLeakRules({ surveyLeakChance: chances, surveyLeakFirstChance: 1 }), seed, VOTES), [true, false, true, false, true, false]);
  }
});

test('shipped leak rules: about half of votes leak, never three quiet votes in a row, no vote is known to be safe', () => {
  const chances = B.rules.surveyLeakChance!;
  assert.ok(chances.every((c) => c > 0), 'a zero chance would tell the table a vote is safe');
  assert.equal(chances[chances.length - 1], 1, 'the last entry must force a leak so quiet runs end');
  let leaked = 0;
  const firstVotes = new Set<boolean>();
  for (const seed of SEEDS) {
    const pattern = leakPattern(B, seed, VOTES);
    firstVotes.add(pattern[0]);
    leaked += pattern.filter(Boolean).length;
    assert.ok(!pattern.join().includes(Array(chances.length).fill(false).join()), `seed ${seed}: too many quiet votes in a row`);
  }
  const rate = leaked / (SEEDS.length * VOTES);
  assert.ok(rate > 0.4 && rate < 0.6, `leak rate ${rate}`);
  assert.equal(firstVotes.size, 2, 'the first vote sometimes leaks and sometimes does not');
});

test('a pack may lay its own rule switches over the shared rules for one game', () => {
  const roster = SIX.map((_, i) => ({ id: `p${i}`, name: `P${i}` }));
  const themed = createGame(roster, { seed: 1, balance: B, rules: { frameExtraVotes: 2 } });
  assert.equal(themed.settings.rules.frameExtraVotes, 2);
  assert.equal(themed.settings.rules.minVotesToEliminate, B.rules.minVotesToEliminate, 'keys the pack does not name keep the shared value');
  assert.equal(B.rules.frameExtraVotes, 1, 'the shared rules are not changed');
  assert.equal(createGame(roster, { seed: 1, balance: B }).settings.rules.frameExtraVotes, 1);
});

/** A rigged game with one pack's rule switches on. */
function rigWith(roles: Role[], rules: Partial<GameState['settings']['rules']>, seed = 1): GameState {
  const s = rig(roles, seed);
  s.settings.rules = { ...s.settings.rules, ...rules };
  return s;
}

test('Debt of Honor: with saveRevealsProtector the saved player learns who guarded them, and only then', () => {
  for (const on of [true, false]) {
    const s = rigWith(SIX, { saveRevealsProtector: on });
    night(s, [['p0', { type: 'spy', action: 'frame', target: 'p4' }], ['p1', { type: 'spy', action: 'frame', target: 'p4' }], ['p2', { type: 'audit', target: 'p0' }], ['p3', { type: 'protect', target: 'p5' }]]);
    toVote(s);
    advance(s); // vote -> results (nobody voted)
    advance(s); // results -> night 2
    night(s, [['p0', { type: 'spy', action: 'offboard', target: 'p4' }], ['p1', { type: 'spy', action: 'offboard', target: 'p4' }], ['p2', { type: 'audit', target: 'p1' }], ['p3', { type: 'protect', target: 'p4' }]]);
    advance(s);
    assert.equal(s.morning!.protectedSave, true);
    const told = s.notes.p4.filter((n) => n.kind === 'protect');
    assert.equal(told.length, on ? 1 : 0);
    if (on) assert.match(told[0].text, /P3/);
    assert.equal(s.notes.p5.filter((n) => n.kind === 'protect').length, 0, 'a guarded player nobody came for learns nothing');
  }
});

test('Blackout: with outageHidesLeak no ballot leaks on a day the hidden side cut short', () => {
  for (const on of [true, false]) {
    const s = rigWith(SIX, { outageHidesLeak: on, surveyLeakChance: [1], surveyLeakFirstChance: 1 });
    night(s, [['p0', { type: 'spy', action: 'outage', target: null }], ['p1', { type: 'spy', action: 'outage', target: null }], ['p2', { type: 'audit', target: 'p0' }], ['p3', { type: 'protect', target: 'p5' }]]);
    toVote(s);
    assert.equal(s.dayEffects.outage, true);
    for (const id of ['p0', 'p1', 'p2']) act(s, id, { type: 'vote', target: 'p4' });
    advance(s);
    assert.equal(s.lastVote!.leaks.length, on ? 0 : 1);
    advance(s); // night 2: no outage, so the next vote may leak again
    night(s, [['p0', { type: 'spy', action: 'frame', target: 'p5' }], ['p1', { type: 'spy', action: 'frame', target: 'p5' }], ['p2', { type: 'audit', target: 'p1' }], ['p3', { type: 'protect', target: 'p2' }]]);
    toVote(s);
    for (const id of ['p0', 'p1', 'p2']) act(s, id, { type: 'vote', target: 'p5' });
    advance(s);
    assert.equal(s.lastVote!.leaks.length, 1, 'an ordinary day still leaks');
  }
});
