/**
 * Rooms: one host screen (the TV), up to `maxPlayers` phones (12, or more in a pack with a bigger cast), one game at a time.
 * The server owns timers. Phones and TV only ever see their own projection of the state.
 */
import { randomBytes, randomInt } from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  advance,
  autofillNight,
  balanceForPack,
  createGame,
  dealAround,
  deckOf,
  discussionSeconds,
  getPlayer,
  isSpy,
  living,
  nightComplete,
  nightTasks,
  submit,
  votesComplete,
  type BalanceData,
} from '../engine/game.ts';
import { pick } from '../engine/rng.ts';
import { ALL_ROLES, ROLE_FACTION, type GameState, type Intent, type RevealMode, type Role } from '../engine/types.ts';
import { creditsFor } from '../engine/credits.ts';
import { createDirector, draw, type Director } from './director.ts';
import { playerView, publicView } from '../engine/views.ts';
import type { Pack, PackSet } from './packs.ts';
import { FREE_STORE, checkCode, expansionOf, lockedPacks, type Store } from './store.ts';

export interface Seat {
  id: string;
  name: string;
  token: string;
  socket: WebSocket | null;
  bot: boolean;
  /**
   * The character this seat plays: an index into the pack's cast (`portraits` / `botNames`).
   * No two seats share one. It carries the portrait, the death scene and the name the narrator says.
   */
  face: number;
}

export interface Room {
  code: string;
  hostToken: string;
  hosts: Set<WebSocket>;
  /**
   * Playtest desks: the hosts' own /admin pages. Only they are sent the fixed roles and the dealt roles;
   * the TV is a shared screen and never gets them. Design: design/playtest-roles.md.
   */
  desks: Set<WebSocket>;
  /** Playtest: seat id -> the role that seat is dealt in every game until it is cleared. Empty = fully random. */
  fixed: Record<string, Role>;
  /** True when the current game was dealt with at least one fixed role; the TV marks such a game. */
  rigged: boolean;
  seats: Seat[];
  reveal: RevealMode;
  /** Theme pack id: which story the room is playing. */
  pack: string;
  /** True when the host is the game's admin: every pack is open and the playtest desk works. Design: design/store.md. */
  admin: boolean;
  /** Admin only: look at the room as a host who has bought nothing, to check what players see. */
  freeView: boolean;
  /** Ids of the expansions this room's host has unlocked with a code. */
  owned: Set<string>;
  game: GameState | null;
  deadline: number | null;
  /** True while the current deadline was pulled forward because everyone still to act was away. */
  graced?: boolean;
  /** When the current phase ends if nobody shortens it: what a returning player's clock is measured against. */
  fullDeadline?: number | null;
  timer: NodeJS.Timeout | null;
  lastActive: number;
  gamesPlayed: number;
  /** Replays in a row since the room was last in the lobby. 0 for a game started from the lobby. */
  streak: number;
  /** Games won and played per seat since the room opened: tonight's standings. */
  scores: Record<string, { wins: number; games: number }>;
  /** True once the current game's result has been added to `scores`. */
  scored: boolean;
  /** Deals narrator lines and scenes so nothing repeats too soon, across replays too. */
  director: Director;
  /** The version of each story beat chosen for the current day (or for the lobby). Sent to every screen. */
  picks: Record<string, number>;
  /** The game day `picks` belongs to; 0 in the lobby. */
  picksDay: number;
  /** True while the TV is playing the story intro of a game that has been dealt but has not started its first night. */
  intro: boolean;
  /** The intro story this run of games is telling, and the chapter the current game opened with. */
  story: StoryCue | null;
  /** Which side won the previous game of this run; the next chapter's narrator refers to it. */
  lastWinner: 'spies' | 'employees' | null;
}

/** What the TV needs to tell a game's intro story. */
export interface StoryCue {
  /** The pack the story belongs to. */
  pack: string;
  /** Index into the pack's `stories`. */
  story: number;
  /** Chapter of that story, from 0. */
  chapter: number;
  /** The side that won the game before this one in the same run, if any. */
  after: 'spies' | 'employees' | null;
}

