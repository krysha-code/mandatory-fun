// UAT driver: plays whole games of Mandatory Fun through the real TV and phone pages in headless
// Chromium, with robot players that tap whatever their phone shows, and "bad Wi-Fi" events.
// Each phone reaches the server through its own small TCP proxy, so one phone's connection can be
// frozen (phone asleep / Wi-Fi dropped: nothing gets through, nothing is closed) or cut.
//
// Usage: node uat.mjs [--port 3111] [--players 8] [--pack mafia-classic] [--games 2]
//                     [--chaos sleep,reload,lost,late,tvreload,leave] [--out dir] [--discuss 6]
import { createRequire } from 'node:module';
import net from 'node:net';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const pwRoot = process.env.PW_ROOT ?? '/opt/node22/lib/node_modules';
const { chromium } = createRequire(pwRoot + '/')('playwright');
let WS;
WS = createRequire((process.env.MF_ROOT ?? process.cwd()) + '/')('ws');

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const PORT = Number(arg('port', 3111));
const N = Number(arg('players', 8));
const PACK = arg('pack', 'mafia-classic');
const GAMES = Number(arg('games', 1));
const CHAOS = new Set(String(arg('chaos', '')).split(',').filter(Boolean));
const OUT = arg('out', `out/${PACK}-${N}`);
const DISCUSS = Number(arg('discuss', 6));
const SHOTS = arg('shots', '1') === '1';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t00 = Date.now();
const stamp = () => ((Date.now() - t00) / 1000).toFixed(1).padStart(6);
const findings = [];
const log = (...a) => console.log(stamp(), ...a);
const flag = (what, detail = '') => { findings.push({ at: stamp().trim(), what, detail }); console.log(stamp(), '!! ', what, detail); };

// ---- per-phone TCP proxy -------------------------------------------------------------------
function makeProxy() {
  const conns = new Set();
  const p = { mode: 'ok', port: 0, conns };
  const srv = net.createServer((c) => {
    if (p.mode !== 'ok') { p.mode === 'frozen' ? conns.add({ c, u: null }) : c.destroy(); return; }
    const u = net.connect(PORT, '127.0.0.1');
    const pair = { c, u };
    conns.add(pair);
    c.on('data', (d) => { if (p.mode === 'ok' && !pair.dead) u.write(d); });
    u.on('data', (d) => { if (p.mode === 'ok' && !pair.dead) c.write(d); });
    const end = () => { conns.delete(pair); c.destroy(); u.destroy(); };
    c.on('close', end); u.on('close', end); c.on('error', end); u.on('error', end);
  });
  return new Promise((res) => srv.listen(0, '127.0.0.1', () => { p.port = srv.address().port; res(p); }));
}
/** Phone asleep or out of Wi-Fi range: packets vanish, sockets stay "open" on both ends. */
const freeze = (p) => { p.mode = 'frozen'; for (const x of p.conns) x.dead = true; };
/** Back in range: old connections stay dead (as after a real sleep), new ones work. */
const thaw = (p) => { p.mode = 'ok'; };
const cut = (p) => { for (const x of p.conns) { x.c.destroy(); x.u?.destroy(); } };

// ---- robot player, runs inside each phone page -----------------------------------------------
function robot() {
  window.__robot = { on: true, taps: 0 };
  const rnd = (a) => a[Math.floor(Math.random() * a.length)];
  setInterval(() => {
    const R = window.__robot;
    if (!R.on) return;
    const app = document.getElementById('app');
    if (!app) return;
    const q = (s) => [...app.querySelectorAll(s)].filter((b) => !b.disabled);
    const phase = app.querySelector('.tag.phase')?.dataset.phase ?? '';
    if (phase === 'night') {
      const rc = app.querySelector('#rolecard');
      if (rc && !R.seen) { R.seen = location.href + phase; rc.click(); setTimeout(() => document.querySelector('#rolecard')?.click(), 300); return; }
      const targets = q('[data-target]');
      if (targets.length) { rnd(targets).click(); R.taps++; return; }
      const spy = q('[data-spy]').filter((b) => b.dataset.spy !== 'outage');
      if (spy.length) { (spy.find((b) => b.dataset.spy === 'offboard') ?? spy[0]).click(); R.taps++; return; }
      const sv = q('[data-survey]');
      if (sv.length) { rnd(sv).click(); R.taps++; return; }
    }
    if (phase === 'vote' || phase === 'tiebreak') {
      if (app.textContent.includes('Your vote:')) return;
      const t = q('[data-kind="vote"]');
      if (t.length && Math.random() < 0.5) { (Math.random() < 0.75 ? t[0] : rnd(t)).click(); R.taps++; }
    }
  }, 350);
}

