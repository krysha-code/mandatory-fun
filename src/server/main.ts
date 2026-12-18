/**
 * Mandatory Fun server: serves the TV and phone pages and runs rooms over WebSockets.
 * Start: npm run dev (builds the browser code, then listens on PORT, default 3000).
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import type { BalanceData } from '../engine/game.ts';
import type { Intent, RevealMode, Role } from '../engine/types.ts';
import { sanitizeRecent } from './director.ts';
import { byteRange, cacheControl, fileTag } from './http.ts';
import { loadPacks } from './packs.ts';
import { RoomManager, type Room, type Seat } from './rooms.ts';
import { isAdmin, loadStore } from './store.ts';

// fileURLToPath, not URL.pathname: a folder name with a space ("mandatory-fun-main 2") is "%20" in a URL.
const root = fileURLToPath(new URL('../../', import.meta.url));
const balance = JSON.parse(readFileSync(join(root, 'data/balance.json'), 'utf8')) as BalanceData;
const packSet = loadPacks(root);
/**
 * Launch settings (design/store.md). ADMIN_KEY: the owner's key for full access on a hosted copy; without
 * it only a browser on this same computer is the admin. CODE_SECRET: seals the expansion's unlock codes;
 * without it no code is accepted.
 */
const ADMIN_KEY = process.env.ADMIN_KEY ?? '';
const CODE_SECRET = process.env.CODE_SECRET ?? '';
const rooms = new RoomManager(balance, packSet, loadStore(root, packSet), CODE_SECRET);
/** Wrong unlock codes one screen may send before it has to wait: a code cannot be guessed by trying. */
const REDEEM_TRIES = 6;
const REDEEM_WINDOW_MS = 10 * 60_000;
/** The port asked for; 0 lets the system pick one (the tests do that). `port()` is the one in use. */
const PORT = Number(process.env.PORT ?? 3000);
const port = (): number => {
  const a = server.address();
  return a && typeof a === 'object' ? a.port : PORT;
};

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.map': 'application/json',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.vtt': 'text/vtt; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

const ROUTES: Record<string, string> = { '/': 'public/index.html', '/tv': 'public/tv.html', '/play': 'public/play.html', '/admin': 'public/admin.html' };

