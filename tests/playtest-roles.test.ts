/** Playtest roles: the host fixes who is dealt which role; everyone else stays random. Design: design/playtest-roles.md. */
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import type { WebSocket } from 'ws';
import balanceJson from '../data/balance.json' with { type: 'json' };
import { createGame, dealAround, deckOf, type BalanceData } from '../src/engine/game.ts';
import { ALL_ROLES, ROLE_FACTION, type Role } from '../src/engine/types.ts';
import { loadPacks } from '../src/server/packs.ts';
import { RoomManager, type Room } from '../src/server/rooms.ts';

const balance = balanceJson as unknown as BalanceData;
const packs = loadPacks(fileURLToPath(new URL('../', import.meta.url)));
const SIZES = Object.keys(balance.presets).map(Number);
const SEEDS = [1, 2, 3, 4, 5];
const roster = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
const hiddenCount = (roles: Role[]) => roles.filter((r) => ROLE_FACTION[r] === 'spies').length;
const sorted = (roles: Role[]) => [...roles].sort();

test('with no fixed roles the deal is exactly the preset', () => {
  for (const n of SIZES) {
    const plain = createGame(roster(n), { seed: 7, balance });
    const empty = createGame(roster(n), { seed: 7, balance, fixed: {} });
    assert.deepEqual(empty.players.map((p) => p.role), plain.players.map((p) => p.role));
    assert.deepEqual(sorted(plain.players.map((p) => p.role)), sorted(deckOf(balance.presets[String(n)])));
  }
});

test('any single player can be fixed to any role at every game size, and the hidden side keeps its size', () => {
  for (const n of SIZES) {
    const deck = deckOf(balance.presets[String(n)]);
    for (const role of ALL_ROLES) {
      for (const seed of SEEDS) {
        const g = createGame(roster(n), { seed, balance, fixed: { p2: role } });
        const roles = g.players.map((p) => p.role);
        assert.equal(g.players[2].role, role, `${n} players, ${role}`);
        assert.equal(roles.length, n);
        assert.equal(hiddenCount(roles), hiddenCount(deck), `${n} players, ${role}: hidden side size`);
        // A role the preset deals uses that card: the deal is still exactly the preset.
        if (deck.includes(role)) assert.deepEqual(sorted(roles), sorted(deck));
      }
    }
  }
});

test('two fixed players both get their roles and the others are still shuffled', () => {
  const firsts = new Set<string>();
  for (let seed = 1; seed <= 30; seed++) {
    const g = createGame(roster(8), { seed, balance, fixed: { p0: 'spy', p1: 'auditor' } });
    assert.equal(g.players[0].role, 'spy');
    assert.equal(g.players[1].role, 'auditor');
    assert.deepEqual(sorted(g.players.map((p) => p.role)), sorted(deckOf(balance.presets['8'])));
    firsts.add(g.players.slice(2).map((p) => p.role).join());
  }
  assert.ok(firsts.size > 5, 'the unfixed seats vary from game to game');
});

test('a hidden-side player with fixed teammates is told who they are', () => {
  const g = createGame(roster(7), { seed: 3, balance, fixed: { p0: 'spy', p1: 'spy' } });
  assert.ok(g.notes.p0.some((n) => n.text.includes('P1')));
});

test('a role the game size does not deal replaces a plain card on the same side', () => {
  // Six players: one silencer, one investigator, one solo role, three plain; no protector, no watcher.
  const six = deckOf(balance.presets['6']);
  const noProtector = dealAround(six, ['hr']);
  assert.ok(noProtector.ok);
  assert.deepEqual(sorted(noProtector.value), sorted(['blackmailer', 'auditor', 'seeker', 'employee', 'employee']));
  const spyForSilencer = dealAround(six, ['spy']);
  assert.ok(spyForSilencer.ok);
  assert.equal(hiddenCount(spyForSilencer.value), 0);
});

test('fixing more hidden-side players than the game size has seats is refused', () => {
  const r = dealAround(deckOf(balance.presets['6']), ['spy', 'blackmailer']);
  assert.equal(r.ok, false);
  assert.deepEqual(r.problem, { hidden: true, asked: 2, seats: 1 });
  assert.throws(() => createGame(roster(6), { seed: 1, balance, fixed: { p0: 'spy', p1: 'spy' } }));
});

/** A socket that only remembers what it was sent. */
function socket(): WebSocket & { sent: any[] } {
  const sent: any[] = [];
  return { readyState: 1, sent, send: (d: string) => sent.push(JSON.parse(d)) } as unknown as WebSocket & { sent: any[] };
}

