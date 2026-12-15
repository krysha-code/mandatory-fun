// UAT for the pack abilities: plays a steered 8-player game per pack against a running server, with the
// real TV page as host and socket phones that make the exact night choices each ability needs, then
// checks what the players are told. One real phone page takes a seat over at the moment that matters,
// so the screen a person would see is captured too.
//
//   Wizard World   Un-toading Tonic: the Potioneer brings back a player removed at night, once, as their last potion.
//   Deep Space     Decontamination (protection removes a Mark) and Perfect Copy (Prime Echo's first scan reads Human).
//   Yakuza         Debt of Honor (the saved player learns who guarded them) and Blackout (no leaked ballot on an outage day).
//
// Usage: node tools/uat-abilities.mjs [--port 3111] [--out dir] [--pack wizard-world|deep-space|yakuza]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire((process.env.PW_ROOT ?? '/opt/node22/lib/node_modules') + '/')('playwright');
const WS = createRequire((process.env.MF_ROOT ?? process.cwd()) + '/')('ws');

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const PORT = Number(arg('port', 3111));
const OUT = arg('out', 'out/abilities');
const ONLY = arg('pack', '');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NAMES = ['Ann', 'Bo', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal'];
let failures = 0;
const check = (ok, what, detail = '') => { console.log(ok ? '  ok  ' : '  !!  ', what, ok ? '' : detail); if (!ok) failures++; };

function phone(code, name) {
  return new Promise((resolve, reject) => {
    const ws = new WS(`ws://localhost:${PORT}/ws`);
    const c = { name, ws, st: null, errors: [], send: (m) => ws.send(JSON.stringify(m)), act: (intent) => ws.send(JSON.stringify({ t: 'act', intent })) };
    ws.on('message', (d) => {
      const m = JSON.parse(String(d));
      if (m.t === 'state') c.st = m;
      if (m.t === 'error') c.errors.push(m.message);
      if (m.t === 'joined') resolve(c);
    });
    ws.on('error', reject);
    ws.on('open', () => c.send({ t: 'join', code, name }));
  });
}

async function until(fn, what, ms = 150_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(100); }
  throw new Error(`timed out waiting for ${what}`);
}

