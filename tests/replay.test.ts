/** Replay: the same lobby plays again without re-joining, and the script changes from game to game. */
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import type { WebSocket } from 'ws';
import balanceJson from '../data/balance.json' with { type: 'json' };
import type { BalanceData } from '../src/engine/game.ts';
import { loadPacks } from '../src/server/packs.ts';
import { RoomManager, type Room } from '../src/server/rooms.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const packs = loadPacks(ROOT);
// These tests are about what follows the story intro, so it is switched off here; tests/intro.test.ts covers it.
const balance = { ...balanceJson, intro: { enabled: false, maxSeconds: 1 } } as unknown as BalanceData;
const CAP = balance.replay!.maxInARow;
const SEATS = balance.minPlayers;

/** A socket that records the last state it was sent. */
function fakeSocket(): WebSocket & { last: () => any } {
  let last: any = null;
  return { readyState: 1, send: (raw: string) => void (last = JSON.parse(raw)), last: () => last } as unknown as WebSocket & { last: () => any };
}

function lobby(b: BalanceData = balance) {
  const mgr = new RoomManager(b, packs);
  const host = fakeSocket();
  const room = mgr.createRoom(host);
  mgr.addBots(room, SEATS);
  return { mgr, room, host };
}

/** Skips phases until the game ends, collecting the picks the TV was sent along the way. */
function playOut(mgr: RoomManager, room: Room, host: { last: () => any }, seen: string[] = []): string[] {
  for (let i = 0; i < 400 && room.game!.phase !== 'ended'; i++) {
    for (const [beat, v] of Object.entries(host.last().picks as Record<string, number>)) seen.push(`${room.gamesPlayed}:${room.game!.day}:${beat}=${v}`);
    mgr.skip(room);
  }
  assert.equal(room.game!.phase, 'ended');
  if (room.timer) clearTimeout(room.timer);
  return seen;
}

test('play again deals a new game to the same seats without going through the lobby', () => {
  const { mgr, room, host } = lobby();
  assert.equal(mgr.start(room), null);
  const seatsBefore = room.seats.map((s) => s.id);
  assert.match(mgr.playAgain(room) ?? '', /ended/, 'not offered mid-game');
  playOut(mgr, room, host);
  const firstSeed = room.game!.seed;
  assert.equal(mgr.playAgain(room), null);
  assert.equal(room.game!.phase, 'night');
  assert.equal(room.game!.day, 1);
  assert.notEqual(room.game!.seed, firstSeed);
  assert.deepEqual(room.seats.map((s) => s.id), seatsBefore);
  assert.deepEqual(host.last().replay, { streak: 1, max: CAP });
  assert.equal(host.last().gameNo, 2);
  if (room.timer) clearTimeout(room.timer);
});

test('replays stop at the cap, and the lobby starts a fresh run', () => {
  const { mgr, room, host } = lobby();
  mgr.start(room);
  for (let i = 0; i < CAP; i++) {
    playOut(mgr, room, host);
    assert.equal(mgr.playAgain(room), null, `replay ${i + 1}`);
  }
  playOut(mgr, room, host);
  assert.equal(room.streak, CAP);
  assert.match(mgr.playAgain(room) ?? '', /lobby/);
  assert.equal(room.game!.phase, 'ended', 'a refused replay leaves the end screen up');
  mgr.rematch(room);
  assert.equal(room.game, null);
  assert.equal(room.streak, 0);
  assert.equal(room.seats.length, SEATS, 'the lobby keeps everyone seated');
  assert.equal(mgr.start(room), null);
  assert.equal(host.last().replay.streak, 0);
  if (room.timer) clearTimeout(room.timer);
});

test('a cap of zero means replays are unlimited', () => {
  const { mgr, room, host } = lobby({ ...balance, replay: { maxInARow: 0 } });
  mgr.start(room);
  for (let i = 0; i < CAP + 2; i++) {
    playOut(mgr, room, host);
    assert.equal(mgr.playAgain(room), null);
  }
  if (room.timer) clearTimeout(room.timer);
});

test("tonight's standings count one game per seat and only winners' wins", () => {
  const { mgr, room, host } = lobby();
  mgr.start(room);
  playOut(mgr, room, host);
  const g = room.game!;
  const table = host.last().lobby as { id: string; wins: number; games: number }[];
  for (const row of table) assert.equal(row.games, 1);
  const winners = table.filter((r) => r.wins === 1).length;
  assert.ok(winners > 0 && winners < SEATS, 'one side won, the other did not');
  assert.equal(table.reduce((n, r) => n + r.wins, 0), winners);
  assert.ok(g.winner);
  mgr.playAgain(room);
  playOut(mgr, room, host);
  for (const row of host.last().lobby) assert.equal(row.games, 2);
});

test('the opening lines of a replay differ from the game before, and replays get their own line', () => {
  const { mgr, room, host } = lobby();
  mgr.start(room);
  const openers: number[] = [host.last().picks.orientation];
  assert.equal(host.last().picks.replay, undefined, 'a first game is not introduced as a replay');
  for (let i = 0; i < CAP; i++) {
    playOut(mgr, room, host);
    mgr.playAgain(room);
    const picks = host.last().picks;
    openers.push(picks.orientation);
    assert.ok((i + 1 < CAP ? picks.replay : picks.lastRound) !== undefined, `replay ${i + 1} has its line`);
  }
  if (room.timer) clearTimeout(room.timer);
  assert.equal(new Set(openers).size, openers.length, 'no first-night line repeats within a run');
});

test('across a full run no beat repeats a version until all its versions were used', () => {
  const { mgr, room, host } = lobby();
  const variants = packs.packs.get(room.pack)!.variants;
  mgr.start(room);
  const seen: string[] = [];
  for (let i = 0; i <= CAP; i++) {
    if (i) mgr.playAgain(room);
    playOut(mgr, room, host, seen);
  }
  // One entry per (game, day, beat): the order each beat's versions were used in.
  const order = new Map<string, number[]>();
  for (const key of new Set(seen)) {
    const [, beat, v] = /^\d+:\d+:(.+)=(\d+)$/.exec(key)!;
    order.set(beat, [...(order.get(beat) ?? []), Number(v)]);
  }
  assert.ok(order.size > 6);
  for (const [beat, used] of order) {
    const n = variants[beat];
    for (let i = 0; i < used.length; i += n) {
      const cycle = used.slice(i, i + n);
      assert.equal(new Set(cycle).size, cycle.length, `${beat}: ${used.join(',')}`);
    }
  }
});

test('every pack has rotating scenes and replay lines for the director to deal', () => {
  for (const [id, pack] of packs.packs) {
    for (const beat of ['replay', 'lastRound', 'intro', 'orientation', 'art:night', 'art:morning', 'art:day', 'art:votedOut']) {
      assert.ok(pack.variants[beat] >= 2, `${id} ${beat}`);
    }
  }
});
