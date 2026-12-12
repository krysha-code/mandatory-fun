/**
 * Mandatory Fun server: serves the TV and phone pages and runs rooms over WebSockets.
 * Start: npm run dev (builds the browser code, then listens on PORT, default 3000).
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { networkInterfaces } from 'node:os';
import { WebSocketServer, type WebSocket } from 'ws';
import type { BalanceData } from '../engine/game.ts';
import type { Intent, RevealMode } from '../engine/types.ts';
import { sanitizeRecent } from './director.ts';
import { loadPacks } from './packs.ts';
import { RoomManager, type Room, type Seat } from './rooms.ts';

const root = new URL('../../', import.meta.url).pathname;
const balance = JSON.parse(readFileSync(join(root, 'data/balance.json'), 'utf8')) as BalanceData;
const rooms = new RoomManager(balance, loadPacks(root));
const PORT = Number(process.env.PORT ?? 3000);

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.map': 'application/json',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.svg': 'image/svg+xml',
};

const ROUTES: Record<string, string> = { '/': 'public/index.html', '/tv': 'public/tv.html', '/play': 'public/play.html' };

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  let rel = ROUTES[url.pathname];
  if (!rel && url.pathname.startsWith('/data/')) rel = url.pathname.slice(1);
  if (!rel) rel = join('public', url.pathname);
  const file = normalize(join(root, rel));
  if (!file.startsWith(root) || (!file.startsWith(join(root, 'public')) && !file.startsWith(join(root, 'data')))) {
    res.writeHead(403).end();
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
  }
});

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws: WebSocket) => {
  let room: Room | undefined;
  let seat: Seat | undefined;
  let isHost = false;
  const err = (message: string) => ws.send(JSON.stringify({ t: 'error', message }));

  ws.on('message', (raw) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    const t = msg.t;
    if (t === 'host') {
      const code = String(msg.code ?? '').toUpperCase();
      const existing = rooms.rooms.get(code);
      if (existing && msg.hostToken === existing.hostToken) {
        room = existing;
        room.hosts.add(ws);
      } else {
        room = rooms.createRoom(ws, sanitizeRecent(msg.recent));
      }
      isHost = true;
      ws.send(JSON.stringify({ t: 'hosted', code: room.code, hostToken: room.hostToken, lanJoinUrl: lanAddress() ? `http://${lanAddress()}:${PORT}/play` : null }));
      rooms.broadcast(room);
      return;
    }
    if (t === 'join') {
      const r = rooms.rooms.get(String(msg.code ?? '').toUpperCase().trim());
      if (!r) return err('No room with that code. Check the TV.');
      const res = rooms.join(r, String(msg.name ?? ''), msg.token ? String(msg.token) : undefined, ws);
      if (res.error || !res.seat) return err(res.error ?? 'Could not join');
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
      else if (t === 'pack') rooms.setPack(room, String(msg.pack));
      else if (t === 'rematch') rooms.rematch(room);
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
  });

  ws.on('close', () => {
    if (room && isHost) room.hosts.delete(ws);
    if (room && seat && seat.socket === ws) {
      seat.socket = null;
      rooms.broadcast(room);
    }
  });
});

function lanAddress(): string | undefined {
  return Object.values(networkInterfaces())
    .flat()
    .find((i) => i && i.family === 'IPv4' && !i.internal)?.address;
}

server.listen(PORT, () => {
  const lan = lanAddress();
  console.log(`Mandatory Fun is running.`);
  console.log(`  TV / host screen: http://localhost:${PORT}/tv`);
  if (lan) console.log(`  Phones on the same Wi-Fi join at: http://${lan}:${PORT}/play`);
});
