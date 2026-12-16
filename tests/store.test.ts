/** The paid expansion: which packs are locked, unlock codes, the admin and the free player's view. Design: design/store.md. */
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import type { WebSocket as ServerSocket } from 'ws';
import balanceJson from '../data/balance.json' with { type: 'json' };
import type { BalanceData } from '../src/engine/game.ts';
import { loadPacks } from '../src/server/packs.ts';
import { RoomManager, type Room } from '../src/server/rooms.ts';
import { checkCode, expansionOf, formatCode, isAdmin, loadStore, lockedPacks, makeCode } from '../src/server/store.ts';
import { startServer } from './server-harness.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const balance = balanceJson as unknown as BalanceData;
const packs = loadPacks(root);
const store = loadStore(root, packs);
const SECRET = 'test-secret';
const OTHER_SECRET = 'someone-elses-secret';
const EXPANSION = store.expansions[0];
const PAID = EXPANSION.packs;
const FREE = [...packs.packs.keys()].filter((id) => !PAID.includes(id));
const FIXED_NONCE = Uint8Array.from([1, 2, 3, 4, 5]);

function socket(): ServerSocket & { sent: any[] } {
  const sent: any[] = [];
  return { readyState: 1, sent, send: (d: string) => sent.push(JSON.parse(d)) } as unknown as ServerSocket & { sent: any[] };
}
const lastState = (s: { sent: any[] }) => s.sent.filter((m) => m.t === 'state').at(-1);
function table() {
  const rooms = new RoomManager(balance, packs, store, SECRET);
  const tv = socket();
  const room: Room = rooms.createRoom(tv);
  return { rooms, room, tv };
}
const stop = (room: Room) => room.timer && clearTimeout(room.timer);

test('the launch offer: Mafia Classic and Corporate Hell are free, the other three are one expansion', () => {
  assert.deepEqual(FREE.sort(), ['corporate-hell', 'mafia-classic']);
  assert.deepEqual([...PAID].sort(), ['deep-space', 'wizard-world', 'yakuza']);
  assert.equal(store.expansions.length, 1);
  assert.ok(FREE.includes(packs.defaultId), 'a new room opens on a free pack');
  for (const id of PAID) assert.equal(expansionOf(store, id)?.id, EXPANSION.id);
  for (const id of FREE) assert.equal(expansionOf(store, id), undefined);
  assert.deepEqual(lockedPacks(store, new Set()), PAID);
  assert.deepEqual(lockedPacks(store, new Set([EXPANSION.id])), []);
});

test('an unlock code checks out only with the secret that made it', () => {
  const code = makeCode(SECRET, EXPANSION.id, FIXED_NONCE);
  assert.match(code, /^MF(-[2-9A-HJ-NP-Z]{4}){5}$/);
  assert.equal(makeCode(SECRET, EXPANSION.id, FIXED_NONCE), code, 'same inputs, same code');
  assert.equal(checkCode(SECRET, store, code), EXPANSION.id);
  assert.equal(checkCode(SECRET, store, ` ${code.toLowerCase().replaceAll('-', ' ')} `), EXPANSION.id, 'typed in lower case with spaces');
  assert.equal(checkCode(OTHER_SECRET, store, code), null);
  assert.equal(checkCode('', store, code), null, 'no secret set: no code is accepted');
  const last = code.at(-1)!;
  assert.equal(checkCode(SECRET, store, code.slice(0, -1) + (last === 'A' ? 'B' : 'A')), null, 'one wrong letter');
  assert.equal(checkCode(SECRET, store, ''), null);
  assert.equal(checkCode(SECRET, store, 'MF-HELLO'), null);
  assert.equal(formatCode(code), code);
  assert.notEqual(makeCode(SECRET, EXPANSION.id), makeCode(SECRET, EXPANSION.id), 'every code is different');
  assert.throws(() => makeCode('', EXPANSION.id));
});

test('a host who has bought nothing sees every pack, plays the free ones, and is refused the paid ones', () => {
  const { rooms, room, tv } = table();
  rooms.broadcast(room);
  assert.deepEqual(lastState(tv).store, { admin: false, freeView: false, owned: [], locked: PAID, codes: true });
  for (const id of PAID) {
    assert.match(rooms.setPack(room, id) ?? '', /Three Worlds Expansion/);
    assert.equal(room.pack, packs.defaultId);
  }
  for (const id of FREE) {
    assert.equal(rooms.setPack(room, id), null);
    assert.equal(room.pack, id);
  }
  // Even a room that somehow sits on a paid pack cannot deal a game there.
  room.pack = PAID[0];
  rooms.addBots(room, balance.minPlayers);
  assert.match(rooms.start(room) ?? '', /needs the expansion/);
  assert.equal(room.game, null);
  stop(room);
});

