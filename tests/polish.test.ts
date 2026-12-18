/**
 * The polish layer (design/polish.md): the helpers that decide when something on screen counts as new
 * (src/client/motion.ts), the browser caching the server allows, and the files the pages need for it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { entering, newcomers, previous } from '../src/client/motion.ts';
import { onEnter } from '../src/client/common.ts';
import { cacheControl, fileTag } from '../src/server/http.ts';
import { startServer } from './server-harness.ts';

/** How long an entrance lasts in these tests, in milliseconds. */
const ENTRANCE_MS = 500;
const PART_WAY_MS = 200;
const PACK_IDS = ['mafia-classic', 'corporate-hell', 'wizard-world', 'deep-space', 'yakuza'];

/** A clock the test moves by hand, so nothing depends on real time. */
function handClock(): { now: () => number; advance: (ms: number) => void } {
  let t = 1000;
  return { now: () => t, advance: (ms) => (t += ms) };
}

test('polish_entrance_starts_on_a_new_key_and_carries_on_across_redraws', () => {
  const clock = handClock();
  assert.equal(entering('t-stage', 'night:1', ENTRANCE_MS, clock.now), 0, 'first draw of a scene starts the entrance');
  clock.advance(PART_WAY_MS);
  assert.equal(entering('t-stage', 'night:1', ENTRANCE_MS, clock.now), PART_WAY_MS, 'a redraw mid-entrance carries on from where it was');
  clock.advance(ENTRANCE_MS);
  assert.equal(entering('t-stage', 'night:1', ENTRANCE_MS, clock.now), null, 'once played, a redraw does not replay it');
  assert.equal(entering('t-stage', 'morning:1', ENTRANCE_MS, clock.now), 0, 'the next scene makes its own entrance');
});

test('polish_newcomers_marks_only_who_arrived_since_the_last_draw', () => {
  const clock = handClock();
  assert.equal(newcomers('t-seats', 'ROOM', ['a', 'b'], ENTRANCE_MS, clock.now).size, 0, 'a first draw (page load) marks nobody');
  clock.advance(PART_WAY_MS);
  const joined = newcomers('t-seats', 'ROOM', ['a', 'b', 'c'], ENTRANCE_MS, clock.now);
  assert.deepEqual([...joined.keys()], ['c']);
  clock.advance(PART_WAY_MS);
  assert.equal(newcomers('t-seats', 'ROOM', ['a', 'b', 'c'], ENTRANCE_MS, clock.now).get('c'), PART_WAY_MS, 'a redraw mid-entrance carries on');
  clock.advance(ENTRANCE_MS);
  assert.equal(newcomers('t-seats', 'ROOM', ['a', 'b', 'c'], ENTRANCE_MS, clock.now).size, 0);
});

test('polish_newcomers_forgets_who_left_and_starts_over_in_a_new_scope', () => {
  const clock = handClock();
  newcomers('t-left', 'ROOM', ['a', 'b'], ENTRANCE_MS, clock.now);
  newcomers('t-left', 'ROOM', ['a'], ENTRANCE_MS, clock.now);
  clock.advance(ENTRANCE_MS * 2);
  assert.deepEqual([...newcomers('t-left', 'ROOM', ['a', 'b'], ENTRANCE_MS, clock.now).keys()], ['b'], 'someone who left and came back arrives again');
  assert.equal(newcomers('t-left', 'OTHER', ['a', 'b', 'z'], ENTRANCE_MS, clock.now).size, 0, 'a new room is a first draw');
});

test('polish_previous_gives_the_last_value_so_a_bar_can_glide', () => {
  const HALF = 50;
  const FULL = 100;
  assert.equal(previous('t-bar', 'night:1', HALF), HALF, 'the first draw has nowhere to glide from');
  assert.equal(previous('t-bar', 'night:1', FULL), HALF);
  assert.equal(previous('t-bar', 'vote:1', 0), 0, 'a new phase starts from its own value');
});

test('polish_art_audio_and_fonts_may_be_cached_pages_and_code_may_not', () => {
  for (const ext of ['.webp', '.mp3', '.woff2', '.mp4', '.jpg']) assert.match(cacheControl(ext), /max-age=\d+/, ext);
  for (const ext of ['.html', '.js', '.css', '.json']) assert.equal(cacheControl(ext), 'no-cache', ext);
});

