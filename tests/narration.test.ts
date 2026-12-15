/** Spoken guidance: the narrator paces the story scenes, and every character has their own name clips. */
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import type { WebSocket } from 'ws';
import balanceJson from '../data/balance.json' with { type: 'json' };
import type { BalanceData } from '../src/engine/game.ts';
import { ALL_ROLES } from '../src/engine/types.ts';
import { loadPacks } from '../src/server/packs.ts';
import { RoomManager } from '../src/server/rooms.ts';
import { spokenLines } from '../tools/gen-voice.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const packs = loadPacks(ROOT);
// These tests are about what follows the story intro, so it is switched off here; tests/intro.test.ts covers it.
const balance = { ...balanceJson, intro: { enabled: false, maxSeconds: 1 } } as unknown as BalanceData;
const read = (rel: string) => JSON.parse(readFileSync(`${ROOT}${rel}`, 'utf8'));

function fakeSocket(): WebSocket & { last: () => any } {
  let last: any = null;
  return { readyState: 1, send: (raw: string) => void (last = JSON.parse(raw)), last: () => last } as unknown as WebSocket & { last: () => any };
}

function started() {
  const mgr = new RoomManager(balance, packs);
  const host = fakeSocket();
  const room = mgr.createRoom(host);
  mgr.addBots(room, balance.minPlayers);
  assert.equal(mgr.start(room), null);
  return { mgr, room, host };
}

/** How-to lines a new player needs to hear; every pack must have them. */
const HOW_TO = ['howToJoin', 'lobbyReady', 'roles', 'nightHow', 'nightGo', 'nightNudge', 'ghostHow', 'discussHow', 'discussGo', 'discussWarn', 'voteHow', 'tieRevote', 'floorGo', 'leakAbstain', 'again', 'capReached', 'sideSpies', 'sideEmployees', 'sideNeutral'];
/** Lines recorded once per character. */
const CAST_KINDS = ['killed', 'out', 'leakFrom', 'name'];

for (const id of packs.packs.keys()) {
  const narr = read(`data/packs/${id}/narration.json`);
  const pack = read(`data/packs/${id}/pack.json`);

  test(`${id}: has spoken how-to-play lines for every step of the game`, () => {
    for (const key of HOW_TO) assert.ok(Array.isArray(narr[key]) && narr[key].length > 0, key);
    for (const role of ALL_ROLES) assert.ok(narr.reveal[role], `reveal line for ${role}`);
  });

  test(`${id}: every character has a recorded clip for each line that names a player`, () => {
    const clips = new Map(spokenLines(narr, pack));
    for (const kind of CAST_KINDS) {
      assert.match(narr.cast[kind], /\{name\}/, `cast.${kind} names the character`);
      pack.portraits.forEach((face: string, i: number) => {
        const clip = `cast-${kind}-${face}`;
        const spoken = pack.spokenNames?.[pack.botNames[i]] ?? pack.botNames[i];
        assert.ok(clips.get(clip)?.includes(spoken), `${clip} says ${spoken}`);
        assert.ok(existsSync(`${ROOT}public/packs/${id}/audio/${clip}.mp3`), `${clip} is recorded`);
      });
    }
  });
}

test('the morning scene ends when the TV reports the narrator has finished, not on a fixed clock', () => {
  const { mgr, room } = started();
  mgr.skip(room);
  assert.equal(room.game!.phase, 'morning');
  const full = room.deadline!;
  assert.ok(full - Date.now() > 20_000, 'the fixed clock is only an upper limit');
  mgr.narrated(room, 'results', room.game!.day);
  mgr.narrated(room, 'morning', room.game!.day + 1);
  assert.equal(room.deadline, full, 'a report about another scene is ignored');
  mgr.narrated(room, 'morning', room.game!.day);
  assert.ok(room.deadline! - Date.now() < 3_000, 'the next phase is about to start');
  if (room.timer) clearTimeout(room.timer);
});

test('scenes where players act cannot be ended by the narrator', () => {
  const { mgr, room } = started();
  assert.equal(room.game!.phase, 'night');
  const before = room.deadline;
  mgr.narrated(room, 'night', room.game!.day);
  assert.equal(room.deadline, before);
  if (room.timer) clearTimeout(room.timer);
});

test('night one is longer than later nights, so the how-to-play fits', () => {
  // One person is seated, so the night does not end early the moment the test bots have acted.
  const mgr = new RoomManager(balance, packs);
  const room = mgr.createRoom(fakeSocket());
  mgr.join(room, 'Kris', undefined, fakeSocket());
  mgr.addBots(room, balance.minPlayers - 1);
  assert.equal(mgr.start(room), null);
  try {
    assert.ok(room.deadline! - Date.now() > balance.timers.nightSeconds * 1000, 'first night runs longer');
    for (let i = 0; i < 40 && room.game!.day < 2 && room.game!.phase !== 'ended'; i++) mgr.skip(room);
    if (room.game!.phase === 'night') assert.ok(room.deadline! - Date.now() <= balance.timers.nightSeconds * 1000, 'later nights use the normal clock');
  } finally {
    if (room.timer) clearTimeout(room.timer);
  }
});

test('the server deals a version of every how-to line the TV speaks', () => {
  const { room, host } = started();
  const picks = host.last().picks as Record<string, number>;
  for (const key of ['orientation', 'roles', 'nightHow', 'nightGo', 'nightNudge']) assert.ok(key in picks, key);
  if (room.timer) clearTimeout(room.timer);
});
