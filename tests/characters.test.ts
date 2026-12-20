/** Choosing a character in the lobby: nobody doubles up, non-pickers still get one, packs can switch. */
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import type { WebSocket } from 'ws';
import balance from '../data/balance.json' with { type: 'json' };
import type { BalanceData } from '../src/engine/game.ts';
import { loadPacks } from '../src/server/packs.ts';
import { RoomManager, type Room, type Seat } from '../src/server/rooms.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const packs = loadPacks(ROOT);
const CAST = packs.packs.get('mafia-classic')!.botNames;
const OTHER_CAST = packs.packs.get('corporate-hell')!.botNames;
const LAST = CAST.length - 1;

/** A socket that only remembers what it was sent. */
function socket(): WebSocket & { sent: any[] } {
  const sent: any[] = [];
  return { readyState: 1, sent, send: (d: string) => sent.push(JSON.parse(d)) } as unknown as WebSocket & { sent: any[] };
}

function lobby(people: number): { rooms: RoomManager; room: Room; seats: Seat[] } {
  const rooms = new RoomManager(balance as unknown as BalanceData, packs);
  const room = rooms.createRoom(socket());
  const seats = Array.from({ length: people }, (_, i) => rooms.join(room, `Player ${i}`, undefined, socket()).seat!);
  return { rooms, room, seats };
}

const unique = (room: Room) => new Set(room.seats.map((s) => s.face)).size === room.seats.length;

test('everyone who joins is dealt a different character without choosing', () => {
  const { rooms, room, seats } = lobby(CAST.length);
  assert.ok(unique(room));
  assert.equal(seats[0].face, LAST);
  assert.ok(rooms.join(room, 'One too many', undefined, socket()).error);
});

test('a player can choose a free character, and the lobby everyone sees says so', () => {
  const { rooms, room, seats } = lobby(3);
  const tv = [...room.hosts][0] as WebSocket & { sent: any[] };
  assert.equal(rooms.pickFace(room, seats[0], 0), null);
  assert.equal(seats[0].face, 0);
  assert.equal(tv.sent.at(-1).lobby[0].face, 0);
  assert.ok(unique(room));
  // Choosing the character you already have is not an error.
  assert.equal(rooms.pickFace(room, seats[0], 0), null);
});

test('a character another person holds is taken', () => {
  const { rooms, room, seats } = lobby(3);
  const before = seats[1].face;
  const error = rooms.pickFace(room, seats[1], seats[0].face);
  assert.match(error ?? '', /Player 0 is already playing/);
  assert.equal(seats[1].face, before);
});

test('a character a test bot holds can be claimed; the bot moves over and is renamed', () => {
  const { rooms, room, seats } = lobby(2);
  rooms.addBots(room, 2);
  const bot = room.seats[2];
  assert.equal(bot.name, CAST[0]);
  const old = seats[0].face;
  assert.equal(rooms.pickFace(room, seats[0], 0), null);
  assert.equal(seats[0].face, 0);
  assert.equal(bot.face, old);
  assert.equal(bot.name, CAST[old]);
  assert.ok(unique(room));
});

test('a full room of people and bots never doubles up', () => {
  const { rooms, room, seats } = lobby(5);
  rooms.addBots(room, 11);
  assert.equal(room.seats.length, CAST.length);
  assert.ok(unique(room));
  for (let f = 0; f < CAST.length; f++) rooms.pickFace(room, seats[f % seats.length], f);
  assert.ok(unique(room));
  for (const s of room.seats.filter((x) => x.bot)) assert.equal(s.name, CAST[s.face]);
});

test('nonsense choices are refused', () => {
  const { rooms, room, seats } = lobby(1);
  for (const bad of [-1, CAST.length, 1.5, NaN]) assert.ok(rooms.pickFace(room, seats[0], bad));
  assert.equal(seats[0].face, LAST);
});

test('characters are locked once the game starts and open again back in the lobby', () => {
  const { rooms, room, seats } = lobby(balance.minPlayers);
  assert.equal(rooms.pickFace(room, seats[0], 2), null);
  assert.equal(rooms.start(room), null);
  assert.ok(rooms.pickFace(room, seats[0], 3));
  assert.equal(seats[0].face, 2);
  rooms.skip(room);
  clearTimeout(room.timer!);
  rooms.rematch(room);
  assert.equal(seats[0].face, 2, 'a choice survives into the next game');
  assert.equal(rooms.pickFace(room, seats[0], 3), null);
});

test('switching packs keeps everyone in the same place in the cast', () => {
  const { rooms, room, seats } = lobby(2);
  rooms.addBots(room, 1);
  rooms.pickFace(room, seats[0], 4);
  rooms.pickFace(room, seats[1], 7);
  const faces = room.seats.map((s) => s.face);
  rooms.setPack(room, 'corporate-hell');
  assert.deepEqual(room.seats.map((s) => s.face), faces);
  assert.equal(room.seats[2].name, OTHER_CAST[room.seats[2].face]);
});

test('switching to a pack with a smaller cast moves only the players whose character is not in it', () => {
  // Mafia Classic has more characters than the other packs (it seats more players).
  assert.ok(CAST.length > OTHER_CAST.length);
  const { rooms, room, seats } = lobby(2);
  rooms.pickFace(room, seats[0], 4);
  assert.equal(seats[1].face, LAST - 1);
  rooms.setPack(room, 'corporate-hell');
  assert.equal(seats[0].face, 4);
  assert.ok(seats[1].face < OTHER_CAST.length);
  assert.ok(unique(room));
});

test('a seat freed by a removed player can be chosen by someone else', () => {
  const { rooms, room, seats } = lobby(2);
  const freed = seats[0].face;
  rooms.removeSeat(room, seats[0].id);
  assert.equal(rooms.pickFace(room, seats[1], freed), null);
});

test('a bot is not given a name a person typed', () => {
  const rooms = new RoomManager(balance as unknown as BalanceData, packs);
  const room = rooms.createRoom(socket());
  rooms.join(room, CAST[0], undefined, socket());
  rooms.addBots(room, 1);
  assert.notEqual(room.seats[1].name.toLowerCase(), CAST[0].toLowerCase());
});
