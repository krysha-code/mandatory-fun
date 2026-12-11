/**
 * Rooms: one host screen (the TV), up to 12 phones, one game at a time.
 * The server owns timers. Phones and TV only ever see their own projection of the state.
 */
import { randomBytes, randomInt } from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  advance,
  autofillNight,
  createGame,
  discussionSeconds,
  getPlayer,
  isSpy,
  living,
  nightComplete,
  submit,
  votesComplete,
  type BalanceData,
} from '../engine/game.ts';
import { pick } from '../engine/rng.ts';
import type { GameState, Intent, RevealMode } from '../engine/types.ts';
import { playerView, publicView } from '../engine/views.ts';
import type { Pack, PackSet } from './packs.ts';

export interface Seat {
  id: string;
  name: string;
  token: string;
  socket: WebSocket | null;
  bot: boolean;
}

export interface Room {
  code: string;
  hostToken: string;
  hosts: Set<WebSocket>;
  seats: Seat[];
  reveal: RevealMode;
  /** Theme pack id: which story the room is playing. */
  pack: string;
  game: GameState | null;
  deadline: number | null;
  timer: NodeJS.Timeout | null;
  lastActive: number;
  gamesPlayed: number;
}

const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';

export class RoomManager {
  rooms = new Map<string, Room>();

  constructor(private balance: BalanceData, private packSet: PackSet) {
    setInterval(() => this.sweep(), 60_000).unref();
  }

  private newCode(): string {
    for (;;) {
      let c = '';
      for (let i = 0; i < 4; i++) c += LETTERS[randomInt(LETTERS.length)];
      if (!this.rooms.has(c)) return c;
    }
  }

  /** Drops rooms idle for two hours. */
  private sweep(): void {
    const cutoff = Date.now() - 2 * 3600_000;
    for (const [code, r] of this.rooms) {
      if (r.lastActive < cutoff) {
        if (r.timer) clearTimeout(r.timer);
        this.rooms.delete(code);
      }
    }
  }

  createRoom(host: WebSocket): Room {
    const room: Room = {
      code: this.newCode(),
      hostToken: randomBytes(12).toString('hex'),
      hosts: new Set([host]),
      seats: [],
      reveal: this.balance.rules.defaultReveal,
      pack: this.packSet.defaultId,
      game: null,
      deadline: null,
      timer: null,
      lastActive: Date.now(),
      gamesPlayed: 0,
    };
    this.rooms.set(room.code, room);
    return room;
  }

  join(room: Room, name: string, token: string | undefined, socket: WebSocket): { seat?: Seat; error?: string } {
    room.lastActive = Date.now();
    const existing = token ? room.seats.find((s) => s.token === token) : undefined;
    if (existing) {
      existing.socket = socket;
      return { seat: existing };
    }
    if (room.game && room.game.phase !== 'ended') return { error: 'A game is in progress. Join for the rematch.' };
    if (room.seats.length >= this.balance.maxPlayers) return { error: 'This room is full (12 players).' };
    const clean = name.trim().replace(/\s+/g, ' ').slice(0, 18);
    if (!clean) return { error: 'Enter a name' };
    if (room.seats.some((s) => s.name.toLowerCase() === clean.toLowerCase())) return { error: 'That name is taken in this room' };
    const seat: Seat = { id: randomBytes(4).toString('hex'), name: clean, token: randomBytes(12).toString('hex'), socket, bot: false };
    room.seats.push(seat);
    this.broadcast(room);
    return { seat };
  }

  addBots(room: Room, count: number): void {
    for (let i = 0; i < count && room.seats.length < this.balance.maxPlayers; i++) {
      const name = this.packOf(room).botNames.find((n) => !room.seats.some((s) => s.name === n)) ?? `Bot ${room.seats.length + 1}`;
      room.seats.push({ id: randomBytes(4).toString('hex'), name, token: randomBytes(12).toString('hex'), socket: null, bot: true });
    }
    this.broadcast(room);
  }

  private packOf(room: Room): Pack {
    return this.packSet.packs.get(room.pack)!;
  }

  /** Host picks the theme pack in the lobby. Test bots are renamed to the new pack's characters. */
  setPack(room: Room, id: string): void {
    if (room.game) return;
    if (!this.packSet.packs.has(id) || id === room.pack) return;
    room.pack = id;
    const names = this.packOf(room).botNames;
    const humans = new Set(room.seats.filter((s) => !s.bot).map((s) => s.name.toLowerCase()));
    const free = names.filter((n) => !humans.has(n.toLowerCase()));
    room.seats.filter((s) => s.bot).forEach((s, i) => (s.name = free[i] ?? `Bot ${i + 1}`));
    this.broadcast(room);
  }

  removeSeat(room: Room, id: string): void {
    if (room.game && room.game.phase !== 'ended') return;
    room.seats = room.seats.filter((s) => s.id !== id);
    this.broadcast(room);
  }

  start(room: Room): string | null {
    const n = room.seats.length;
    if (n < this.balance.minPlayers) return `Need at least ${this.balance.minPlayers} players (have ${n}).`;
    room.game = createGame(
      room.seats.map((s) => ({ id: s.id, name: s.name })),
      { seed: randomInt(2 ** 31), balance: this.balance, reveal: room.reveal, text: this.packOf(room).engineText },
    );
    room.gamesPlayed++;
    this.enterPhase(room);
    return null;
  }