test('polish_file_tag_changes_when_the_file_changes', () => {
  const SIZE = 1234;
  const WRITTEN = 1_700_000_000_000;
  assert.equal(fileTag(SIZE, WRITTEN), fileTag(SIZE, WRITTEN));
  assert.notEqual(fileTag(SIZE, WRITTEN), fileTag(SIZE + 1, WRITTEN));
  assert.notEqual(fileTag(SIZE, WRITTEN), fileTag(SIZE, WRITTEN + 1));
});

test('polish_server_answers_not_modified_for_a_file_the_browser_already_has', async () => {
  const srv = await startServer();
  try {
    const url = `http://127.0.0.1:${srv.port}/packs/mafia-classic/art/bg-lobby.webp`;
    const first = await fetch(url);
    await first.arrayBuffer();
    assert.equal(first.status, 200);
    const tag = first.headers.get('etag');
    assert.ok(tag, 'the file is sent with a fingerprint');
    assert.match(first.headers.get('cache-control') ?? '', /max-age/);
    const again = await fetch(url, { headers: { 'if-none-match': tag! } });
    assert.equal(again.status, 304);
    assert.equal((await again.arrayBuffer()).byteLength, 0);
    const stale = await fetch(url, { headers: { 'if-none-match': '"something-else"' } });
    await stale.arrayBuffer();
    assert.equal(stale.status, 200);
    const font = await fetch(`http://127.0.0.1:${srv.port}/fonts/almendra-latin-700-normal.woff2`);
    await font.arrayBuffer();
    assert.equal(font.headers.get('content-type'), 'font/woff2');
  } finally {
    srv.stop();
  }
});

test('polish_stylesheet_is_on_both_screens_and_its_fonts_exist', () => {
  for (const page of ['tv', 'play']) assert.match(readFileSync(`public/${page}.html`, 'utf8'), /href="\/polish\.css"/, page);
  const css = readFileSync('public/polish.css', 'utf8');
  const fonts = [...css.matchAll(/url\((\/fonts\/[^)]+)\)/g)].map((m) => m[1]);
  assert.ok(fonts.length > 0);
  for (const f of fonts) assert.ok(existsSync(`public${f}`), `${f} exists`);
  assert.match(css, /prefers-reduced-motion: reduce/, 'people who ask for less motion get it');
});

test('polish_every_pack_night_colour_on_the_phone_is_covered', () => {
  const css = readFileSync('public/polish.css', 'utf8');
  // Corporate Hell uses the default night colours; every other pack sets its own.
  for (const id of PACK_IDS.filter((p) => p !== 'corporate-hell')) assert.ok(css.includes(`body.phone-page[data-pack="${id}"]`), id);
});

test('polish_phone_markup_never_borrows_the_tv_page_root_class', () => {
  // The phone's "watch the TV" icon once carried class "tv", the TV page's root class, and was laid
  // out as a full TV screen: a screen-high empty panel with its text cut off.
  const src = readFileSync('src/client/play.ts', 'utf8');
  assert.doesNotMatch(src, /class="tv[" ]/);
});

/** A key press as a key handler sees it, counting how often the handler cancelled it. */
function keyPress(key: string): { key: string; preventDefault: () => void; cancelled: number } {
  const e = { key, cancelled: 0, preventDefault: () => void e.cancelled++ };
  return e;
}

test('polish_join_form_keys_let_typing_through_and_act_only_on_enter', () => {
  let ran = 0;
  const handler = onEnter(() => ran++);
  for (const key of ['A', 'k', '7', 'Backspace', 'Unidentified']) {
    const e = keyPress(key);
    // A handler set as el.onkeydown cancels the key when it returns false: that blocked typing in the Join form.
    assert.equal(handler(e), undefined, `"${key}" must not be cancelled by a returned value`);
    assert.equal(e.cancelled, 0, `"${key}" must reach the box`);
  }
  assert.equal(ran, 0, 'only Enter runs the action');
  const enter = keyPress('Enter');
  assert.equal(handler(enter), undefined);
  assert.equal(enter.cancelled, 1, 'Enter does not submit or add a line');
  assert.equal(ran, 1, 'Enter runs the action once');
});

test('polish_client_key_handlers_never_return_a_value', () => {
  // The shape that caused the bug: an on-event key handler whose body is a bare `&&` expression.
  for (const file of ['play', 'tv', 'admin']) {
    const src = readFileSync(`src/client/${file}.ts`, 'utf8');
    assert.doesNotMatch(src, /\.onkey(down|up|press)\s*=\s*\([^)]*\)\s*=>\s*[^{\s][^;]*&&/, `src/client/${file}.ts has a key handler that can return false`);
  }
});
