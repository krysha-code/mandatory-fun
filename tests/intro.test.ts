/** The animated story intro: a game opens with a chapter of a story, and the story continues across replays. Design: design/intro.md. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { WebSocket } from 'ws';
import balanceJson from '../data/balance.json' with { type: 'json' };
import type { BalanceData } from '../src/engine/game.ts';
import { loadPacks } from '../src/server/packs.ts';
import { chapterFor, RoomManager, type Room } from '../src/server/rooms.ts';
import { spokenLines } from '../tools/gen-voice.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const packs = loadPacks(ROOT);
const balance = balanceJson as unknown as BalanceData;
const CAP = balance.replay!.maxInARow;

function fakeSocket(): WebSocket & { last: () => any } {
  let last: any = null;
  return { readyState: 1, send: (raw: string) => void (last = JSON.parse(raw)), last: () => last } as unknown as WebSocket & { last: () => any };
}

function lobby(b: BalanceData = balance) {
  const mgr = new RoomManager(b, packs);
  const host = fakeSocket();
  const room = mgr.createRoom(host);
  mgr.addBots(room, balance.minPlayers);
  return { mgr, room, host };
}

/** Skips to the end of the running game (the first skip ends the intro). */
function playOut(mgr: RoomManager, room: Room): void {
  for (let i = 0; i < 400 && room.game!.phase !== 'ended'; i++) mgr.skip(room);
  assert.equal(room.game!.phase, 'ended');
}

const stop = (room: Room) => room.timer && clearTimeout(room.timer);

test('a game opens with the story intro, and nobody can act until it ends', () => {
  const { mgr, room, host } = lobby();
  assert.equal(mgr.start(room), null);
  const s = host.last();
  assert.equal(s.intro, true);
  assert.equal(s.story.chapter, 0);
  assert.equal(s.story.after, null);
  assert.equal(s.game.phase, 'night');
  assert.match(mgr.act(room, room.seats[0], { type: 'survey', answer: 'x' }) ?? '', /story/);
  // The server keeps its own clock on the intro, so it ends even if the TV never reports back.
  assert.ok(s.deadline > Date.now() && s.deadline <= Date.now() + balance.intro!.maxSeconds * 1000 + 50);
  stop(room);
});

test('the intro ends when the TV has told the story, and only for the game it belongs to', () => {
  const { mgr, room, host } = lobby();
  mgr.start(room);
  mgr.narrated(room, 'intro', room.gamesPlayed + 1);
  assert.equal(host.last().intro, true, 'a report for another game is ignored');
  mgr.narrated(room, 'intro', room.gamesPlayed);
  assert.equal(host.last().intro, false);
  assert.equal(host.last().game.phase, 'night');
  assert.ok(host.last().picks.orientation !== undefined, 'night one is cued once the intro is over');
  stop(room);
});

test('the host can skip the intro, and skipping it does not skip the first night', () => {
  const { mgr, room, host } = lobby();
  mgr.start(room);
  mgr.skip(room);
  assert.equal(host.last().intro, false);
  assert.equal(host.last().game.phase, 'night');
  assert.equal(host.last().game.day, 1);
  stop(room);
});

test('ending the game during the intro returns to the lobby with no intro left behind', () => {
  const { mgr, room, host } = lobby();
  mgr.start(room);
  mgr.rematch(room);
  assert.equal(host.last().intro, false);
  assert.equal(host.last().game, null);
  assert.equal(host.last().story, null);
  assert.equal(room.timer, null);
});

test('play again continues the same story, chapter by chapter, and says who won last time', () => {
  const { mgr, room, host } = lobby();
  mgr.start(room);
  const first = host.last().story;
  const seen = [first.chapter];
  for (let i = 0; i < CAP; i++) {
    playOut(mgr, room);
    const winner = room.game!.winner;
    assert.equal(mgr.playAgain(room), null);
    const s = host.last();
    assert.equal(s.intro, true);
    assert.equal(s.story.story, first.story, 'same story for the whole run');
    assert.equal(s.story.after, winner);
    assert.ok(s.picks[winner === 'spies' ? 'storyAfterSpies' : 'storyAfterEmployees'] !== undefined, 'the look-back line is dealt');
    seen.push(s.story.chapter);
  }
  assert.deepEqual(seen, [0, 1, 2, 3], 'four games tell four chapters in order');
  // A replay that opened with a chapter does not also get the old "back again" line on night one.
  mgr.skip(room);
  assert.equal(host.last().picks.lastRound, undefined);
  assert.equal(host.last().picks.replay, undefined);
  stop(room);
});