// ---- pages ---------------------------------------------------------------------------------
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const watch = (page, who) => {
  page.on('pageerror', (e) => flag(`page error on ${who}`, e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource.*(mp3|webp)/.test(m.text())) flag(`console error on ${who}`, m.text()); });
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('favicon')) flag(`HTTP ${r.status()} on ${who}`, r.url()); });
};

const tvCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
// Audio monitor: watches every sound the TV plays, so a run can prove that only one music track is
// heard at a time and that the music sits far below the narrator while he talks.
await tvCtx.addInitScript(() => {
  const els = [];
  const Native = window.Audio;
  window.Audio = function (src) { const a = new Native(src); els.push(a); return a; };
  window.Audio.prototype = Native.prototype;
  const A = (window.__audio = { samples: 0, tracks: {}, narratedMs: 0, musicUnderNarratorMs: 0, maxUnderNarrator: 0, maxAlone: 0, stackedMs: 0, loudUnderNarratorMs: 0, worst: [] });
  let talkFor = 0;
  let stackFor = 0;
  setInterval(() => {
    const live = els.filter((a) => a.src && !a.paused && !a.ended);
    const music = live.filter((a) => /\/music-/.test(a.src));
    const voice = live.filter((a) => !/\/music-/.test(a.src));
    const heard = music.filter((a) => a.volume > 0.01);
    const level = Math.max(0, ...music.map((a) => a.volume));
    A.samples++;
    for (const a of heard) { const k = a.src.split('/packs/')[1]; A.tracks[k] = (A.tracks[k] ?? 0) + 100; }
    talkFor = voice.length ? talkFor + 100 : 0;
    stackFor = heard.length > 1 ? stackFor + 100 : 0;
    // The music needs a quarter of a second to drop, and a cross-fade lasts 1.2 seconds.
    if (talkFor > 600) {
      A.narratedMs += 100;
      if (heard.length) A.musicUnderNarratorMs += 100;
      A.maxUnderNarrator = Math.max(A.maxUnderNarrator, level);
      if (level > 0.05) { A.loudUnderNarratorMs += 100; if (A.worst.length < 5) A.worst.push({ level, music: music.map((a) => a.src.split('/').pop()), voice: voice.map((a) => a.src.split('/').pop()) }); }
    } else if (!voice.length) A.maxAlone = Math.max(A.maxAlone, level);
    if (stackFor > 2000) A.stackedMs += 100;
  }, 100);
});
let tv = await tvCtx.newPage();
watch(tv, 'TV');
await tv.goto(`http://localhost:${PORT}/tv`);
await tv.waitForSelector('.code b');
if (PACK !== 'mafia-classic') { await tv.click(`[data-pack="${PACK}"]`); await sleep(1500); }
const host = await tv.evaluate(() => JSON.parse(sessionStorage.getItem('mf-host') ?? localStorage.getItem('mf-host')));
const code = host.code;
log('room', code);

