/**
 * The front page (public/index.html, design/landing-page.md) and what the server needs for its trailer.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { byteRange } from '../src/server/http.ts';
import { startServer } from './server-harness.ts';

const FILE_SIZE = 1000;
const PACK_IDS = ['mafia-classic', 'corporate-hell', 'wizard-world', 'deep-space', 'yakuza'];

test('landing_byte_range_reads_the_usual_forms', () => {
  assert.deepEqual(byteRange('bytes=0-1', FILE_SIZE), { start: 0, end: 1 });
  assert.deepEqual(byteRange('bytes=200-', FILE_SIZE), { start: 200, end: FILE_SIZE - 1 });
  assert.deepEqual(byteRange('bytes=-100', FILE_SIZE), { start: FILE_SIZE - 100, end: FILE_SIZE - 1 });
  assert.deepEqual(byteRange('bytes=900-5000', FILE_SIZE), { start: 900, end: FILE_SIZE - 1 });
});

test('landing_byte_range_falls_back_or_refuses', () => {
  assert.equal(byteRange(undefined, FILE_SIZE), null);
  assert.equal(byteRange('bytes=0-1,5-9', FILE_SIZE), null);
  assert.equal(byteRange('lines=1-2', FILE_SIZE), null);
  assert.equal(byteRange('bytes=5-2', FILE_SIZE), null);
  assert.equal(byteRange(`bytes=${FILE_SIZE}-`, FILE_SIZE), 'unsatisfiable');
  assert.equal(byteRange('bytes=-0', FILE_SIZE), 'unsatisfiable');
});

test('landing_page_has_host_join_trailer_and_age_notice', () => {
  const html = readFileSync('public/index.html', 'utf8');
  assert.match(html, /href="\/tv"[^>]*>Host a game/);
  assert.match(html, /href="\/play"[^>]*>Join/);
  assert.match(html, /id="how"/);
  assert.match(html, /id="trailer-slot"/);
  assert.match(html, /ages 13 and up/i);
  assert.doesNotMatch(html, /18\+/);
});

test('landing_page_shows_every_pack_and_its_art_exists', () => {
  const html = readFileSync('public/index.html', 'utf8');
  for (const id of PACK_IDS) {
    const pack = JSON.parse(readFileSync(`data/packs/${id}/pack.json`, 'utf8')) as { name: string; tagline: string };
    assert.ok(html.includes(`<h3>${pack.name}</h3>`), `${id}: name on the page`);
  }
  for (const m of html.matchAll(/(?:src|data-src)="(\/packs\/[^"]+)"/g)) assert.ok(existsSync(`public${m[1]}`), `${m[1]} exists`);
});

test('landing_server_serves_the_page_and_part_of_a_file', async () => {
  const srv = await startServer();
  try {
    const base = `http://localhost:${srv.port}`;
    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Host a game/);

    const whole = await fetch(`${base}/landing.css`);
    const size = Number(whole.headers.get('content-length'));
    assert.equal((await whole.arrayBuffer()).byteLength, size);

    const part = await fetch(`${base}/landing.css`, { headers: { range: 'bytes=0-9' } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-range'), `bytes 0-9/${size}`);
    assert.equal((await part.arrayBuffer()).byteLength, 10);

    const beyond = await fetch(`${base}/landing.css`, { headers: { range: `bytes=${size}-` } });
    assert.equal(beyond.status, 416);
    await beyond.arrayBuffer();

    const slot = (await (await fetch(`${base}/trailer/trailer.json`)).json()) as { video: string };
    if (slot.video) assert.equal((await fetch(`${base}${slot.video}`, { method: 'HEAD' })).status, 200, 'the trailer named in trailer.json exists');
  } finally {
    srv.stop();
  }
});