test('a genuine code unlocks the expansion for the room; a wrong one does not', () => {
  const { rooms, room, tv } = table();
  assert.ok(rooms.redeem(room, 'MF-AAAA-BBBB-CCCC-DDDD-EEEE').error);
  assert.deepEqual(rooms.locked(room), PAID);
  assert.deepEqual(rooms.redeem(room, makeCode(SECRET, EXPANSION.id)), { expansion: EXPANSION.id });
  assert.deepEqual(lastState(tv).store.locked, []);
  for (const id of PAID) assert.equal(rooms.setPack(room, id), null);
  rooms.addBots(room, balance.minPlayers);
  assert.equal(rooms.start(room), null);
  stop(room);
});

test('a returning host gets the expansion back from the codes their browser kept', () => {
  const { rooms, room } = table();
  rooms.restore(room, ['rubbish', makeCode(OTHER_SECRET, EXPANSION.id), makeCode(SECRET, EXPANSION.id)]);
  assert.deepEqual(rooms.locked(room), []);
});

test('phones are never sent the store: guests just play what the host picked', () => {
  const { rooms, room } = table();
  const phone = socket();
  rooms.join(room, 'Guest', undefined, phone);
  rooms.broadcast(room);
  assert.equal(lastState(phone).store, undefined);
});

test('the admin has every pack, and can switch to the free player view and back', () => {
  const { rooms, room, tv } = table();
  assert.match(rooms.setFreeView(room, true) ?? '', /admin/);
  rooms.grantAdmin(room);
  assert.deepEqual(lastState(tv).store, { admin: true, freeView: false, owned: [], locked: [], codes: true });
  assert.equal(rooms.setPack(room, PAID[1]), null);
  // Switching to the free view while on a paid pack puts the room back on the free default.
  assert.equal(rooms.setFreeView(room, true), null);
  assert.equal(room.pack, packs.defaultId);
  assert.deepEqual(lastState(tv).store.locked, PAID);
  assert.ok(rooms.setPack(room, PAID[1]));
  // A code works in the free view exactly as it would for a player.
  rooms.redeem(room, makeCode(SECRET, EXPANSION.id));
  assert.deepEqual(rooms.locked(room), []);
  room.owned.clear();
  assert.equal(rooms.setFreeView(room, false), null);
  assert.deepEqual(rooms.locked(room), []);
  assert.equal(rooms.setPack(room, PAID[1]), null);
  rooms.addBots(room, balance.minPlayers);
  assert.equal(rooms.start(room), null);
  assert.match(rooms.setFreeView(room, true) ?? '', /lobby/);
  stop(room);
});

test('a room manager given no store keeps every pack free', () => {
  const rooms = new RoomManager(balance, packs);
  const room = rooms.createRoom(socket());
  for (const id of PAID) assert.equal(rooms.setPack(room, id), null);
});

test('who counts as the admin', () => {
  const KEY = 'owner-key';
  // No ADMIN_KEY set: only a browser on the server's own computer, reached directly.
  assert.equal(isAdmin({ adminKey: '', remoteAddress: '127.0.0.1', forwarded: false }), true);
  assert.equal(isAdmin({ adminKey: '', remoteAddress: '::1', forwarded: false }), true);
  assert.equal(isAdmin({ adminKey: '', remoteAddress: '::ffff:127.0.0.1', forwarded: false }), true);
  assert.equal(isAdmin({ adminKey: '', remoteAddress: '192.168.1.20', forwarded: false }), false, 'another device on the Wi-Fi');
  assert.equal(isAdmin({ adminKey: '', remoteAddress: '127.0.0.1', forwarded: true }), false, 'a visitor behind a proxy on the same machine');
  assert.equal(isAdmin({ adminKey: '', given: 'anything', remoteAddress: '10.0.0.5', forwarded: true }), false);
  // ADMIN_KEY set: the key and nothing else, even on the same computer.
  assert.equal(isAdmin({ adminKey: KEY, given: KEY, remoteAddress: '10.0.0.5', forwarded: true }), true);
  assert.equal(isAdmin({ adminKey: KEY, given: 'wrong-key', remoteAddress: '127.0.0.1', forwarded: false }), false);
  assert.equal(isAdmin({ adminKey: KEY, remoteAddress: '127.0.0.1', forwarded: false }), false);
});