  /** Phase length in seconds for the current phase. */
  private phaseSeconds(g: GameState): number {
    const t = g.settings.timers;
    switch (g.phase) {
      case 'night':
        return t.nightSeconds;
      case 'morning':
        return t.morningSeconds;
      case 'discussion':
        return discussionSeconds(g);
      case 'vote':
        return t.voteSeconds;
      case 'tiebreak':
        return t.tiebreakSpeechSeconds * g.tiebreakIds.length + t.tiebreakVoteSeconds;
      case 'results':
        return t.resultsSeconds;
      default:
        return 0;
    }
  }

  private enterPhase(room: Room): void {
    const g = room.game!;
    if (room.timer) clearTimeout(room.timer);
    room.timer = null;
    room.deadline = null;
    if (g.phase !== 'ended') {
      const secs = this.phaseSeconds(g);
      room.deadline = Date.now() + secs * 1000;
      room.timer = setTimeout(() => this.timeout(room), secs * 1000);
      this.botsAct(room);
    }
    this.broadcast(room);
    this.maybeEarly(room);
  }

  private timeout(room: Room): void {
    const g = room.game;
    if (!g) return;
    if (g.phase === 'night') autofillNight(g);
    advance(g);
    this.enterPhase(room);
  }

  /** Host skip: ends the current phase now. */
  skip(room: Room): void {
    if (room.game && room.game.phase !== 'ended') this.timeout(room);
  }

  /** Ends night and votes as soon as everyone has acted. */
  private maybeEarly(room: Room): void {
    const g = room.game;
    if (!g) return;
    const done = (g.phase === 'night' && nightComplete(g)) || ((g.phase === 'vote' || g.phase === 'tiebreak') && votesComplete(g) && g.phase !== 'tiebreak');
    if (done) {
      // Small pause so the last tap registers on screen before the phase flips.
      if (room.timer) clearTimeout(room.timer);
      room.deadline = Date.now() + 1500;
      room.timer = setTimeout(() => this.timeout(room), 1500);
      this.broadcast(room);
    }
  }

  act(room: Room, seat: Seat, intent: Intent): string | null {
    const g = room.game;
    if (!g) return 'No game running';
    room.lastActive = Date.now();
    const r = submit(g, seat.id, intent);
    if (!r.ok) return r.error;
    this.broadcast(room);
    this.maybeEarly(room);
    return null;
  }

  /** Test bots act at random so one person can try the whole flow. */
  private botsAct(room: Room): void {
    const g = room.game!;
    const bots = room.seats.filter((s) => s.bot);
    if (!bots.length) return;
    if (g.phase === 'night') {
      for (const b of bots) {
        const p = getPlayer(g, b.id);
        if (!p?.alive) continue;
        const others = living(g).filter((o) => o.id !== p.id);
        const nonSpies = others.filter((o) => !isSpy(o));
        if (isSpy(p)) {
          const action = g.day === 1 ? 'frame' : 'offboard';
          const humanSpy = room.seats.find((s) => !s.bot && isSpy(getPlayer(g, s.id)!) && g.night.spy[s.id]);
          const copy = humanSpy ? g.night.spy[humanSpy.id] : null;
          submit(g, p.id, copy ? { type: 'spy', ...copy } : { type: 'spy', action, target: pick(g, nonSpies)?.id ?? null });
        }
      }
      autofillNight(g, new Set(bots.map((b) => b.id)));
    }
    if (g.phase === 'vote' || g.phase === 'tiebreak') {
      for (const b of bots) {
        const p = getPlayer(g, b.id);
        if (!p?.alive) continue;
        const pool = living(g).filter((o) => o.id !== p.id && (g.phase === 'vote' || g.tiebreakIds.includes(o.id)));
        submit(g, p.id, { type: 'vote', target: pick(g, pool)?.id ?? null });
      }
    }
  }

  setReveal(room: Room, reveal: RevealMode): void {
    if (room.game && room.game.phase !== 'ended') return;
    room.reveal = reveal;
    this.broadcast(room);
  }

  rematch(room: Room): void {
    if (room.timer) clearTimeout(room.timer);
    room.game = null;
    room.deadline = null;
    room.seats = room.seats.filter((s) => s.bot || s.socket);
    this.broadcast(room);
  }

  /** Sends every socket its own projection. */
  broadcast(room: Room): void {
    const g = room.game;
    const base = {
      code: room.code,
      reveal: room.reveal,
      pack: room.pack,
      gameNo: room.gamesPlayed,
      standoff: { speech: this.balance.timers.tiebreakSpeechSeconds, vote: this.balance.timers.tiebreakVoteSeconds },
      deadline: room.deadline,
      serverNow: Date.now(),
      lobby: room.seats.map((s) => ({ id: s.id, name: s.name, bot: s.bot, connected: s.bot || !!s.socket })),
      minPlayers: this.balance.minPlayers,
      maxPlayers: this.balance.maxPlayers,
      game: g ? publicView(g) : null,
    };
    const hostMsg = JSON.stringify({ t: 'state', role: 'host', ...base });
    for (const h of room.hosts) if (h.readyState === 1) h.send(hostMsg);
    for (const seat of room.seats) {
      if (!seat.socket || seat.socket.readyState !== 1) continue;
      seat.socket.send(JSON.stringify({ t: 'state', role: 'player', you: seat.id, ...base, me: g ? playerView(g, seat.id) : null }));
    }
  }
}
