/** Theme packs: every pack must be complete, so switching packs can never leave a hole in the game. */
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import balance from '../data/balance.json' with { type: 'json' };
import { advance, createGame, submit, type BalanceData } from '../src/engine/game.ts';
import { DEFAULT_TEXT } from '../src/engine/text.ts';
import { ALL_ROLES } from '../src/engine/types.ts';
import { publicView } from '../src/engine/views.ts';
import { loadPacks } from '../src/server/packs.ts';
import { spokenLines, textHash } from '../tools/gen-voice.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const read = (rel: string) => JSON.parse(readFileSync(`${ROOT}${rel}`, 'utf8'));
const set = loadPacks(ROOT);
const ids = [...set.packs.keys()];
const REFERENCE = 'corporate-hell';
/** Words and narrator lines only a pack with its own rule switch needs (design/packs.md "Pack rules"). */
const OPTIONAL = new Set(['reviveTitle', 'reviveHelp', 'revivedNote', 'revived']);
const keys = (o: object) => Object.keys(o).filter((k) => !k.startsWith('_') && !OPTIONAL.has(k)).sort();

test('Mafia Classic is the default pack and Corporate Hell is still offered', () => {
  assert.equal(set.defaultId, 'mafia-classic');
  assert.ok(ids.includes(REFERENCE));
});

for (const id of ids) {
  const pack = read(`data/packs/${id}/pack.json`);
  const roles = read(`data/packs/${id}/roles.json`);
  const narr = read(`data/packs/${id}/narration.json`);

  test(`${id}: has every UI string, role and narration key the reference pack has`, () => {
    assert.equal(pack.id, id);
    assert.deepEqual(keys(pack.ui), keys(read(`data/packs/${REFERENCE}/pack.json`).ui));
    assert.deepEqual(keys(narr), keys(read(`data/packs/${REFERENCE}/narration.json`)));
    assert.deepEqual(keys(roles), [...ALL_ROLES].sort());
    assert.deepEqual(keys(pack.factions), ['employees', 'neutral', 'spies']);
    for (const list of Object.values(narr)) if (Array.isArray(list)) assert.ok(list.length > 0);
    assert.equal(narr.survey.length, narr.surveyAnswers.length);
  });

  test(`${id}: has a full cast of unique characters, one per seat, with names that fit a seat`, () => {
    // A pack may seat more than the shared limit (pack.json `players`); it then needs a character for every seat.
    const seats = pack.players?.maxPlayers ?? balance.maxPlayers;
    assert.equal(pack.portraits.length, seats);
    assert.equal(new Set(pack.botNames).size, seats);
    assert.equal(new Set(pack.portraits).size, seats);
    for (const n of pack.botNames) assert.ok(n.length <= 18, n);
  });

  test(`${id}: only re-words engine text the engine actually has`, () => {
    for (const k of Object.keys(pack.engineText ?? {})) assert.ok(k in DEFAULT_TEXT, k);
  });

  test(`${id}: every piece of art, narrator clip and music track it names is on disk`, () => {
    const a = pack.art;
    // night, morning, day and votedOut may list several interchangeable versions.
    const art = [a.title, a.lobby, ...[a.night, a.morning, a.day, a.votedOut].flat(), a.spiesWin, a.employeesWin, ...a.deaths, ...pack.portraits.map((p: string) => `portrait-${p}`)];
    for (const name of art) assert.ok(existsSync(`${ROOT}public/packs/${id}/art/${name}.webp`), `art ${name}`);
    const manifest = read(`public/packs/${id}/audio/manifest.json`);
    for (const [clip, text] of spokenLines(narr, pack)) {
      assert.ok(existsSync(`${ROOT}public/packs/${id}/audio/${clip}.mp3`), `clip ${clip}`);
      assert.equal(manifest[clip], textHash(text), `clip ${clip} was recorded from an older line`);
    }
    for (const track of Object.values(pack.music)) assert.ok(existsSync(`${ROOT}public/packs/${id}/audio/${track}.mp3`), `music ${track}`);
  });
}

test('a pack re-words notes, log and awards without changing who gets which role', () => {
  const roster = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
  const B = balance as unknown as BalanceData;
  const plain = createGame(roster, { seed: 7, balance: B });
  const themed = createGame(roster, { seed: 7, balance: B, text: set.packs.get('mafia-classic')!.engineText });
  assert.deepEqual(themed.players.map((p) => p.role), plain.players.map((p) => p.role));
  const mafioso = themed.players.find((p) => p.role === 'spy' || p.role === 'blackmailer')!;
  assert.match(themed.notes[mafioso.id][0].text, /Family/);
  assert.doesNotMatch(JSON.stringify(themed.log), /Spies|Orientation/);
  // Vote every Family member out, then check the ending is told in the pack's words.
  for (let guard = 0; themed.phase !== 'ended' && guard < 60; guard++) {
    if (themed.phase === 'vote') {
      const target = themed.players.find((p) => p.alive && (p.role === 'spy' || p.role === 'blackmailer'))!;
      for (const p of themed.players.filter((x) => x.alive && x.id !== target.id)) submit(themed, p.id, { type: 'vote', target: target.id });
    }
    advance(themed);
  }
  const end = publicView(themed);
  assert.equal(end.winner, 'employees');
  assert.ok(end.endLog!.some((l) => /run out of town/.test(l)));
  assert.ok(end.endLog!.at(-1)!.includes('The neighborhood wins.'));
});

test('every cast member named in characterDeaths has a death scene on disk', () => {
  for (const id of ids) {
    const pack = read(`data/packs/${id}/pack.json`);
    for (const name of pack.art.characterDeaths ?? []) {
      assert.ok(pack.portraits.includes(name), `${id}: ${name} is not in the cast`);
      assert.ok(existsSync(`${ROOT}public/packs/${id}/art/death-${name}.webp`), `${id}: death-${name}`);
    }
  }
});

test('a pack that aims its lobby banner gives a plain "x% y%" focus point', () => {
  for (const id of ids) {
    const focus = read(`data/packs/${id}/pack.json`).art.titleFocus;
    if (focus !== undefined) assert.match(focus, /^\d{1,3}% \d{1,3}%$/, `${id}: art.titleFocus`);
  }
});

test('narrator variants are shuffled per game and do not repeat until a list is used up', async () => {
  const { variant } = await import('../src/client/common.ts');
  const LEN = 8;
  const run = (salt: string) => Array.from({ length: LEN }, (_, day) => variant('night', LEN, salt, day));
  const a = run('ABCD:1');
  assert.equal(new Set(a).size, LEN);
  assert.deepEqual(a, run('ABCD:1'));
  assert.notDeepEqual(a, run('ABCD:2'));
});