/**
 * Which chapter of a story a game opens with. `streak` is the number of replays so far in this run
 * (0 for a game started from the lobby), `cap` the replay cap (0 = none), `chapters` the story's length.
 * The last game before the cap always gets the final chapter, so the story ends when the run does;
 * the games before it never reach the finale early. Without a cap the story simply loops.
 */
export function chapterFor(streak: number, cap: number, chapters: number): number {
  if (chapters <= 1) return 0;
  if (!cap) return streak % chapters;
  if (streak >= cap) return chapters - 1;
  return Math.min(streak, chapters - 2);
}

/** Breath between the narrator finishing a scene and the next phase starting. */
const NARRATED_PAUSE_MS = 1200;

const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';

export class RoomManager {
  rooms = new Map<string, Room>();

  /**
   * `store` says which packs are sold (default: none, everything is free) and `codeSecret` seals the
   * unlock codes (empty: no code is accepted).
   */
  constructor(private balance: BalanceData, private packSet: PackSet, private store: Store = FREE_STORE, private codeSecret = '') {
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

  /**
   * Opens a room. `recent` is what this TV played in earlier rooms (beat -> versions, oldest first),
   * so a new game starts with lines and scenes it has not used lately.
   */
  createRoom(host: WebSocket, recent: Record<string, number[]> = {}): Room {
    const room: Room = {
      code: this.newCode(),
      hostToken: randomBytes(12).toString('hex'),
      hosts: new Set([host]),
      desks: new Set(),
      fixed: {},
      rigged: false,
      seats: [],
      reveal: this.balance.rules.defaultReveal,
      pack: this.packSet.defaultId,
      admin: false,
      freeView: false,
      owned: new Set(),
      game: null,
      deadline: null,
      timer: null,
      lastActive: Date.now(),
      gamesPlayed: 0,
      streak: 0,
      scores: {},
      scored: false,
      director: createDirector(randomInt(2 ** 31), recent),
      picks: {},
      picksDay: 0,
      intro: false,
      story: null,
      lastWinner: null,
    };
    this.rooms.set(room.code, room);
    this.cue(room);
    return room;
  }

  /**
   * Seats a phone. A phone that was here before gets its own seat back: by its saved token, or, when the
   * browser has forgotten that (a closed tab, a different browser, private browsing), by typing the same
   * name while that seat is not connected. A newcomer may sit down at any time; if a game is running they
   * wait and are dealt in when the next one starts.
   */
  join(room: Room, name: string, token: string | undefined, socket: WebSocket): { seat?: Seat; error?: string } {
    room.lastActive = Date.now();
    const clean = name.trim().replace(/\s+/g, ' ').slice(0, 18);
    const byToken = token ? room.seats.find((s) => s.token === token) : undefined;
    const byName = clean ? room.seats.find((s) => !s.bot && s.name.toLowerCase() === clean.toLowerCase()) : undefined;
    const existing = byToken ?? (byName && !this.online(byName) ? byName : undefined);
    if (existing) {
      const old = existing.socket;
      existing.socket = socket;
      // The seat has one phone at a time: the screen it was on before is let go.
      if (old && old !== socket) {
        try {
          // Told why, so the old screen does not reconnect and take the seat straight back.
          old.send('{"t":"replaced"}');
          old.close();
        } catch {
          /* already gone */
        }
      }
      this.broadcast(room);
      this.maybeEarly(room);
      return { seat: existing };
    }
    const max = this.balanceOf(room).maxPlayers;
    if (room.seats.length >= max) return { error: `This room is full (${max} players).` };
    if (!clean) return { error: 'Enter a name' };
    if (byName) return { error: 'That name is taken in this room. If that is you on another screen, close it there, wait ten seconds and try again.' };
    if (room.seats.some((s) => s.name.toLowerCase() === clean.toLowerCase())) return { error: 'That name is taken in this room' };
    // Until they choose, a player is dealt a character from the far end of the cast, away from the test bots.
    const seat: Seat = { id: randomBytes(4).toString('hex'), name: clean, token: randomBytes(12).toString('hex'), socket, bot: false, face: this.freeFace(room, true) };
    room.seats.push(seat);
    this.broadcast(room);
    return { seat };
  }

  /** True when a seat's phone is connected right now. Test bots are always here. */
  private online(seat: Seat): boolean {
    return seat.bot || (!!seat.socket && seat.socket.readyState === 1);
  }

  /** A phone's connection closed. The seat stays; the game stops waiting for it (see maybeEarly). */
  left(room: Room, seat: Seat, socket: WebSocket): void {
    if (seat.socket !== socket) return;
    seat.socket = null;
    this.broadcast(room);
    this.maybeEarly(room);
  }

  addBots(room: Room, count: number): void {
    for (let i = 0; i < count && room.seats.length < this.balanceOf(room).maxPlayers; i++) {
      const bot: Seat = { id: randomBytes(4).toString('hex'), name: '', token: randomBytes(12).toString('hex'), socket: null, bot: true, face: this.freeFace(room, false) };
      room.seats.push(bot);
      this.nameBot(room, bot);
    }
    this.broadcast(room);
  }

  /** A character nobody in the room is playing yet, searched from the start of the cast or from its end. */
  private freeFace(room: Room, fromEnd: boolean): number {
    const size = Math.max(1, this.packOf(room).botNames.length);
    const taken = new Set(room.seats.map((s) => s.face));
    for (let i = 0; i < size; i++) {
      const f = fromEnd ? size - 1 - i : i;
      if (!taken.has(f)) return f;
    }
    return room.seats.length % size;
  }

  /** A test bot is named after the character it plays, unless a person typed that very name. */
  private nameBot(room: Room, bot: Seat): void {
    const name = this.packOf(room).botNames[bot.face];
    const clash = !name || room.seats.some((s) => s !== bot && s.name.toLowerCase() === name.toLowerCase());
    bot.name = clash ? `Bot ${room.seats.indexOf(bot) + 1}` : name;
  }

  /**
   * A player chooses their character in the lobby. A character another person holds is taken; one held
   * by a test bot can be claimed, and the bot moves to the character the player just left.
   */
  pickFace(room: Room, seat: Seat, face: number): string | null {
    if (room.game) return 'Characters are chosen in the lobby, before the game starts.';
    const cast = this.packOf(room).botNames;
    if (!Number.isInteger(face) || face < 0 || face >= cast.length) return 'No such character.';
    if (seat.face === face) return null;
    room.lastActive = Date.now();
    const holder = room.seats.find((s) => s !== seat && s.face === face);
    if (holder && !holder.bot) return `${holder.name} is already playing ${cast[face]}. Pick someone else.`;
    const old = seat.face;
    seat.face = face;
    if (holder) {
      holder.face = old;
      this.nameBot(room, holder);
    }
    this.broadcast(room);
    return null;
  }

  private packOf(room: Room): Pack {
    return this.packSet.packs.get(room.pack)!;
  }

  /** The balance data the room's pack plays with: a pack may seat more players than the shared limit (pack.json `players`). */
  private balanceOf(room: Room): BalanceData {
    return balanceForPack(this.balance, this.packOf(room).players);
  }

  /**
   * Host picks the theme pack in the lobby. Everyone keeps their place in the cast, so they become the
   * new pack's character in that place, and test bots are renamed to match.
   */
  setPack(room: Room, id: string): string | null {
    if (room.game) return null;
    if (!this.packSet.packs.has(id) || id === room.pack) return null;
    if (this.locked(room).includes(id)) {
      const x = expansionOf(this.store, id)!;
      return `${this.packSet.packs.get(id)!.name} is part of the ${x.name}. Unlock it to play.`;
    }
    // A table bigger than the other pack seats stays where it is: nobody is dropped by a change of story.
    const next = this.packSet.packs.get(id)!;
    const max = balanceForPack(this.balance, next.players).maxPlayers;
    if (room.seats.length > max) return `${next.name} seats up to ${max} players, and ${room.seats.length} are at this table. Remove ${room.seats.length - max} to switch.`;
    this.switchPack(room, id);
    return null;
  }

  /** The packs this room may not play: those of expansions its host does not own. An admin owns everything. */
  locked(room: Room): string[] {
    if (room.admin && !room.freeView) return [];
    return lockedPacks(this.store, room.owned);
  }

  /** Marks the room's host as the game's admin. */
  grantAdmin(room: Room): void {
    if (room.admin) return;
    room.admin = true;
    this.broadcast(room);
  }

  /**
   * Admin only: turns the free player's view on or off. In that view the room has exactly what its
   * codes unlocked, so the admin sees the locked packs as a new player would. Lobby only.
   */
  setFreeView(room: Room, on: boolean): string | null {
    if (!room.admin) return 'Only the game admin can switch views.';
    if (room.game) return 'Switch views from the lobby, between games.';
    room.freeView = on;
    if (this.locked(room).includes(room.pack)) this.switchPack(room, this.packSet.defaultId);
    else this.broadcast(room);
    return null;
  }

  /** Host types an unlock code. Returns the expansion it opened, or why it did not. */
  redeem(room: Room, code: string): { expansion?: string; error?: string } {
    const id = checkCode(this.codeSecret, this.store, code);
    if (!id) return { error: 'That code was not recognised. Check it against your receipt and try again.' };
    room.owned.add(id);
    this.broadcast(room);
    return { expansion: id };
  }

  /** Quietly applies the codes a returning host's browser remembered; ones that no longer check out are ignored. */
  restore(room: Room, codes: string[]): void {
    for (const c of codes) {
      const id = checkCode(this.codeSecret, this.store, c);
      if (id) room.owned.add(id);
    }
  }

  private switchPack(room: Room, id: string): void {
    room.pack = id;
    const size = this.packOf(room).botNames.length;
    // A pack with a smaller cast: anyone whose place does not exist there is dealt a free character.
    for (const s of room.seats) if (s.face >= size) ((s.face = -1), (s.face = this.freeFace(room, !s.bot)));
    for (const s of room.seats) if (s.bot) this.nameBot(room, s);
    room.picks = {};
    this.cue(room);
    this.broadcast(room);
  }

  removeSeat(room: Room, id: string): void {
    // A player in the running game keeps their seat; someone waiting for the next game can be removed.
    if (room.game && room.game.phase !== 'ended' && getPlayer(room.game, id)) return;
    room.seats = room.seats.filter((s) => s.id !== id);
    delete room.scores[id];
    delete room.fixed[id];
    this.broadcast(room);
  }

  /**
   * Playtest desk: fixes the role a seat is dealt from the next game on, or (with `role` null) returns
   * the seat to the random deal. Allowed at any time; a game already running is not changed.
   */
  fixRole(room: Room, id: string, role: Role | null): string | null {
    if (!room.seats.some((s) => s.id === id)) return 'That player is no longer in the room.';
    if (role !== null && !ALL_ROLES.includes(role)) return 'No such role.';
    room.lastActive = Date.now();
    if (role === null) delete room.fixed[id];
    else room.fixed[id] = role;
    this.broadcast(room);
    return null;
  }

  /** Playtest desk: every seat goes back to the random deal. */
  clearFixed(room: Room): void {
    room.fixed = {};
    this.broadcast(room);
  }

  /** The fixed roles of seats still in the room. */
  private fixedNow(room: Room): Record<string, Role> {
    const out: Record<string, Role> = {};
    for (const s of room.seats) if (room.fixed[s.id]) out[s.id] = room.fixed[s.id];
    return out;
  }

  /**
   * Whether the fixed roles can be dealt to the players seated right now, in plain words for the host,
   * or null when they can (or when there are too few players to tell yet).
   */
  fixedProblem(room: Room): string | null {
    const fixed = Object.values(this.fixedNow(room));
    const preset = this.balanceOf(room).presets[String(room.seats.length)];
    if (!fixed.length || !preset) return null;
    const r = dealAround(deckOf(preset), fixed);
    if (r.ok || !r.problem) return null;
    const f = this.packOf(room).factions;
    const side = r.problem.hidden ? (f?.spies ?? 'hidden side') : 'other';
    return `Playtest roles: ${r.problem.asked} players are set to ${side} roles, but a ${room.seats.length}-player game has ${r.problem.seats} ${r.problem.seats === 1 ? 'seat' : 'seats'} for them. Change one on the playtest desk.`;
  }

  /** Starts a game from the lobby. This is a fresh run: the replay count goes back to zero. */
  start(room: Room): string | null {
    if (room.game) return 'A game is already running.';
    room.streak = 0;
    room.lastWinner = null;
    return this.deal(room);
  }

  /** Replays allowed in a row before the room returns to the lobby; 0 means no limit. */
  private replayCap(): number {
    return Math.max(0, this.balance.replay?.maxInARow ?? 0);
  }

  /**
   * Play again: the same lobby goes straight into a new game with new roles, no re-joining.
   * Allowed only from the end screen, and only until the replay cap is reached. Players who are away
   * keep their seat, because a phone that fell asleep can come back at any time.
   */
  playAgain(room: Room): string | null {
    if (!room.game || room.game.phase !== 'ended') return 'Play again is offered when a game has ended.';
    const cap = this.replayCap();
    if (cap && room.streak >= cap) return 'That is enough replays in a row. Head back to the lobby to start a fresh run.';
    room.streak++;
    const e = this.deal(room);
    if (e) room.streak--;
    return e;
  }

  /** Deals a new game to everyone seated and enters its first night. */
  private deal(room: Room): string | null {
    const n = room.seats.length;
    if (n < this.balance.minPlayers) return `Need at least ${this.balance.minPlayers} players (have ${n}).`;
    const problem = this.fixedProblem(room);
    if (problem) return problem;
    // Belt and braces: a room can only be on a locked pack if something slipped past setPack.
    if (this.locked(room).includes(room.pack)) return `${this.packOf(room).name} needs the expansion. Pick another pack or unlock it.`;
    const fixed = this.fixedNow(room);
    room.game = createGame(
      room.seats.map((s) => ({ id: s.id, name: s.name })),
      { seed: randomInt(2 ** 31), balance: this.balanceOf(room), reveal: room.reveal, text: this.packOf(room).engineText, rules: this.packOf(room).rules, fixed },
    );
    room.rigged = Object.keys(fixed).length > 0;
    room.gamesPlayed++;
    room.scored = false;
    room.picks = {};
    this.beginIntro(room);
    return null;
  }

  /**
   * Opens a freshly dealt game with the story intro on the TV, if the pack has stories and intros are
   * switched on; otherwise goes straight to the first night. A game started from the lobby begins a new
   * story; Play again continues the same story with its next chapter. Nobody can act during the intro,
   * and it always ends: when the TV reports the story told, when the host skips it, or after
   * `intro.maxSeconds` at the latest.
   */
  private beginIntro(room: Room): void {
    const cfg = this.balance.intro;
    const chapters = this.packOf(room).storyChapters ?? [];
    if (room.timer) clearTimeout(room.timer);
    room.timer = null;
    room.intro = false;
    if (!cfg?.enabled || !chapters.some((n) => n > 0)) {
      room.story = null;
      this.enterPhase(room);
      return;
    }
    let story = room.story && room.story.pack === room.pack && room.streak > 0 ? room.story.story : -1;
    if (story < 0 || !chapters[story]) story = draw(room.director, `${room.pack}/stories`, chapters.length);
    room.story = { pack: room.pack, story, chapter: chapterFor(room.streak, this.replayCap(), chapters[story]), after: room.streak > 0 ? room.lastWinner : null };
    room.intro = true;
    const ms = Math.max(5, cfg.maxSeconds) * 1000;
    room.deadline = Date.now() + ms;
    room.fullDeadline = room.deadline;
    room.graced = false;
    room.timer = setTimeout(() => this.endIntro(room), ms);
    this.cue(room);
    this.broadcast(room);
  }

  /** Ends the story intro, if one is playing, and starts the first night. */
  endIntro(room: Room): void {
    if (!room.intro || !room.game) return;
    room.intro = false;
    this.enterPhase(room);
  }

  /** Phase length in seconds for the current phase. */
  private phaseSeconds(g: GameState): number {
    const t = g.settings.timers;
    switch (g.phase) {
      case 'night':
        // The first night is longer: the narrator explains the game and everyone reads a new role.
        return g.day === 1 ? (t.firstNightSeconds ?? t.nightSeconds) : t.nightSeconds;
      case 'morning':
        return t.morningSeconds;
      case 'discussion':
        return discussionSeconds(g);
      case 'vote':
        return t.voteSeconds;
      case 'tiebreak':
        return (t.tiebreakIntroSeconds ?? 0) + t.tiebreakSpeechSeconds * g.tiebreakIds.length + t.tiebreakVoteSeconds;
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
      room.fullDeadline = room.deadline;
      room.graced = false;
      room.timer = setTimeout(() => this.timeout(room), secs * 1000);
      this.botsAct(room);
    } else this.score(room);
    this.cue(room);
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

  /**
   * The TV reports that the narrator has finished telling a scene. The morning and the vote results
   * are scenes nobody acts in, so the game moves on as soon as they have been told, instead of sitting
   * on a fixed clock. Their timers in balance.json stay as the upper limit (a TV with no sound, a
   * closed tab). `phase` and `day` name the scene that was told, so a late report cannot skip a new one.
   */
  narrated(room: Room, phase: string, day: number): void {
    const g = room.game;
    if (phase === 'intro') {
      // The TV has finished telling the intro story of this game (`day` carries the game number).
      if (room.intro && day === room.gamesPlayed) this.endIntro(room);
      return;
    }
    if (!g || room.intro || g.phase !== phase || g.day !== day) return;
    if (g.phase !== 'morning' && g.phase !== 'results') return;
    const soon = Date.now() + NARRATED_PAUSE_MS;
    if (room.deadline !== null && room.deadline <= soon) return;
    if (room.timer) clearTimeout(room.timer);
    room.deadline = soon;
    room.timer = setTimeout(() => this.timeout(room), NARRATED_PAUSE_MS);
    this.broadcast(room);
  }

  /** Host skip: ends the current phase now. During the story intro it ends the intro instead. */
  skip(room: Room): void {
    if (room.intro) return this.endIntro(room);
    if (room.game && room.game.phase !== 'ended') this.timeout(room);
  }

  /**
   * Ends night and votes as soon as everyone has acted. Players whose phone is not connected (asleep,
   * out of Wi-Fi range, gone home) do not hold the room up: once everyone who is here has acted, the
   * phase ends after a short grace (`awayGraceSeconds`), long enough for a phone that is waking up.
   */
  private maybeEarly(room: Room): void {
    const g = room.game;
    if (!g || room.intro || (g.phase !== 'night' && g.phase !== 'vote')) return;
    const done = g.phase === 'night' ? nightComplete(g) : votesComplete(g);
    let wait = 1500; // Small pause so the last tap registers on screen before the phase flips.
    if (!done) {
      const pending = living(g).filter((p) => (g.phase === 'night' ? nightTasks(g, p.id).length > 0 : !g.ballots[p.id]));
      const here = pending.filter((p) => {
        const seat = room.seats.find((s) => s.id === p.id);
        return !!seat && this.online(seat);
      });
      if (here.length) {
        // Someone who was away came back while the room was about to move on without them: they get
        // a fair moment to act (`rejoinSeconds`), never more than the phase had left anyway.
        if (room.graced) {
          room.graced = false;
          const back = Math.min(room.fullDeadline ?? Infinity, Date.now() + Math.max(1, g.settings.timers.rejoinSeconds ?? 15) * 1000);
          if (room.timer) clearTimeout(room.timer);
          room.deadline = back;
          room.timer = setTimeout(() => this.timeout(room), Math.max(0, back - Date.now()));
          this.broadcast(room);
        }
        return;
      }
      wait = Math.max(1, g.settings.timers.awayGraceSeconds ?? 8) * 1000;
      room.graced = true;
    } else room.graced = false;
    const soon = Date.now() + wait;
    if (room.deadline !== null && room.deadline <= soon) return;
    if (room.timer) clearTimeout(room.timer);
    room.deadline = soon;
    room.timer = setTimeout(() => this.timeout(room), wait);
    this.broadcast(room);
  }

  act(room: Room, seat: Seat, intent: Intent): string | null {
    const g = room.game;
    if (!g) return 'No game running';
    if (room.intro) return 'The story is still being told. Watch the big screen.';
    room.lastActive = Date.now();
    const r = submit(g, seat.id, intent);
    if (!r.ok) return r.error;
    // Test bots on the hidden team follow a human teammate's pick, open or locked, so one person can try the flow.
    if (intent.type === 'spy' && g.phase === 'night') {
      for (const b of room.seats.filter((s) => s.bot)) {
        const bp = getPlayer(g, b.id);
        if (bp?.alive && isSpy(bp)) g.night.spy[b.id] = { action: intent.action, target: g.night.spy[seat.id]?.target ?? null, locked: true };
      }
    }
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
          const humanSpy = room.seats.find((s) => {
            const hp = s.bot ? undefined : getPlayer(g, s.id); // a seat waiting for the next game has no player
            return !!hp && isSpy(hp) && g.night.spy[s.id];
          });
          const copy = humanSpy ? g.night.spy[humanSpy.id] : null;
          submit(g, p.id, copy ? { type: 'spy', action: copy.action, target: copy.target } : { type: 'spy', action, target: pick(g, nonSpies)?.id ?? null });
        }
      }
      // Test bots answer the survey for real, so a host trying the game alone still gets credits.
      const survey = this.packOf(room).surveyAnswers ?? [];
      if (survey.length) {
        for (const b of bots) {
          if (!nightTasks(g, b.id).includes('survey')) continue;
          const q = randomInt(survey.length);
          if (survey[q]?.length) submit(g, b.id, { type: 'survey', q, answer: survey[q][randomInt(survey[q].length)] });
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

  /** Back to the lobby after a game. Seats of players who left are dropped, and the replay count resets. */
  rematch(room: Room): void {
    if (room.timer) clearTimeout(room.timer);
    room.timer = null;
    room.game = null;
    room.deadline = null;
    room.intro = false;
    room.story = null;
    room.lastWinner = null;
    room.streak = 0;
    room.seats = room.seats.filter((s) => this.online(s));
    for (const id of Object.keys(room.scores)) if (!room.seats.some((s) => s.id === id)) delete room.scores[id];
    room.picks = {};
    this.cue(room);
    this.broadcast(room);
  }

  /** Adds a finished game to tonight's standings, once. A win is your side winning, or the solo win. */
  private score(room: Room): void {
    const g = room.game;
    if (!g || g.phase !== 'ended' || room.scored) return;
    room.scored = true;
    room.lastWinner = g.winner === 'spies' || g.winner === 'employees' ? g.winner : null;
    for (const p of g.players) {
      const s = (room.scores[p.id] ??= { wins: 0, games: 0 });
      s.games++;
      if (ROLE_FACTION[p.role] === g.winner || g.seekerWinners.includes(p.id)) s.wins++;
    }
  }

  /**
   * Asks the director for the version of every narrator line and scene the current story beat needs.
   * A beat keeps its pick for the whole day, so the TV can repeat a line on screen after it was spoken.
   * The beats named here mirror what src/client/tv.ts presents; a beat missing here still plays, the
   * TV just falls back to its own per-game shuffle for it.
   */
  private cue(room: Room): void {
    const g = room.game;
    const day = g ? g.day : 0;
    if (day !== room.picksDay) {
      room.picks = {};
      room.picksDay = day;
    }
    const want: string[] = [];
    // The first time anyone is eliminated in a game, the narrator explains what ghosts may do.
    const firstOut = !!g && g.players.filter((p) => !p.alive).length === 1;
    if (!g) want.push('intro', 'howToJoin', 'lobbyReady');
    else if (room.intro) {
      if (room.story?.after) want.push(room.story.after === 'spies' ? 'storyAfterSpies' : 'storyAfterEmployees');
    } else if (g.phase === 'night') {
      want.push(g.day === 1 ? 'orientation' : 'night', 'art:night', 'nightNudge');
      const cap = this.replayCap();
      // A game that opened with a story chapter has already been told it is a replay.
      if (g.day === 1 && room.streak > 0 && !room.story) want.push(cap && room.streak >= cap ? 'lastRound' : 'replay');
      want.push('roles', 'nightHow', 'nightGo');
    } else if (g.phase === 'morning') {
      const m = g.morning;
      want.push(m?.offboarded ? 'offboarded' : m?.protectedSave ? 'saved' : g.day === 1 ? 'firstMorning' : 'quiet', 'art:morning');
      if (m?.outage) want.push('outage');
      if (m?.silenced) want.push('silenced');
      if (m?.offboarded && firstOut) want.push('ghostHow');
    } else if (g.phase === 'discussion') want.push('discussion', 'art:day', 'discussHow', 'discussGo', 'discussWarn');
    else if (g.phase === 'vote') want.push('vote', 'art:day', 'voteHow');
    else if (g.phase === 'tiebreak') want.push('tie', 'floorGo', 'tieRevote');
    else if (g.phase === 'results') {
      const v = g.lastVote;
      if (v?.eliminated) want.push(v.seekerWin ? 'seeker' : 'fired', 'art:votedOut');
      else want.push(v?.noElimination === 'second_tie' ? 'secondTie' : 'tooFew');
      if (v?.leaks.length) want.push('leak');
      if (v?.eliminated && firstOut) want.push('ghostHow');
    } else if (g.phase === 'ended') want.push(g.winner === 'spies' ? 'spyWin' : 'employeeWin', 'credits', 'again', 'capReached');
    const variants = this.packOf(room).variants;
    for (const beat of want) {
      if (beat in room.picks || !variants[beat]) continue;
      room.picks[beat] = draw(room.director, `${room.pack}/${beat}`, variants[beat]);
    }
  }

  /** Sends every socket its own projection. */
  broadcast(room: Room): void {
    const g = room.game;
    const base = {
      code: room.code,
      reveal: room.reveal,
      pack: room.pack,
      gameNo: room.gamesPlayed,
      standoff: { intro: this.balance.timers.tiebreakIntroSeconds ?? 0, speech: this.balance.timers.tiebreakSpeechSeconds, vote: this.balance.timers.tiebreakVoteSeconds },
      deadline: room.deadline,
      serverNow: Date.now(),
      lobby: room.seats.map((s) => ({ id: s.id, name: s.name, bot: s.bot, face: s.face, connected: this.online(s), wins: room.scores[s.id]?.wins ?? 0, games: room.scores[s.id]?.games ?? 0 })),
      picks: room.picks,
      intro: room.intro,
      story: room.game ? room.story : null,
      replay: { streak: room.streak, max: this.replayCap() },
      minPlayers: this.balance.minPlayers,
      maxPlayers: this.balanceOf(room).maxPlayers,
      // Everyone may know that roles were fixed (so nobody can do it on the quiet); only the desk knows which.
      playtest: { set: Object.keys(this.fixedNow(room)).length, thisGame: !!g && room.rigged },
      game: g ? publicView(g) : null,
      credits: g ? creditsFor(g, this.balance.credits) : null,
    };
    // Host screens only: what this room may play. Phones never need it; guests play whatever the host picks.
    const store = { admin: room.admin, freeView: room.freeView, owned: [...room.owned], locked: this.locked(room), codes: !!this.codeSecret };
    const hostMsg = JSON.stringify({ t: 'state', role: 'host', ...base, store });
    for (const h of room.hosts) if (h.readyState === 1 && !room.desks.has(h)) h.send(hostMsg);
    if (room.desks.size) {
      const dealt: Record<string, Role> = {};
      if (g) for (const p of g.players) dealt[p.id] = p.role;
      const size = this.balanceOf(room).presets[String(room.seats.length)];
      const desk = { fixed: this.fixedNow(room), problem: this.fixedProblem(room), dealt: g ? dealt : null, preset: size ?? null };
      const deskMsg = JSON.stringify({ t: 'state', role: 'host', ...base, store, desk });
      for (const d of room.desks) if (d.readyState === 1) d.send(deskMsg);
    }
    for (const seat of room.seats) {
      if (!seat.socket || seat.socket.readyState !== 1) continue;
      seat.socket.send(JSON.stringify({ t: 'state', role: 'player', you: seat.id, ...base, me: g ? playerView(g, seat.id) : null }));
    }
  }
}