/** A room with a TV, a playtest desk, two people and bots up to `n` seats. */
function table(n: number, pack?: string) {
  const rooms = new RoomManager(balance, packs);
  const tv = socket();
  const room: Room = rooms.createRoom(tv);
  if (pack) rooms.setPack(room, pack);
  const desk = socket();
  room.hosts.add(desk);
  room.desks.add(desk);
  const phones = [socket(), socket()];
  const a = rooms.join(room, 'Kris', undefined, phones[0]).seat!;
  const b = rooms.join(room, 'Friend', undefined, phones[1]).seat!;
  rooms.addBots(room, n - 2);
  return { rooms, room, tv, desk, phones, a, b };
}
const stop = (room: Room) => room.timer && clearTimeout(room.timer);

test('in every pack the two people get the roles chosen for them and bots fill the rest', () => {
  for (const id of packs.packs.keys()) {
    for (const [mine, theirs] of [['spy', 'auditor'], ['hr', 'blackmailer'], ['it', 'seeker'], ['employee', 'spy']] as [Role, Role][]) {
      const { rooms, room, a, b } = table(7, id);
      assert.equal(rooms.fixRole(room, a.id, mine), null);
      assert.equal(rooms.fixRole(room, b.id, theirs), null);
      assert.equal(rooms.start(room), null, `${id}: ${mine} + ${theirs}`);
      const g = room.game!;
      assert.equal(g.players.find((p) => p.id === a.id)!.role, mine);
      assert.equal(g.players.find((p) => p.id === b.id)!.role, theirs);
      assert.equal(hiddenCount(g.players.map((p) => p.role)), hiddenCount(deckOf(balance.presets['7'])));
      stop(room);
    }
  }
});

test('only the desk is told which roles are fixed; the TV and phones learn only that some are', () => {
  const { rooms, room, tv, desk, phones, a } = table(6);
  rooms.fixRole(room, a.id, 'auditor');
  assert.deepEqual(desk.sent.at(-1).desk.fixed, { [a.id]: 'auditor' });
  for (const s of [tv, ...phones]) {
    const m = s.sent.at(-1);
    assert.equal(m.desk, undefined);
    assert.deepEqual(m.playtest, { set: 1, thisGame: false });
    assert.ok(!JSON.stringify({ ...m, me: null }).includes('auditor'));
  }
  rooms.start(room);
  assert.equal(tv.sent.at(-1).playtest.thisGame, true);
  assert.equal(tv.sent.at(-1).desk, undefined);
  assert.equal(desk.sent.at(-1).desk.dealt[a.id], 'auditor');
  stop(room);
});

test('a game with nothing fixed is not marked as a playtest deal', () => {
  const { rooms, room, tv } = table(6);
  rooms.start(room);
  assert.deepEqual(tv.sent.at(-1).playtest, { set: 0, thisGame: false });
  stop(room);
});

test('an impossible set of fixed roles stops the game from starting and says why', () => {
  const { rooms, room, desk, a, b } = table(6);
  rooms.fixRole(room, a.id, 'spy');
  rooms.fixRole(room, b.id, 'blackmailer');
  assert.match(desk.sent.at(-1).desk.problem, /2 players .* 6-player game has 1 seat/);
  assert.match(rooms.start(room) ?? '', /Playtest roles/);
  assert.equal(room.game, null);
  // A seventh player makes room for two on the hidden side.
  rooms.addBots(room, 1);
  assert.equal(desk.sent.at(-1).desk.problem, null);
  assert.equal(rooms.start(room), null);
  stop(room);
});

test('fixed roles stay for Play again, and clearing or removing a player lets them go', () => {
  const { rooms, room, a, b } = table(7);
  rooms.fixRole(room, a.id, 'hr');
  rooms.fixRole(room, b.id, 'spy');
  rooms.start(room);
  room.game!.phase = 'ended';
  assert.equal(rooms.playAgain(room), null);
  assert.equal(room.game!.players.find((p) => p.id === a.id)!.role, 'hr');
  assert.equal(room.rigged, true);
  rooms.rematch(room);
  rooms.removeSeat(room, b.id);
  assert.deepEqual(room.fixed, { [a.id]: 'hr' });
  rooms.fixRole(room, a.id, null);
  assert.deepEqual(room.fixed, {});
  rooms.fixRole(room, a.id, 'it');
  rooms.clearFixed(room);
  assert.deepEqual(room.fixed, {});
  assert.match(rooms.fixRole(room, 'nobody', 'spy') ?? '', /no longer/);
  assert.match(rooms.fixRole(room, a.id, 'boss' as Role) ?? '', /No such role/);
  stop(room);
});