// Second host connection: observes every state broadcast.
let state = null;
const obs = new WS(`ws://localhost:${PORT}/ws`);
await new Promise((r) => obs.on('open', r));
obs.send(JSON.stringify({ t: 'host', code, hostToken: host.hostToken }));
const phaseLog = [];
let phaseKey = '';
obs.on('message', (d) => {
  const m = JSON.parse(String(d));
  if (m.t !== 'state') return;
  state = m;
  const k = m.game ? `g${m.gameNo} ${m.game.phase} d${m.game.day}` : 'lobby';
  if (k !== phaseKey) {
    if (phaseLog.length) phaseLog[phaseLog.length - 1].secs = (Date.now() - phaseLog[phaseLog.length - 1].t) / 1000;
    phaseLog.push({ k, t: Date.now() });
    phaseKey = k;
    log('phase', k, m.game ? `alive ${m.game.players.filter((p) => p.alive).length}` : '');
  }
});
const waitFor = async (pred, ms, what) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (state && pred(state)) return true; await sleep(100); }
  flag(`timeout waiting for ${what}`, `at ${phaseKey}`);
  return false;
};

const NAMES = ['Kris', 'Maya', 'Jonas', 'Priya', 'Diego', 'Lena', 'Omar', 'Sofia', 'Ben', 'Aiko', 'Tom', 'Zoë', 'Hana', 'Marco', 'Nadia', 'Felix', 'Extra'];
const phones = [];
async function openPhone(name, { viewport = { width: 390, height: 760 }, proxy, ctx } = {}) {
  proxy ??= await makeProxy();
  ctx ??= await browser.newContext({ viewport, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await ctx.addInitScript(robot);
  const page = await ctx.newPage();
  watch(page, name);
  await page.goto(`http://127.0.0.1:${proxy.port}/play?code=${code}`);
  await page.waitForSelector('#join');
  return { name, page, ctx, proxy };
}
async function join(p, name = p.name) {
  await p.page.fill('#name', name);
  await p.page.click('#join');
}
const phoneText = (p) => p.page.evaluate(() => document.getElementById('app').innerText).catch(() => '(page closed)');
const phonePhase = (p) => p.page.evaluate(() => document.querySelector('.tag.phase')?.dataset.phase ?? (document.querySelector('#join') ? 'joinform' : 'lobby')).catch(() => 'closed');

for (let i = 0; i < N; i++) {
  const p = await openPhone(NAMES[i], i === 1 ? { viewport: { width: 320, height: 568 } } : {});
  await join(p);
  phones.push(p);
}
await waitFor((s) => s.lobby.length === N, 8000, 'everyone in the lobby');
let shotNo = 0;
const shot = async (label) => {
  if (!SHOTS) return;
  const n = String(++shotNo).padStart(3, '0');
  await tv.screenshot({ path: `${OUT}/${n}-tv-${label}.jpg`, quality: 70 }).catch(() => {});
};
const phoneShot = async (p, label) => {
  if (!SHOTS) return;
  const n = String(++shotNo).padStart(3, '0');
  await p.page.screenshot({ path: `${OUT}/${n}-phone-${p.name}-${label}.jpg`, quality: 70, fullPage: true }).catch(() => {});
};

/** Layout checks on the TV: nothing may overflow, since a TV cannot scroll. */
async function tvChecks(label) {
  const r = await tv.evaluate(() => {
    const out = [];
    document.querySelectorAll('.stage > .panel').forEach((el, i) => { if (el.scrollHeight > el.clientHeight + 2) out.push(`panel ${i} overflows by ${el.scrollHeight - el.clientHeight}px`); });
    if (document.documentElement.scrollWidth > innerWidth + 1) out.push('page wider than the screen');
    if (document.documentElement.scrollHeight > innerHeight + 1) out.push(`page taller than the screen by ${document.documentElement.scrollHeight - innerHeight}px`);
    const tracks = window.mfDebug?.audibleTracks?.() ?? [];
    return { out, tracks };
  }).catch((e) => ({ out: [`tv evaluate failed: ${e.message}`], tracks: [] }));
  for (const o of r.out) flag(`TV layout (${label})`, o);
  return r.tracks;
}
async function phoneChecks(p, label) {
  const r = await p.page.evaluate(() => {
    const out = [];
    if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`sideways scroll: ${document.documentElement.scrollWidth} > ${innerWidth}`);
    document.querySelectorAll('#app button').forEach((b) => { const r = b.getBoundingClientRect(); if (r.width && (r.height < 36)) out.push(`small button "${b.textContent.trim().slice(0, 20)}" ${Math.round(r.height)}px tall`); });
    return out;
  }).catch(() => []);
  for (const o of [...new Set(r)]) flag(`phone layout ${p.name} (${label})`, o);
}

// ---- chaos events -------------------------------------------------------------------------
const done = new Set();
const once = (k) => CHAOS.has(k) && !done.has(k) && (done.add(k), true);
async function chaos(s) {
  const g = s.game;
  const ph = g.phase;
  // A phone falls asleep in the discussion and wakes up when the vote is called.
  if (ph === 'discussion' && once('sleep')) {
    const p = phones[2];
    log(`chaos: ${p.name}'s phone goes to sleep (connection frozen)`);
    freeze(p.proxy);
    p.asleep = true;
  }
  if (ph === 'vote' && phones[2].asleep) {
    const p = phones[2];
    p.asleep = false;
    await sleep(3000);
    log(`chaos: ${p.name} wakes the phone`);
    thaw(p.proxy);
    const t0 = Date.now();
    let ok = false;
    while (Date.now() - t0 < 30000) { if (['vote', 'tiebreak', 'results', 'night'].includes(await phonePhase(p))) { ok = true; break; } await sleep(250); }
    const took = ((Date.now() - t0) / 1000).toFixed(1);
    if (!ok) flag('phone did not recover after sleep', `${p.name} still shows "${await phonePhase(p)}" after 30s; server phase ${state.game?.phase}`);
    else log(`  ${p.name} was back in the game ${took}s after waking`);
    if (ok && Number(took) > 6) flag('slow recovery after sleep', `${took}s`);
    await phoneShot(p, 'after-sleep');
  }
  // Someone reloads the page at night.
  if (ph === 'night' && g.day === 2 && once('reload')) {
    const p = phones[3];
    log(`chaos: ${p.name} reloads the page`);
    await p.page.reload();
    await sleep(1500);
    const now = await phonePhase(p);
    if (now !== 'night' && now !== 'morning') flag('reload lost the seat', `${p.name} shows ${now}`);
  }
  // Someone closes the browser tab and scans the QR again in a browser that has no memory of them.
  if (ph === 'morning' && g.day === 1 && once('lost')) {
    const p = phones[4];
    log(`chaos: ${p.name} loses the tab and rejoins from a clean browser with the same name`);
    await p.ctx.close();
    const fresh = await openPhone(p.name, { proxy: p.proxy });
    Object.assign(p, fresh);
    await sleep(600);
    await join(p);
    await sleep(1500);
    const now = await phonePhase(p);
    if (now === 'joinform') { flag('cannot get back in after losing the tab', (await phoneText(p)).split('\n').slice(-2).join(' | ')); await phoneShot(p, 'lost-rejoin'); }
    else log(`  ${p.name} is back: ${now}`);
  }
  // A late arrival scans the QR while a game is running.
  if (ph === 'discussion' && g.day === 1 && once('late')) {
    const p = await openPhone('Latecomer');
    await join(p);
    await sleep(1200);
    const now = await phonePhase(p);
    const text = (await phoneText(p)).replace(/\n+/g, ' | ');
    log(`chaos: late joiner sees: ${now}: ${text.slice(0, 200)}`);
    if (now === 'joinform') flag('late joiner is turned away mid-game', text.slice(-120));
    await phoneShot(p, 'late-join');
    p.late = true;
    phones.push(p);
  }
  // The host refreshes the TV page mid-game.
  if (ph === 'vote' && g.day === 1 && once('tvreload')) {
    log('chaos: host reloads the TV page');
    await tv.reload();
    await sleep(2500);
    const ok = await tv.evaluate(() => !!document.querySelector('.stage'));
    const c2 = await tv.evaluate(() => document.querySelector('.code b')?.textContent);
    if (!ok || c2 !== code) flag('TV reload lost the game', `code now ${c2}`);
  }
  // The host closes the TV tab by accident and opens /tv again.
  if (ph === 'discussion' && g.day === 2 && once('tvclose')) {
    log('chaos: host closes the TV tab and opens /tv again');
    await tv.close();
    tv = await tvCtx.newPage();
    watch(tv, 'TV');
    await tv.goto(`http://localhost:${PORT}/tv`);
    await sleep(2500);
    const c2 = await tv.evaluate(() => document.querySelector('.code b')?.textContent).catch(() => null);
    if (c2 !== code) flag('closing the TV tab orphans the game', `new tab shows room ${c2}, game was in ${code}`);
  }
  // A player leaves for good (closes the phone) mid-game.
  if (ph === 'night' && g.day === 2 && once('leave')) {
    const alive = g.players.filter((x) => x.alive).map((x) => x.name);
    const p = phones.find((x) => alive.includes(x.name) && x !== phones[3]);
    log(`chaos: ${p.name} leaves for good`);
    p.gone = true;
    await p.ctx.close();
  }
}

// ---- play ---------------------------------------------------------------------------------
await shot('lobby');
await tvChecks('lobby');
await phoneShot(phones[0], 'lobby');
await phoneChecks(phones[1], 'lobby');
await tv.click('[data-do="start"]', { timeout: 5000 });
let handled = '';
for (let game = 1; game <= GAMES; game++) {
  if (!(await waitFor((s) => s.game && s.gameNo === game && s.game.phase === 'night', 10000, `game ${game} to start`))) break;
  // The game opens with the story intro on the TV (design/intro.md). Robots watch it to the end:
  // it has to finish by itself, and every phone has to wait behind its "eyes on the big screen" card.
  if (state.intro) {
    const tIntro = Date.now();
    await sleep(1500);
    for (const p of phones.filter((x) => !x.gone && !x.asleep && !x.late)) if (!(await p.page.$('.intro-wait').catch(() => null))) flag('phone not waiting during the intro', p.name);
    if (!(await tv.$('#intro.show'))) flag('TV shows no intro while the server is in the intro', `game ${game}`);
    if (!(await waitFor((s) => !s.intro, 100000, `the intro of game ${game} to end`))) break;
    console.log(stamp(), `intro of game ${game} took ${((Date.now() - tIntro) / 1000).toFixed(1)} s`);
    await sleep(1200);
    if (await tv.$('.intro')) flag('intro still on the TV after it ended', `game ${game}`);
  }
  const tGame = Date.now();
  while (state.game && state.game.phase !== 'ended') {
    if (Date.now() - tGame > 25 * 60000) { flag('game ran over 25 minutes', phaseKey); break; }
    const s = state;
    const key = phaseKey;
    if (key !== handled) {
      handled = key;
      const ph = s.game.phase;
      await chaos(s).catch((e) => flag('chaos step crashed', e.message));
      await sleep(ph === 'night' ? 1200 : 2500);
      if (phaseKey === key) {
        await shot(`${key.replace(/ /g, '-')}`);
        const live = phones.filter((p) => !p.gone && !p.asleep);
        if (ph === 'night' || ph === 'vote' || ph === 'discussion') { await phoneShot(live[0], ph); await phoneChecks(phones[1].gone ? live[0] : phones[1], ph); }
        // Phones should all be on the server's phase.
        for (const p of live) {
          const pp = await phonePhase(p);
          if (!p.late && pp !== ph && phaseKey === key) flag('phone out of step with the game', `${p.name} shows "${pp}", game is in "${ph}"`);
        }
      }
      if (ph === 'discussion') {
        await sleep(DISCUSS * 1000);
        const tracks = await tvChecks(key);
        if (tracks.filter((t) => !t.paused && t.volume > 0.01).length > 1) flag('more than one music track audible', JSON.stringify(tracks));
        if (phaseKey === key) await tv.click('[data-do="skip"]', { timeout: 5000 }).catch((e) => flag('Skip button not clickable', e.message.split('\n')[0]));
      }
    } else {
      // Panel view behind the cinematic, checked once the cinematic has closed.
      const cine = await tv.evaluate(() => document.getElementById('cine')?.classList.contains('show')).catch(() => false);
      if (!cine && handled + ':panel' !== state.__checked) { state.__checked = handled + ':panel'; await tvChecks(key + ' panel'); await shot(`${key.replace(/ /g, '-')}-panel`); }
    }
    await sleep(150);
  }
  log(`game ${game} over: ${state.game?.winner} win, ${((Date.now() - tGame) / 1000).toFixed(0)}s`);
  await sleep(1500);
  await shot(`g${game}-ended-cine`);
  for (const p of phones.filter((x) => !x.gone).slice(0, 2)) await phoneShot(p, `g${game}-ended`);
  // The Play again button must be reachable within the narrator's ending, with a real mouse click.
  if (game < GAMES) {
    const t0 = Date.now();
    try {
      // While the credits roll (design/credits.md) they carry their own Play again button; after them it is the end screen's.
      await tv.locator('#credits [data-credit="0"], .again-call [data-do="again"]').last().click({ timeout: 45000 });
      log(`Play again clicked ${((Date.now() - t0) / 1000).toFixed(1)}s after the ending started`);
    } catch (e) {
      flag('Play again not clickable on the TV', e.message.split('\n')[0]);
      await shot('again-blocked');
      break;
    }
  } else {
    await sleep(22000);
    // The credits roll over the end screen, offer a way out the whole time, and leave by themselves.
    if (state.credits?.answers?.length) {
      if (!(await tv.$('#credits'))) flag('no credits on the TV although the game has answers to show', `game ${game}`);
      else {
        await shot(`g${game}-credits`);
        if (!(await tv.locator('#credits [data-credit="0"]').isVisible()) || !(await tv.locator('#credits [data-credit="skip"]').isVisible())) flag('credits without Play again / Skip buttons');
        const gone = await tv.waitForFunction(() => !document.querySelector('.credits'), null, { timeout: (state.credits.maxSeconds + 15) * 1000 }).then(() => true, () => false);
        if (!gone) flag('credits still covering the end screen after their time limit');
        await sleep(1500);
      }
    }
    await shot(`g${game}-ended-panel`);
    await tvChecks('ended panel');
    const cineUp = await tv.evaluate(() => { const c = document.getElementById('cine'); return !!c && c.classList.contains('show'); });
    if (cineUp) flag('ending cinematic still covering the end screen after 23s');
  }
}
if (phaseLog.length) phaseLog[phaseLog.length - 1].secs = (Date.now() - phaseLog[phaseLog.length - 1].t) / 1000;
// Late joiner should be dealt into the next game.
const late = phones.find((p) => p.late);
if (late && GAMES > 1) {
  const inGame = state.game?.players.some((p) => p.name === 'Latecomer');
  if (!inGame) flag('late joiner was not dealt into the next game');
}
const audio = await tv.evaluate(() => window.__audio).catch(() => null);
if (audio) {
  if (audio.stackedMs) flag('music tracks stacked', `${audio.stackedMs} ms with more than one track audible outside a cross-fade`);
  if (audio.loudUnderNarratorMs) flag('music too loud under the narrator', `${audio.loudUnderNarratorMs} ms above 0.05, worst ${JSON.stringify(audio.worst)}`);
  console.log('\nAudio:', JSON.stringify(audio));
}
writeFileSync(`${OUT}/report.json`, JSON.stringify({ args: process.argv.slice(2), findings, audio, phaseLog: phaseLog.map(({ k, secs }) => ({ k, secs: Math.round(secs ?? 0) })) }, null, 1));
console.log('\nPhase timings (s):', phaseLog.map((p) => `${p.k}=${Math.round(p.secs ?? 0)}`).join(', '));
console.log(`\n${findings.length} finding(s)`);
for (const f of findings) console.log(` - [${f.at}] ${f.what}${f.detail ? ': ' + f.detail : ''}`);
await browser.close();
obs.close();
process.exit(0);