async function game(browser, pack, scenario) {
  console.log(`\n== ${pack}`);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const tv = await ctx.newPage();
  await tv.goto(`http://localhost:${PORT}/tv?new`);
  await tv.waitForSelector('.code b');
  await tv.click(`[data-pack="${pack}"]`);
  await sleep(1200);
  const code = await tv.evaluate(() => document.querySelector('.code b').textContent.trim());
  const phones = [];
  for (const n of NAMES) phones.push(await phone(code, n));
  await tv.click('[data-do="start"]');
  await sleep(1500);
  await tv.keyboard.press('Escape'); // skip the story intro
  const any = () => phones.find((p) => p.ws.readyState === 1);
  const g = () => any().st.game;
  await until(() => any().st?.game?.phase === 'night' && phones.every((p) => p.st?.me), 'first night');

  const role = (r) => phones.find((p) => p.st.me.you.role === r);
  const id = (p) => p.st.me.you.id;
  const spies = () => phones.filter((p) => p.st.me.you.faction === 'spies');
  const plain = () => phones.filter((p) => ['employee', 'it', 'seeker'].includes(p.st.me.you.role) && p.st.me.you.alive);
  const notes = (p) => p.st.me.notes.map((n) => n.text).join(' | ');

  /** Plays one night. plan: { spy: {action, target}, protect, revive, audit, silence } with player ids; `leave` is a phone that does not act by socket. */
  async function night(plan) {
    const day = g().day;
    await until(() => g().phase === 'night', `night ${day}`);
    await sleep(300);
    for (const p of phones) {
      if (p.ws.readyState !== 1 || p === plan.leave) continue;
      const me = p.st.me;
      const others = p.st.game.players.filter((x) => x.alive && x.id !== me.you.id);
      for (const task of me.tasks) {
        if (task === 'spy') p.act({ type: 'spy', ...plan.spy });
        else if (task === 'survey') p.act({ type: 'survey', answer: 'Vibes', q: 0 });
        else if (task === 'protect') p.act(plan.revive ? { type: 'revive', target: plan.revive } : { type: 'protect', target: plan.protect ?? others.find((x) => x.id !== me.hrLastTarget).id });
        else if (task === 'audit') p.act({ type: 'audit', target: plan.audit ?? others[0].id });
        else if (task === 'silence') p.act({ type: 'silence', target: plan.silence ?? others.find((x) => !me.teammates.some((m) => m.id === x.id)).id });
        else if (task === 'swear') p.act({ type: 'swear', role: me.you.role });
        else p.act({ type: task, target: others[0].id });
      }
    }
    if (plan.hold) await plan.hold();
    await until(() => g().phase !== 'night', `night ${day} to end`);
    await sleep(400);
  }

  /** Morning to the next night: host skips the talking, everybody abstains. Returns the vote result. */
  async function day() {
    const d = g().day;
    let skipped = '';
    let vote = null;
    await until(() => {
      const s = g();
      if (s.phase === 'night' && s.day !== d || s.phase === 'ended') return true;
      const scene = `${s.day}:${s.phase}`;
      if (['morning', 'discussion', 'results', 'tiebreak'].includes(s.phase) && scene !== skipped) {
        skipped = scene;
        if (s.phase === 'results') vote = s.lastVote;
        tv.click('[data-do="skip"]', { timeout: 3000 }).catch(() => { skipped = ''; });
      }
      if (s.phase === 'vote') for (const p of phones) if (p.ws.readyState === 1 && p.st.me.canVote && p.st.me.myBallot === undefined && p.st.me.you.alive) p.act({ type: 'vote', target: null });
      return false;
    }, `day ${d} to end`);
    return vote;
  }

  /** A real phone page takes over a player's seat (same name, old socket closed). */
  async function takeOver(p) {
    p.ws.close();
    await sleep(500);
    const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const page = await pctx.newPage();
    await page.goto(`http://localhost:${PORT}/play?code=${code}`);
    await page.waitForSelector('#name');
    await page.fill('#name', p.name);
    await page.click('#join');
    await sleep(1500);
    return { page, back: async () => { await pctx.close(); await sleep(400); const n = await phone(code, p.name); phones[phones.indexOf(p)] = n; await until(() => n.st?.me, 'seat back'); return n; } };
  }
  const shot = (page, name) => page.screenshot({ path: `${OUT}/${pack}-${name}.png` });

  try {
    await scenario({ tv, phones, g, role, id, spies, plain, notes, night, day, takeOver, shot, sleep, until });
    const errs = phones.flatMap((p) => p.errors.map((e) => `${p.name}: ${e}`));
    check(errs.length === 0, 'no phone was refused an action', errs.join('; '));
  } catch (e) {
    check(false, 'scenario ran to its end', e.message);
    await shot(tv, 'failure-tv').catch(() => {});
  }
  for (const p of phones) p.ws.close();
  await ctx.close();
}

