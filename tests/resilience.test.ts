/**
 * Real-group resilience: phones that drop, come back, lose their memory or arrive late.
 * Design: production/qa/playtest-readiness-2026-12-12.md.
 */
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import type { WebSocket } from 'ws';
import balanceJson from '../data/balance.json' with { type: 'json' };
import { living, nightTasks, type BalanceData } from '../src/engine/game.ts';
import { loadPacks } from '../src/server/packs.ts';
import { RoomManager, type Room, type Seat } from '../src/server/rooms.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const packs = loadPacks(ROOT);
// These tests are about what follows the story intro, so it is switched off here; tests/intro.test.ts covers it.
const balance = { ...balanceJson, intro: { enabled: false, maxSeconds: 1 } } as unknown as BalanceData;
const SEATS = balance.minPlayers;
const GRACE_MS = (balance.timers.awayGraceSeconds ?? 0) * 1000;
/** Slack allowed when comparing a deadline with "now plus some seconds". */
const SLACK_MS = 500;

type Fake = WebSocket & { last: () => any; sent: string[]; closed: boolean };

/** A socket that records what it was sent and whether the server closed it. */
function fakeSocket(): Fake {
  const s = { readyState: 1, sent: [] as string[], closed: false } as any;
  s.send = (raw: string) => void s.sent.push(raw);
  s.close = () => ((s.closed = true), (s.readyState = 3));
  s.last = () => JSON.parse([...s.sent].reverse().find((r: string) => r.includes('"t":"state"')) ?? 'null');
  return s as Fake;
}

/** A room with `n` people on (fake) phones. */
function party(n = SEATS) {
  const mgr = new RoomManager(balance, packs);
  const host = fakeSocket();
  const room = mgr.createRoom(host);
  const people: { seat: Seat; socket: Fake }[] = [];
  for (let i = 0; i < n; i++) {
    const socket = fakeSocket();
    people.push({ seat: mgr.join(room, `Player ${i}`, undefined, socket).seat!, socket });
  }
  return { mgr, room, host, people };
}

const stop = (room: Room) => room.timer && clearTimeout(room.timer);

/** Everyone except `skip` does their night task, through the room like a phone would. */
function actAtNight(mgr: RoomManager, room: Room, people: { seat: Seat }[], skip: Seat[] = []): void {
  const g = room.game!;
  for (const { seat } of people) {
    if (skip.includes(seat)) continue;
    const other = living(g).find((p) => p.id !== seat.id)!.id;
    for (const task of nightTasks(g, seat.id)) {
      const intent = task === 'spy' ? { type: 'spy', action: 'frame', target: other } : task === 'survey' ? { type: 'survey', answer: 'x' } : { type: task, target: other };
      assert.equal(mgr.act(room, seat, intent as never), null);
    }
  }
}

test('a player whose browser forgot them gets their seat back by typing the same name', () => {
  const { mgr, room, people } = party();
  mgr.start(room);
  const me = people[2];
  mgr.left(room, me.seat, me.socket);
  assert.equal(room.seats.find((s) => s.id === me.seat.id)!.socket, null);
  const again = fakeSocket();
  const res = mgr.join(room, ' player 2 ', undefined, again);
  assert.equal(res.error, undefined);
  assert.equal(res.seat!.id, me.seat.id, 'same seat, so same role');
  assert.equal(again.last().me.you.id, me.seat.id);
  assert.equal(room.seats.length, SEATS);
  stop(room);
});

test('a name cannot be taken over while its phone is connected', () => {
  const { mgr, room, people } = party();
  const res = mgr.join(room, 'Player 1', undefined, fakeSocket());
  assert.match(res.error ?? '', /taken/);
  assert.equal(people[1].seat.socket, people[1].socket);
  stop(room);
});

test('a seat opened on a second screen tells the first screen to stop', () => {
  const { mgr, room, people } = party();
  const me = people[0];
  const second = fakeSocket();
  assert.equal(mgr.join(room, me.seat.name, me.seat.token, second).seat!.id, me.seat.id);
  assert.ok(me.socket.sent.some((r) => r.includes('"replaced"')));
  assert.equal(me.socket.closed, true);
  // The first screen's connection closing afterwards must not mark the seat as away.
  mgr.left(room, me.seat, me.socket);
  assert.equal(me.seat.socket, second);
  stop(room);
});