const server = createServer(async (req, res) => {
  let path: string;
  try {
    // Decoded, so a file whose name has a space or an accent is found.
    path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  let rel = ROUTES[path];
  if (!rel && path.startsWith('/data/')) rel = path.slice(1);
  if (!rel) rel = join('public', path);
  const file = normalize(join(root, rel));
  if (!file.startsWith(root) || (!file.startsWith(join(root, 'public')) && !file.startsWith(join(root, 'data')))) {
    res.writeHead(403).end();
    return;
  }
  try {
    const info = await stat(file);
    const ext = extname(file);
    const etag = fileTag(info.size, info.mtimeMs);
    const head = { 'content-type': TYPES[ext] ?? 'application/octet-stream', 'cache-control': cacheControl(ext), etag, 'accept-ranges': 'bytes' };
    // The browser already holds this exact file: say so instead of sending it again.
    if (!req.headers.range && req.headers['if-none-match'] === etag) {
      res.writeHead(304, head).end();
      return;
    }
    const body = await readFile(file);
    const range = byteRange(req.headers.range, body.length);
    if (range === 'unsatisfiable') {
      res.writeHead(416, { 'content-range': `bytes */${body.length}` }).end();
      return;
    }
    if (range) {
      // A part of the file: iPhones and Safari will not play a video (the front page trailer) without this.
      const part = body.subarray(range.start, range.end + 1);
      res.writeHead(206, { ...head, 'content-range': `bytes ${range.start}-${range.end}/${body.length}`, 'content-length': part.length });
      res.end(req.method === 'HEAD' ? undefined : part);
      return;
    }
    res.writeHead(200, { ...head, 'content-length': body.length });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
  }
});

const wss = new WebSocketServer({ server, path: '/ws' });

/**
 * Heartbeat. A phone that falls asleep or walks out of Wi-Fi range does not say goodbye: its connection
 * just goes quiet. Every few seconds each connection is pinged, and one that did not answer the last
 * ping is closed, so the room knows who is really here.
 */
const HEARTBEAT_MS = 4000;
const alive = new WeakMap<WebSocket, boolean>();
setInterval(() => {
  for (const ws of wss.clients) {
    if (alive.get(ws) === false) {
      ws.terminate();
      continue;
    }
    alive.set(ws, false);
    try {
      ws.ping();
    } catch {
      ws.terminate();
    }
  }
}, HEARTBEAT_MS).unref();
wss.on('error', () => {});

wss.on('connection', (ws: WebSocket, req) => {
  let room: Room | undefined;
  let seat: Seat | undefined;
  let isHost = false;
  let misses: number[] = [];
  const admin = (given: unknown) => isAdmin({ adminKey: ADMIN_KEY, given, remoteAddress: req.socket.remoteAddress, forwarded: !!req.headers['x-forwarded-for'] });
  const err = (message: string) => ws.send(JSON.stringify({ t: 'error', message }));

  alive.set(ws, true);
  ws.on('pong', () => alive.set(ws, true));
  // A broken connection must never take the party down with it.
  ws.on('error', () => ws.terminate());

  const handle = (raw: unknown) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    alive.set(ws, true);
    const t = msg.t;
    // Phones and the TV ask "are you there?" every few seconds, so they notice a dead connection fast.
    if (t === 'ping') {
      ws.send('{"t":"pong"}');
      return;
    }
    if (t === 'host') {
      const code = String(msg.code ?? '').toUpperCase();
      const existing = rooms.rooms.get(code);
      const boss = admin(msg.adminKey);
      // The playtest desk belongs to the admin: on a hosted copy, players' hosts do not get one.
      if (msg.desk && !boss && !(existing && msg.hostToken === existing.hostToken && existing.admin)) return err('The playtest desk is for the game admin. Open the TV screen with your admin link first.');
      if (existing && msg.hostToken === existing.hostToken) {
        room = existing;
        room.hosts.add(ws);
      } else if (msg.desk) {
        // A playtest desk only ever attaches to a room that exists; it never opens one.
        return err('No room found for this desk. Open the TV screen first, then open this page again from the same browser.');
      } else {
        room = rooms.createRoom(ws, sanitizeRecent(msg.recent));
      }
      isHost = true;
      if (boss) room.admin = true;
      if (Array.isArray(msg.codes)) rooms.restore(room, msg.codes.slice(0, 10).map(String));
      if (msg.desk) room.desks.add(ws);
      ws.send(JSON.stringify({ t: 'hosted', code: room.code, hostToken: room.hostToken, lanJoinUrl: lanAddress() ? `http://${lanAddress()}:${port()}/play` : null }));
      rooms.broadcast(room);
      return;
    }
    if (t === 'join') {
      const r = rooms.rooms.get(String(msg.code ?? '').toUpperCase().trim());
      if (!r) return err('No room with that code. Check the TV.');
      const res = rooms.join(r, String(msg.name ?? ''), msg.token ? String(msg.token) : undefined, ws);
      if (res.error || !res.seat) return err(res.error ?? 'Could not join');
      // This screen was sitting somewhere else before: that seat is no longer connected.
      if (room && seat && seat !== res.seat) rooms.left(room, seat, ws);
      room = r;
      seat = res.seat;
      ws.send(JSON.stringify({ t: 'joined', code: r.code, token: seat.token, id: seat.id }));
      rooms.broadcast(r);
      return;
    }
    if (!room) return err('Not in a room');
    if (isHost) {
      if (t === 'start') {
        const e = rooms.start(room);
        if (e) err(e);
      } else if (t === 'skip') rooms.skip(room);
      else if (t === 'narrated') rooms.narrated(room, String(msg.phase), Number(msg.day));
      else if (t === 'bots') rooms.addBots(room, Math.max(1, Math.min(11, Number(msg.count ?? 1))));
      else if (t === 'remove') rooms.removeSeat(room, String(msg.id));
      else if (t === 'reveal' && ['faction', 'role', 'none'].includes(String(msg.reveal))) rooms.setReveal(room, msg.reveal as RevealMode);
      else if (t === 'pack') {
        const e = rooms.setPack(room, String(msg.pack));
        if (e) err(e);
      } else if (t === 'freeView') {
        const e = rooms.setFreeView(room, !!msg.on);
        if (e) err(e);
      } else if (t === 'redeem') {
        const now = Date.now();
        misses = misses.filter((at) => now - at < REDEEM_WINDOW_MS);
        if (misses.length >= REDEEM_TRIES) return ws.send(JSON.stringify({ t: 'redeemed', error: 'Too many tries. Wait ten minutes, then try again.' }));
        const r = rooms.redeem(room, String(msg.code ?? '').slice(0, 64));
        if (r.error) misses.push(now);
        ws.send(JSON.stringify({ t: 'redeemed', ...r, code: r.expansion ? String(msg.code) : undefined }));
      } else if (t === 'rematch') rooms.rematch(room);
      else if (t === 'fixRole') {
        if (!room.admin) return err('The playtest desk is for the game admin.');
        const e = rooms.fixRole(room, String(msg.id), msg.role == null ? null : (String(msg.role) as Role));
        if (e) err(e);
      } else if (t === 'fixClear') {
        if (room.admin) rooms.clearFixed(room);
      }
      else if (t === 'again') {
        const e = rooms.playAgain(room);
        if (e) err(e);
      }
      return;
    }
    if (seat && t === 'character') {
      const e = rooms.pickFace(room, seat, Number(msg.face));
      if (e) err(e);
      return;
    }
    if (seat && t === 'act' && msg.intent && typeof msg.intent === 'object') {
      const e = rooms.act(room, seat, msg.intent as Intent);
      if (e) err(e);
    }
  };

  ws.on('message', (raw) => {
    try {
      handle(raw);
    } catch (e) {
      console.error('Message could not be handled:', e);
    }
  });

  ws.on('close', () => {
    if (room && isHost) (room.hosts.delete(ws), room.desks.delete(ws));
    if (room && seat) rooms.left(room, seat, ws);
  });
});