test('a new run from the lobby starts a different story at chapter one', () => {
  const { mgr, room, host } = lobby();
  mgr.start(room);
  const first = host.last().story.story;
  playOut(mgr, room);
  mgr.rematch(room);
  mgr.addBots(room, balance.minPlayers);
  mgr.start(room);
  assert.equal(host.last().story.chapter, 0);
  assert.equal(host.last().story.after, null);
  assert.notEqual(host.last().story.story, first);
  stop(room);
});

test('with intros switched off a game starts straight at night one, with the replay line', () => {
  const off = { ...balanceJson, intro: { enabled: false, maxSeconds: 75 } } as unknown as BalanceData;
  const { mgr, room, host } = lobby(off);
  mgr.start(room);
  assert.equal(host.last().intro, false);
  assert.equal(host.last().story, null);
  playOut(mgr, room);
  mgr.playAgain(room);
  assert.ok(host.last().picks.replay !== undefined);
  stop(room);
});

test('chapters: the last game before the cap gets the finale, and nothing reaches it early', () => {
  assert.deepEqual([0, 1, 2, 3].map((s) => chapterFor(s, 3, 4)), [0, 1, 2, 3]);
  assert.deepEqual([0, 1].map((s) => chapterFor(s, 1, 4)), [0, 3], 'a short run jumps to the finale');
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((s) => chapterFor(s, 5, 4)), [0, 1, 2, 2, 2, 3], 'a long run holds before the finale');
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((s) => chapterFor(s, 0, 4)), [0, 1, 2, 3, 0, 1], 'no cap: the story loops');
  assert.equal(chapterFor(2, 3, 1), 0);
});

for (const id of packs.packs.keys()) {
  test(`${id}: every story has art, words and a recorded clip for every line`, () => {
    const dir = `${ROOT}data/packs/${id}`;
    const narr = JSON.parse(readFileSync(`${dir}/narration.json`, 'utf8'));
    const pack = JSON.parse(readFileSync(`${dir}/pack.json`, 'utf8'));
    const manifest = JSON.parse(readFileSync(`${ROOT}public/packs/${id}/audio/manifest.json`, 'utf8'));
    assert.ok(narr.stories.length >= 2, 'at least two stories, so two runs in a row differ');
    assert.equal(new Set(narr.stories.map((s: any) => s.id)).size, narr.stories.length);
    for (const s of narr.stories) {
      assert.ok(s.title && s.chapters.length === CAP + 1, `${s.id}: one chapter per game of a full run`);
      // Chapter lines map onto the film: at least an opening shot, the roll call and the title card.
      for (const c of s.chapters) assert.ok(c.title && c.lines.length >= 3 && c.lines.every((l: string) => l && !l.includes('{')), `${s.id}: ${c.title}`);
    }
    for (const key of ['storyAfterSpies', 'storyAfterEmployees']) assert.ok(narr[key]?.length >= 2, key);
    const clips = spokenLines(narr).filter(([c]) => c.startsWith('story'));
    assert.equal(clips.filter(([c]) => c.startsWith('story-')).length, narr.stories.reduce((n: number, s: any) => n + s.chapters.reduce((m: number, c: any) => m + c.lines.length, 0), 0));
    for (const [clip] of clips) assert.ok(manifest[clip], `${clip} is recorded`);
    for (const shot of pack.intro.shots) assert.ok(readFileSync(`${ROOT}public/packs/${id}/art/${shot.art}.webp`).length > 1000, shot.art);
    for (const k of ['introKicker', 'introChapter', 'introCastTitle', 'introSkip', 'phoneIntroTitle', 'phoneIntro']) assert.ok(pack.ui[k], k);
    assert.deepEqual(packs.packs.get(id)!.storyChapters, narr.stories.map((s: any) => s.chapters.length));
  });
}
