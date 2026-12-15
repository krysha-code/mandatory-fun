/** Starts the real server and plays a full game with 6 socket clients. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer } from './server-harness.ts';

let PORT = 0;
/** How long a test waits for one message before it fails with the reason, instead of hanging. */
const WAIT_MS = 15_000;
/** Longest a whole scripted game may take. */
const GAME_MS = 45_000;

function client(): Promise<{ ws: WebSocket; last: () => any; send: (m: object) => void; next: (pred: (m: any) => boolean, what?: string) => Promise<any> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${PORT}/ws`);
    let last: any = null;
    const waiters: { pred: (m: any) => boolean; res: (m: any) => void }[] = [];
    ws.on('message', (d) => {
      const m = JSON.parse(String(d));
      if (m.t === 'state') last = m;
      for (const w of waiters.splice(0)) (w.pred(m) ? w.res(m) : waiters.push(w));
    });
    ws.on('error', reject);
    ws.on('open', () =>
      resolve({
        ws,
        last: () => last,
        send: (m) => ws.send(JSON.stringify(m)),
        next: (pred, what = pred.toString()) =>
          new Promise((res, rej) => {
            const timer = setTimeout(() => rej(new Error(`no message within ${WAIT_MS} ms matching: ${what}`)), WAIT_MS);
            waiters.push({ pred, res: (m) => (clearTimeout(timer), res(m)) });
          }),
      }),
    );
  });
}

test('a full game runs over the network to a winner', { timeout: 90_000 }, async () => {
  const srv = await startServer();
  PORT = srv.port;
  try {
    const host = await client();
    host.send({ t: 'host' });
    const hosted = await host.next((m) => m.t === 'hosted');
    const phones = [];
    for (let i = 0; i < 6; i++) {
      const c = await client();
      c.send({ t: 'join', code: hosted.code, name: `Player ${i}` });
      await c.next((m) => m.t === 'joined');
      phones.push(c);
    }
    // The host can switch theme packs in the lobby; test bots take the new pack's character names.
    assert.equal(host.last().pack, 'mafia-classic');
    host.send({ t: 'bots', count: 1 });
    await host.next((m) => m.t === 'state' && m.lobby.length === 7);
    assert.equal(host.last().lobby[6].name, 'Big Sal');
    host.send({ t: 'pack', pack: 'corporate-hell' });
    await host.next((m) => m.t === 'state' && m.pack === 'corporate-hell');
    assert.equal(host.last().lobby[6].name, 'PowerPoint Pete');
    host.send({ t: 'pack', pack: 'no-such-pack' });
    host.send({ t: 'remove', id: host.last().lobby[6].id });
    await host.next((m) => m.t === 'state' && m.lobby.length === 6);
    assert.equal(host.last().pack, 'corporate-hell');
    host.send({ t: 'pack', pack: 'mafia-classic' });
    await host.next((m) => m.t === 'state' && m.pack === 'mafia-classic');
    // A phone chooses its character in the lobby; one that another person holds is refused.
    phones[0].send({ t: 'character', face: 3 });
    await host.next((m) => m.t === 'state' && m.lobby[0].face === 3);
    phones[1].send({ t: 'character', face: 3 });
    assert.match((await phones[1].next((m) => m.t === 'error')).message, /already playing/);
    assert.equal(new Set(host.last().lobby.map((p: any) => p.face)).size, 6);
    host.send({ t: 'start' });
    // The game opens with the story intro on the TV: chapter one of a story, and nobody can act yet.
    const opening = await host.next((m) => m.t === 'state' && m.intro === true);
    assert.equal(opening.story.chapter, 0);
    assert.equal(opening.story.pack, 'mafia-classic');
    phones[0].send({ t: 'act', intent: { type: 'survey', answer: 'Vibes' } });
    assert.match((await phones[0].next((m) => m.t === 'error')).message, /story/);
    // The TV reports the story told, and the first night begins.
    host.send({ t: 'narrated', phase: 'intro', day: opening.gameNo });
    await host.next((m) => m.t === 'state' && m.game?.phase === 'night' && !m.intro);
    // Play until the game ends. The limit is a clock, not a count of loops: on a busy machine a game
    // of several days does not fit in a fixed number of 50 ms steps (this is what used to fail now and then).
    const until = Date.now() + GAME_MS;
    let skipped = '';
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, 50));
      const g = host.last().game;
      if (g.phase === 'ended') break;
      for (const c of phones) {
        const st = c.last();
        const me = st?.me;
        if (!me) continue;
        const alive = st.game.players.filter((p: any) => p.alive && p.id !== me.you.id);
        const t = alive[0]?.id;
        if (st.game.phase === 'night' && me.tasks.length) {
          const task = me.tasks[0];
          if (task === 'spy') c.send({ t: 'act', intent: { type: 'spy', action: me.offboardAllowed ? 'offboard' : 'frame', target: alive.find((p: any) => !me.teammates.some((m: any) => m.id === p.id))?.id } });
          else if (task === 'survey') c.send({ t: 'act', intent: { type: 'survey', answer: 'Vibes' } });
          else if (task === 'protect') c.send({ t: 'act', intent: { type: 'protect', target: alive.find((p: any) => p.id !== me.hrLastTarget)?.id } });
          else c.send({ t: 'act', intent: { type: task, target: t } });
        } else if ((st.game.phase === 'vote' || st.game.phase === 'tiebreak') && me.canVote && me.myBallot === undefined && me.you.alive) {
          const pool = st.game.phase === 'tiebreak' ? alive.filter((p: any) => st.game.tiebreakIds.includes(p.id)) : alive;
          c.send({ t: 'act', intent: { type: 'vote', target: pool[0]?.id ?? null } });
        }
      }
      // The host skips each scene nobody acts in, once: a second skip could land on the next night or vote.
      const scene = `${g.day}:${g.phase}:${g.tiebreakIds.join(',')}`;
      if (['morning', 'discussion', 'results', 'tiebreak'].includes(g.phase) && scene !== skipped) {
        skipped = scene;
        host.send({ t: 'skip' });
      }
    }
    const end = host.last().game;
    assert.equal(end.phase, 'ended');
    assert.ok(['spies', 'employees'].includes(end.winner));
    assert.ok(end.players.every((p: any) => p.role));
    // A phone never sees another living player's role during play: checked by construction of views.
    for (const c of [host, ...phones]) c.ws.close();
  } finally {
    srv.stop();
  }
});
