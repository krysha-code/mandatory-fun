/** The end-of-game credits: survey answers of players with no night power are kept and shown once the game is won. Design: design/credits.md. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { WebSocket } from 'ws';
import balanceJson from '../data/balance.json' with { type: 'json' };
import { rollSeconds } from '../src/client/credits.ts';
import { creditsFor, pickCredits } from '../src/engine/credits.ts';
import { createGame, submit, type BalanceData } from '../src/engine/game.ts';
import type { SurveyAnswer } from '../src/engine/types.ts';
import { loadPacks } from '../src/server/packs.ts';
import { RoomManager, type Room } from '../src/server/rooms.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const packs = loadPacks(ROOT);
// These tests are about the end of a game, so the story intro is switched off; tests/intro.test.ts covers it.
const balance = { ...balanceJson, intro: { enabled: false, maxSeconds: 1 } } as unknown as BalanceData;
const CFG = balance.credits!;
const PLAYERS = 8;

const newGame = () => createGame(Array.from({ length: PLAYERS }, (_, i) => ({ id: `p${i}`, name: `P${i}` })), { seed: 7, balance });
const answer = (id: string, day: number, q: number | null, text = `a${day}`): SurveyAnswer => ({ id, day, q, answer: text });

function fakeSocket(): WebSocket & { last: () => any } {
  let last: any = null;
  return { readyState: 1, send: (raw: string) => void (last = JSON.parse(raw)), last: () => last } as unknown as WebSocket & { last: () => any };
}

function playOut(mgr: RoomManager, room: Room): void {
  for (let i = 0; i < 400 && room.game!.phase !== 'ended'; i++) mgr.skip(room);
  assert.equal(room.game!.phase, 'ended');
}

test('an answer from a player with no night power is kept, with the question it was given', () => {
  const s = newGame();
  const idle = s.players.find((p) => p.role === 'employee')!;
  assert.equal(submit(s, idle.id, { type: 'survey', answer: 'Rigatoni', q: 3 }).ok, true);
  assert.deepEqual(s.surveyLog, [{ id: idle.id, day: 1, q: 3, answer: 'Rigatoni' }]);
});

test('changing an answer the same night replaces it', () => {
  const s = newGame();
  const idle = s.players.find((p) => p.role === 'employee')!;
  submit(s, idle.id, { type: 'survey', answer: 'Rigatoni', q: 3 });
  submit(s, idle.id, { type: 'survey', answer: 'Bow ties', q: 3 });
  assert.deepEqual(s.surveyLog.map((a) => a.answer), ['Bow ties']);
});

test('a role with a night power never appears in the credits, and a bad question number is dropped', () => {
  const s = newGame();
  const spy = s.players.find((p) => p.role === 'spy')!;
  submit(s, spy.id, { type: 'survey', answer: 'Nice try', q: 0 });
  assert.equal(s.surveyLog.length, 0);
  const idle = s.players.find((p) => p.role === 'employee')!;
  submit(s, idle.id, { type: 'survey', answer: 'Fine', q: -4 });
  assert.equal(s.surveyLog[0].q, null);
});

test('each player gets at most perPlayer answers, to different questions first', () => {
  const log = [answer('a', 1, 2), answer('a', 2, 2), answer('a', 3, 5), answer('b', 1, 1)];
  const picked = pickCredits(log, ['a', 'b'], CFG.perPlayer, CFG.maxAnswers);
  assert.deepEqual(picked.map((x) => `${x.id}:${x.day}`), ['a:1', 'a:3', 'b:1']);
});

test('with a tight limit everyone keeps a first answer before anyone gets a second', () => {
  const order = ['a', 'b', 'c'];
  const log = order.flatMap((id) => [answer(id, 1, 0), answer(id, 2, 1)]);
  const limit = order.length + 1;
  const picked = pickCredits(log, order, CFG.perPlayer, limit);
  assert.equal(picked.length, limit);
  for (const id of order) assert.ok(picked.some((x) => x.id === id), `${id} is in the credits`);
  assert.deepEqual(picked.map((x) => x.id), ['a', 'a', 'b', 'c'], 'grouped by player, in seating order');
});

test('there are no credits before the game ends, when nobody answered, or when they are switched off', () => {
  const s = newGame();
  const idle = s.players.find((p) => p.role === 'employee')!;
  submit(s, idle.id, { type: 'survey', answer: 'Fine', q: 0 });
  assert.equal(creditsFor(s, CFG), null, 'still playing');
  s.phase = 'ended';
  assert.equal(creditsFor(s, CFG)!.answers.length, 1);
  assert.equal(creditsFor(s, { ...CFG, enabled: false }), null);
  assert.equal(creditsFor(s, undefined), null);
  s.surveyLog = [];
  assert.equal(creditsFor(s, CFG), null, 'nothing to show');
});

test('a finished game sends the TV its credits, and test bots have answered for real', () => {
  const mgr = new RoomManager(balance, packs);
  const host = fakeSocket();
  const room = mgr.createRoom(host);
  mgr.addBots(room, PLAYERS);
  mgr.start(room);
  assert.equal(host.last().credits, null, 'nothing is shown while the game runs');
  playOut(mgr, room);
  const state = host.last();
  const cue = state.credits;
  assert.ok(cue.answers.length > 0);
  assert.ok(cue.answers.length <= CFG.maxAnswers);
  assert.equal(cue.maxSeconds, CFG.maxSeconds);
  const survey = packs.packs.get(room.pack)!.surveyAnswers;
  for (const a of cue.answers) {
    const role = state.game.players.find((p: { id: string }) => p.id === a.id).role;
    assert.ok(role === 'employee' || role === 'seeker', `${role} has no night power`);
    assert.ok(survey[a.q].includes(a.answer), 'the answer belongs to the question');
  }
  assert.ok('credits' in state.picks, 'the narrator line for the credits is dealt by the director');
  // The credits never stand in the way of the next game.
  assert.equal(mgr.playAgain(room), null);
  assert.equal(host.last().credits, null);
  if (room.timer) clearTimeout(room.timer);
});

test('the crawl is hurried up, never cut off, to stay inside the time limit', () => {
  const short = rollSeconds(2, CFG.maxSeconds);
  const long = rollSeconds(40, CFG.maxSeconds);
  assert.ok(short < long);
  assert.ok(long < CFG.maxSeconds, 'title and closing card still fit');
  assert.equal(rollSeconds(400, CFG.maxSeconds), long, 'more content does not make it longer');
});

test('every pack has a question list bots can answer, and its credits words are complete where given', () => {
  for (const [id, pack] of packs.packs) {
    assert.ok(pack.surveyAnswers.length > 0, `${id} has survey answers`);
    const json = JSON.parse(readFileSync(`${ROOT}data/packs/${id}/pack.json`, 'utf8'));
    if (!json.credits) continue; // A pack without its own words gets the defaults.
    for (const key of ['kicker', 'title', 'sub', 'asked', 'castTitle', 'end']) assert.equal(typeof json.credits[key], 'string', `${id} credits.${key}`);
    assert.ok(Array.isArray(json.credits.fine) && json.credits.fine.length > 0, `${id} credits.fine`);
    if (json.credits.art) assert.ok(readFileSync(`${ROOT}public/packs/${id}/art/${json.credits.art}.webp`).length > 0);
  }
});
