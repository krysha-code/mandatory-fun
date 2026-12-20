/** Mafia Classic seats up to 16; every other pack stays at the shared limit (design/packs.md, "Table sizes"). */
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import type { WebSocket } from 'ws';
import balance from '../data/balance.json' with { type: 'json' };
import { balanceForPack, createGame, type BalanceData } from '../src/engine/game.ts';
import { ROLE_FACTION } from '../src/engine/types.ts';
import { loadPacks } from '../src/server/packs.ts';
import { RoomManager, type Room } from '../src/server/rooms.ts';
import { DEFAULT_BOTS, playBotGame } from '../src/sim/bots.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SHARED = balance as unknown as BalanceData;
const packs = loadPacks(ROOT);
const BIG = 'mafia-classic';
const SMALL = 'corporate-hell';
const big = balanceForPack(SHARED, packs.packs.get(BIG)!.players);
const BIG_MAX = big.maxPlayers;
const SEED = 20261220;

function socket(): WebSocket & { sent: any[] } {
  const sent: any[] = [];
  return { readyState: 1, sent, send: (d: string) => sent.push(JSON.parse(d)) } as unknown as WebSocket & { sent: any[] };
}

function lobby(): { rooms: RoomManager; room: Room; tv: WebSocket & { sent: any[] } } {
  const rooms = new RoomManager(SHARED, packs);
  const tv = socket();
  const room = rooms.createRoom(tv);
  return { rooms, room, tv };
}

const roster = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));

test('only the big pack raises the limit, and the shared balance data is left alone', () => {
  assert.ok(BIG_MAX > SHARED.maxPlayers);
  assert.equal(balanceForPack(SHARED, packs.packs.get(SMALL)!.players).maxPlayers, SHARED.maxPlayers);
  assert.equal(SHARED.presets[String(BIG_MAX)], undefined);
  for (const [id, p] of packs.packs) if (id !== BIG) assert.equal(p.players, undefined, id);
});

test('every extra table size deals one role per player and keeps the Family a minority', () => {
  for (let n = SHARED.maxPlayers + 1; n <= BIG_MAX; n++) {
    const s = createGame(roster(n), { seed: SEED + n, balance: big });
    assert.equal(s.players.length, n);
    const hidden = s.players.filter((p) => ROLE_FACTION[p.role] === 'spies').length;
    assert.ok(hidden >= 3 && hidden * 3 < n, `${n} players: ${hidden} hidden`);
  }
});

test('the shared data alone still refuses a table bigger than its limit', () => {
  assert.throws(() => createGame(roster(SHARED.maxPlayers + 1), { seed: SEED, balance: SHARED }));
});

test('a full big table plays through to a winner', () => {
  const s = createGame(roster(BIG_MAX), { seed: SEED, balance: big });
  const r = playBotGame(s, DEFAULT_BOTS);
  assert.ok(r.winner === 'spies' || r.winner === 'employees');
});

test('the big pack seats its full cast, each with their own character, and starts', () => {
  const { rooms, room, tv } = lobby();
  assert.equal(room.pack, BIG);
  for (let i = 0; i < BIG_MAX; i++) assert.ok(rooms.join(room, `Player ${i}`, undefined, socket()).seat, `seat ${i}`);
  assert.ok(rooms.join(room, 'One too many', undefined, socket()).error);
  assert.equal(new Set(room.seats.map((s) => s.face)).size, BIG_MAX);
  assert.equal(tv.sent.at(-1).maxPlayers, BIG_MAX);
  assert.equal(rooms.start(room), null);
  assert.equal(room.game!.players.length, BIG_MAX);
  // The running game holds a phase timer; let go of it so the test process can end.
  if (room.timer) clearTimeout(room.timer);
});

test('a pack without its own sizes still stops at the shared limit', () => {
  const { rooms, room, tv } = lobby();
  assert.equal(rooms.setPack(room, SMALL), null);
  for (let i = 0; i < SHARED.maxPlayers; i++) assert.ok(rooms.join(room, `Player ${i}`, undefined, socket()).seat);
  assert.ok(rooms.join(room, 'One too many', undefined, socket()).error);
  rooms.addBots(room, 3);
  assert.equal(room.seats.length, SHARED.maxPlayers);
  assert.equal(tv.sent.at(-1).maxPlayers, SHARED.maxPlayers);
});

test('a table too big for another pack cannot switch to it until people leave', () => {
  const { rooms, room } = lobby();
  rooms.addBots(room, SHARED.maxPlayers + 1);
  const refused = rooms.setPack(room, SMALL);
  assert.match(refused ?? '', /seats up to/);
  assert.equal(room.pack, BIG);
  rooms.removeSeat(room, room.seats.at(-1)!.id);
  assert.equal(rooms.setPack(room, SMALL), null);
  assert.equal(room.pack, SMALL);
  assert.equal(new Set(room.seats.map((s) => s.face)).size, room.seats.length);
});