const scenarios = {
  'wizard-world': async (t) => {
    const hr = t.role('hr');
    const victim = t.plain()[0];
    const other = t.plain()[1];
    await t.night({ spy: { action: 'frame', target: t.id(other) }, protect: t.id(other) });
    await t.day();
    await t.night({ spy: { action: 'offboard', target: t.id(victim) }, protect: t.id(t.role('auditor')) });
    check(!t.g().players.find((p) => p.id === t.id(victim)).alive, 'the Coven toaded a villager on night two');
    await t.day();
    // Night three: the Potioneer's real phone offers the tonic.
    await t.until(() => t.g().phase === 'night', 'night three');
    check(hr.st.me.reviveTargets.includes(t.id(victim)), 'the Potioneer is offered the toaded player', JSON.stringify(hr.st.me.reviveTargets));
    let hr2 = hr;
    await t.night({
      spy: { action: 'frame', target: t.id(other) },
      leave: hr, // the Potioneer's choice is made on the real phone page below
      hold: async () => {
        const seat = await t.takeOver(hr);
        const btn = seat.page.locator('[data-kind="revive"]');
        check((await btn.count()) === 1, 'the phone shows one Un-toading Tonic button');
        await t.shot(seat.page, 'phone-tonic-offer');
        await btn.click();
        await t.sleep(800);
        await t.shot(seat.page, 'phone-tonic-chosen');
        hr2 = await seat.back();
      },
    });
    check(t.g().players.find((p) => p.id === t.id(victim)).alive, 'the toaded player is back the next morning');
    check(/tonic/i.test(t.notes(hr2)), 'the Potioneer has a note about the tonic', t.notes(hr2));
    await t.sleep(2500);
    await t.shot(t.tv, 'tv-morning-revived');
    check(/Tonic/.test(await t.tv.evaluate(() => document.body.innerText)), 'the TV says who came back');
    await t.day();
    await t.until(() => t.g().phase === 'night', 'night four');
    await t.sleep(400);
    check(!hr2.st.me.tasks.includes('protect') && hr2.st.me.reviveTargets.length === 0, 'the tonic was the last potion: nothing left to brew', JSON.stringify(hr2.st.me.tasks));
  },
  'deep-space': async (t) => {
    const hr = t.role('hr');
    const aud = t.role('auditor');
    const prime = t.role('blackmailer');
    const marked = t.plain()[0];
    await t.night({ spy: { action: 'frame', target: t.id(marked) }, protect: t.id(marked), audit: t.id(prime) });
    check(/removed/i.test(t.notes(hr)) && t.notes(hr).includes(marked.name), 'Decontamination: the Medic is told the Mark was removed', t.notes(hr));
    check(/HUMAN/.test(t.notes(aud)) && !/NOT HUMAN|ECHO/.test(t.notes(aud).replace('HUMAN', '')), 'Perfect Copy: the first bioscan of the Prime Echo reads Human', t.notes(aud));
    check(/copy held/i.test(t.notes(prime)), 'the Prime Echo is told the copy was spent', t.notes(prime));
    const seat = await t.takeOver(aud);
    await t.shot(seat.page, 'phone-bioscan-human');
    const aud2 = await seat.back();
    await t.sleep(1500);
    await t.shot(t.tv, 'tv-first-morning');
    await t.day();
    const before = aud2.st.me.notes.length;
    await t.night({ spy: { action: 'frame', target: t.id(t.plain()[1]) }, protect: t.id(aud2), audit: t.id(prime) });
    const second = aud2.st.me.notes.slice(before).map((n) => n.text).join(' | ');
    check(second.length > 0 && !/: HUMAN|is HUMAN|reads HUMAN/.test(second) , 'the second bioscan of the Prime Echo no longer reads Human', second || '(no new note)');
    console.log('       second scan note:', second);
  },
  yakuza: async (t) => {
    const hr = t.role('hr');
    const saved = t.plain()[0];
    await t.night({ spy: { action: 'outage', target: null } });
    check(t.g().outage === true, 'Blackout: the day after the outage is marked as an outage day');
    await t.sleep(2500);
    await t.shot(t.tv, 'tv-blackout-morning');
    const vote = await t.day();
    check(!!vote && vote.leaks.length === 0, 'Blackout: no ballot leaked on the outage day', JSON.stringify(vote?.leaks));
    await t.night({ spy: { action: 'offboard', target: t.id(saved) }, protect: t.id(saved) });
    check(t.g().players.find((p) => p.id === t.id(saved)).alive, 'the Bodyguard saved the target');
    check(t.notes(saved).includes(hr.name), 'Debt of Honor: the saved player is told who stood guard', t.notes(saved));
    const seat = await t.takeOver(saved);
    await t.shot(seat.page, 'phone-debt-of-honor');
    await seat.back();
    await t.sleep(1500);
    await t.shot(t.tv, 'tv-saved-morning');
  },
};

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
for (const [pack, sc] of Object.entries(scenarios)) if (!ONLY || ONLY === pack) await game(browser, pack, sc);
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nall ability checks passed');
process.exit(failures ? 1 : 0);