/** One screen talking to the real server. */
function screen(port: number): Promise<{ send: (m: object) => void; next: (pred: (m: any) => boolean) => Promise<any>; close: () => void }> {
  const WAIT_MS = 10_000;
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${port}/ws`);
    const seen: any[] = [];
    const waiters: { pred: (m: any) => boolean; res: (m: any) => void }[] = [];
    ws.on('message', (d) => {
      const m = JSON.parse(String(d));
      seen.push(m);
      for (const w of waiters.splice(0)) (w.pred(m) ? w.res(m) : waiters.push(w));
    });
    ws.on('error', reject);
    ws.on('open', () =>
      resolve({
        send: (m) => ws.send(JSON.stringify(m)),
        next: (pred) =>
          new Promise((res, rej) => {
            const timer = setTimeout(() => rej(new Error(`no message within ${WAIT_MS} ms matching ${pred}; saw ${JSON.stringify(seen.slice(-3)).slice(0, 600)}`)), WAIT_MS);
            waiters.push({ pred, res: (m) => (clearTimeout(timer), res(m)) });
          }),
        close: () => ws.close(),
      }),
    );
  });
}

test('over the network on a hosted copy: players are locked out, a code unlocks, the owner key opens everything', { timeout: 60_000 }, async () => {
  const KEY = 'owner-key';
  const srv = await startServer(root, 20_000, { ADMIN_KEY: KEY, CODE_SECRET: SECRET });
  try {
    // A player's TV: no key. Locked packs are refused, and so is the playtest desk.
    const tv = await screen(srv.port);
    tv.send({ t: 'host' });
    const hosted = await tv.next((m) => m.t === 'hosted');
    const first = await tv.next((m) => m.t === 'state');
    assert.equal(first.store.admin, false);
    assert.deepEqual(first.store.locked, PAID);
    tv.send({ t: 'pack', pack: PAID[0] });
    assert.match((await tv.next((m) => m.t === 'error')).message, /Unlock it to play/);
    tv.send({ t: 'freeView', on: false });
    assert.match((await tv.next((m) => m.t === 'error')).message, /admin/);
    tv.send({ t: 'fixRole', id: 'x', role: 'spy' });
    assert.match((await tv.next((m) => m.t === 'error')).message, /admin/);
    const desk = await screen(srv.port);
    desk.send({ t: 'host', desk: true, code: hosted.code, hostToken: hosted.hostToken });
    assert.match((await desk.next((m) => m.t === 'error')).message, /admin/);
    desk.close();

    // A wrong code, then the real one.
    tv.send({ t: 'redeem', code: 'MF-AAAA-BBBB-CCCC-DDDD-EEEE' });
    assert.ok((await tv.next((m) => m.t === 'redeemed')).error);
    const code = makeCode(SECRET, EXPANSION.id);
    tv.send({ t: 'redeem', code });
    const [ok, open] = await Promise.all([tv.next((m) => m.t === 'redeemed'), tv.next((m) => m.t === 'state' && m.store.locked.length === 0)]);
    assert.equal(ok.expansion, EXPANSION.id);
    assert.deepEqual(open.store.owned, [EXPANSION.id]);
    tv.send({ t: 'pack', pack: PAID[0] });
    await tv.next((m) => m.t === 'state' && m.pack === PAID[0]);
    tv.close();

    // The same browser next week: a new room, the saved code sent along.
    const back = await screen(srv.port);
    back.send({ t: 'host', codes: [code] });
    assert.deepEqual((await back.next((m) => m.t === 'state')).store.locked, []);
    back.close();

    // Guessing is cut off after a handful of misses.
    const guesser = await screen(srv.port);
    guesser.send({ t: 'host' });
    await guesser.next((m) => m.t === 'state');
    let refused = '';
    for (let i = 0; i < 8 && !/Too many/.test(refused); i++) {
      guesser.send({ t: 'redeem', code: 'MF-AAAA-BBBB-CCCC-DDDD-EEEE' });
      refused = (await guesser.next((m) => m.t === 'redeemed')).error;
    }
    assert.match(refused, /Too many/);
    guesser.send({ t: 'redeem', code });
    assert.match((await guesser.next((m) => m.t === 'redeemed')).error, /Too many/, 'even a real code waits once the limit is hit');
    guesser.close();

    // The owner: the key opens every pack, the free view switch and the desk.
    const boss = await screen(srv.port);
    boss.send({ t: 'host', adminKey: KEY });
    const mine = await boss.next((m) => m.t === 'hosted');
    const st = await boss.next((m) => m.t === 'state');
    assert.equal(st.store.admin, true);
    assert.deepEqual(st.store.locked, []);
    boss.send({ t: 'freeView', on: true });
    assert.deepEqual((await boss.next((m) => m.t === 'state' && m.store.freeView)).store.locked, PAID);
    const myDesk = await screen(srv.port);
    myDesk.send({ t: 'host', desk: true, code: mine.code, hostToken: mine.hostToken });
    assert.ok((await myDesk.next((m) => m.t === 'state')).desk, 'the desk link works on the admin room without retyping the key');
    myDesk.close();
    boss.close();
  } finally {
    srv.stop();
  }
});