test('a late arrival sits down mid-game, waits, and is dealt into the next game', () => {
  // Test bots fill the table here: they act by themselves, so the game can be played to its end.
  const mgr = new RoomManager(balance, packs);
  const host = fakeSocket();
  const room = mgr.createRoom(host);
  mgr.addBots(room, SEATS);
  mgr.start(room);
  const late = fakeSocket();
  const res = mgr.join(room, 'Latecomer', undefined, late);
  assert.equal(res.error, undefined);
  assert.equal(late.last().me, null, 'no role in the running game');
  assert.equal(room.game!.players.length, SEATS);
  assert.equal(host.last().lobby.length, SEATS + 1);
  for (let i = 0; i < 400 && room.game!.phase !== 'ended'; i++) mgr.skip(room);
  stop(room);
  assert.equal(mgr.playAgain(room), null);
  assert.equal(room.game!.players.length, SEATS + 1);
  assert.ok(late.last().me.you.role);
  stop(room);
});

test('someone waiting for the next game can be removed mid-game, a player in the game cannot', () => {
  const { mgr, room, people } = party();
  mgr.start(room);
  const late = mgr.join(room, 'Latecomer', undefined, fakeSocket()).seat!;
  mgr.removeSeat(room, people[0].seat.id);
  assert.equal(room.seats.length, SEATS + 1);
  mgr.removeSeat(room, late.id);
  assert.equal(room.seats.length, SEATS);
  stop(room);
});

test('the night does not wait the full clock for a phone that is not connected', () => {
  const { mgr, room, people } = party();
  mgr.start(room);
  const full = room.deadline!;
  const gone = people[3];
  mgr.left(room, gone.seat, gone.socket);
  assert.equal(room.deadline, full, 'others still have to act: the clock is untouched');
  actAtNight(mgr, room, people, [gone.seat]);
  const left = room.deadline! - Date.now();
  assert.ok(left <= GRACE_MS + SLACK_MS && left > GRACE_MS - SLACK_MS - 1000, `ends after the grace, got ${left}ms`);
  assert.equal(room.game!.phase, 'night');
  stop(room);
});

test('the night waits for a connected player who has not acted', () => {
  const { mgr, room, people } = party();
  mgr.start(room);
  const full = room.deadline!;
  actAtNight(mgr, room, people, [people[3].seat]);
  assert.equal(room.deadline, full);
  stop(room);
});

test('a player who drops after everyone else has acted releases the night', () => {
  const { mgr, room, people } = party();
  mgr.start(room);
  const slow = people[1];
  actAtNight(mgr, room, people, [slow.seat]);
  mgr.left(room, slow.seat, slow.socket);
  assert.ok(room.deadline! - Date.now() <= GRACE_MS + SLACK_MS);
  stop(room);
});

test('ending a game from the TV returns everyone to the lobby', () => {
  const { mgr, room, host } = party();
  mgr.start(room);
  mgr.rematch(room);
  assert.equal(room.game, null);
  assert.equal(host.last().game, null);
  assert.equal(host.last().lobby.length, SEATS);
  assert.equal(mgr.start(room), null);
  stop(room);
});

test('a player who comes back during the grace gets time to act', () => {
  const { mgr, room, people } = party();
  mgr.start(room);
  const full = room.deadline!;
  const sleepy = people[3];
  mgr.left(room, sleepy.seat, sleepy.socket);
  actAtNight(mgr, room, people, [sleepy.seat]);
  assert.ok(room.deadline! - Date.now() <= GRACE_MS + SLACK_MS);
  mgr.join(room, sleepy.seat.name, sleepy.seat.token, fakeSocket());
  const left = room.deadline! - Date.now();
  const REJOIN_MS = (balance.timers.rejoinSeconds ?? 0) * 1000;
  assert.ok(left > GRACE_MS + SLACK_MS && left <= REJOIN_MS + SLACK_MS, `clock reopened for the returning player, got ${left}ms`);
  assert.ok(room.deadline! <= full);
  actAtNight(mgr, room, [sleepy]);
  assert.ok(room.deadline! - Date.now() <= 1500 + SLACK_MS, 'and once they act, the night ends at once');
  stop(room);
});