/**
 * This computer's address on the home network, for the phones. A Mac can have several (Wi-Fi, a VPN,
 * virtual machines): home Wi-Fi ranges come first, and the usual Wi-Fi and Ethernet ports before others.
 */
function lanAddress(): string | undefined {
  const all = Object.entries(networkInterfaces()).flatMap(([name, list]) => (list ?? []).filter((i) => i.family === 'IPv4' && !i.internal).map((i) => ({ name, address: i.address })));
  const score = (a: { name: string; address: string }) =>
    (/^192\.168\./.test(a.address) ? 0 : /^10\./.test(a.address) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(a.address) ? 2 : /^169\.254\./.test(a.address) ? 9 : 4) * 10 + (/^(en|eth|wl)/.test(a.name) ? 0 : 5);
  return all.sort((a, b) => score(a) - score(b))[0]?.address;
}

server.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use: the game is probably already running in another Terminal window.`);
    console.error(`Use that one, or close it first. To run a second copy: PORT=${PORT + 1} npm run dev`);
    process.exit(1);
  }
  throw e;
});

// One bad message or a bug in one room should not end everyone's game.
process.on('uncaughtException', (e) => console.error('Unexpected error (the game keeps running):', e));
process.on('unhandledRejection', (e) => console.error('Unexpected error (the game keeps running):', e));

server.listen(PORT, () => {
  const lan = lanAddress();
  console.log(`Mandatory Fun is running.`);
  console.log(`  TV / host screen: http://localhost:${port()}/tv`);
  console.log(`  Playtest desk (choose who gets which role): http://localhost:${port()}/admin`);
  console.log(ADMIN_KEY ? `  Admin: open /tv?admin=<your ADMIN_KEY> once in your browser for full access.` : `  Admin: this computer's browser has every pack. Other hosts get the free packs.`);
  if (!CODE_SECRET) console.log(`  Unlock codes are off (no CODE_SECRET set): the expansion cannot be unlocked with a code yet.`);
  if (lan) console.log(`  Phones on the same Wi-Fi join at: http://${lan}:${port()}/play`);
  else console.log(`  No Wi-Fi or network connection found: phones will not be able to join.`);
});
