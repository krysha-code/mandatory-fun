// The hidden team's night pick (design/v2-rules.md, Round 1): picks are open and visible to the team,
// can be changed until every living teammate has locked in, and the whole team is told the result.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import balance from '../data/balance.json' with { type: 'json' };
import { advance, autofillNight, createGame, nightComplete, nightTasks, submit, type BalanceData } from '../src/engine/game.ts';
import { playerView, publicView } from '../src/engine/views.ts';
import type { GameState, Role } from '../src/engine/types.ts';

const B = balance as unknown as BalanceData;
const ROLES: Role[] = ['spy', 'blackmailer', 'auditor', 'hr', 'employee', 'employee', 'employee'];
const [SPY, SILENCER, AUDITOR, HR, VICTIM, OTHER, THIRD] = ROLES.map((_, i) => `p${i}`);

/** A seven-player game on night two, where removing a player is allowed. */
function nightTwo(): GameState {
  const s = createGame(ROLES.map((_, i) => ({ id: `p${i}`, name: `P${i}` })), { seed: 1, balance: B });
  s.players.forEach((p, i) => (p.role = ROLES[i]));
  s.day = 2;
  return s;
}
const ok = (s: GameState, id: string, intent: Parameters<typeof submit>[2]) => {
  const r = submit(s, id, intent);
  assert.ok(r.ok, r.ok ? '' : r.error);
};
const others = (s: GameState) => {
  ok(s, SILENCER, { type: 'silence', target: THIRD });
  ok(s, AUDITOR, { type: 'audit', target: OTHER });
  ok(s, HR, { type: 'protect', target: HR });
  for (const id of [VICTIM, OTHER, THIRD]) ok(s, id, { type: 'survey', answer: 'fine' });
};

test('an open pick is shown to the team and does not finish the night', () => {
  const s = nightTwo();
  others(s);
  ok(s, SPY, { type: 'spy', action: 'offboard', target: VICTIM, tentative: true });
  assert.deepEqual(playerView(s, SILENCER)!.spyBallots, [{ voter: SPY, action: 'offboard', target: VICTIM, locked: false }]);
  assert.ok(nightTasks(s, SPY).includes('spy'));
  assert.equal(nightComplete(s), false);
  assert.equal(playerView(s, SILENCER)!.spyDecided, false);
  assert.deepEqual(playerView(s, SILENCER)!.spyStanding, { action: 'offboard', target: VICTIM });
});

test('a teammate can change a pick, even a locked one, until the whole team has locked in', () => {
  const s = nightTwo();
  others(s);
  ok(s, SPY, { type: 'spy', action: 'offboard', target: VICTIM }); // locks first
  ok(s, SILENCER, { type: 'spy', action: 'frame', target: OTHER, tentative: true }); // teammate shows a different idea
  ok(s, SPY, { type: 'spy', action: 'frame', target: OTHER, tentative: true }); // the first picker comes round
  assert.equal(s.night.spy[SPY].locked, false);
  ok(s, SPY, { type: 'spy', action: 'frame', target: OTHER });
  assert.equal(nightComplete(s), false);
  ok(s, SILENCER, { type: 'spy', action: 'frame', target: OTHER });
  assert.ok(nightComplete(s));
  assert.equal(playerView(s, SPY)!.spyDecided, true);
  const late = submit(s, SPY, { type: 'spy', action: 'offboard', target: VICTIM, tentative: true });
  assert.equal(late.ok, false);
  advance(s);
  assert.deepEqual(s.dayEffects.framed, [OTHER]);
  assert.ok(s.players.every((p) => p.alive));
});

test('locked picks that differ go to the tie-breaker, and both teammates get a note saying what the team did', () => {
  const s = nightTwo();
  others(s);
  const lead = playerView(s, SPY)!.spyLead;
  ok(s, SPY, { type: 'spy', action: 'offboard', target: VICTIM });
  ok(s, SILENCER, { type: 'spy', action: 'frame', target: OTHER });
  const standing = playerView(s, SPY)!.spyStanding!;
  assert.equal(standing.action, lead === SPY ? 'offboard' : 'frame');
  advance(s);
  assert.equal(s.players.find((p) => p.id === VICTIM)!.alive, lead !== SPY);
  for (const id of [SPY, SILENCER]) assert.match(s.notes[id].at(-1)!.text, lead === SPY ? /P4/ : /P5/);
  assert.equal(s.dayEffects.silenced, THIRD); // the silence is a separate pick and still happens
});

test('when the clock runs out, an open pick stands and a teammate with no pick goes along with it', () => {
  const s = nightTwo();
  ok(s, SPY, { type: 'spy', action: 'offboard', target: VICTIM, tentative: true });
  autofillNight(s);
  assert.deepEqual(s.night.spy[SPY], { action: 'offboard', target: VICTIM, locked: true });
  assert.equal(s.night.spy[SILENCER].action, 'offboard');
  assert.equal(s.night.spy[SILENCER].target, VICTIM);
  assert.ok(nightComplete(s));
});

test('open picks never reach the TV or a player outside the team', () => {
  const s = nightTwo();
  ok(s, SPY, { type: 'spy', action: 'offboard', target: VICTIM, tentative: true });
  assert.equal(playerView(s, VICTIM)!.spyBallots, null);
  assert.equal(playerView(s, VICTIM)!.spyStanding, null);
  assert.ok(!JSON.stringify(publicView(s)).includes('offboard'));
});
