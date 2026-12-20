/** Shared browser helpers for the TV and phone screens. */
import type { PlayerView, PublicView } from '../engine/views.ts';
import type { RevealMode, Role } from '../engine/types.ts';
import type { CreditsCue } from '../engine/credits.ts';

export interface ServerState {
  t: 'state';
  role: 'host' | 'player';
  code: string;
  reveal: RevealMode;
  /** Theme pack id the room is playing. */
  pack: string;
  /** Games started in this room so far. Only used to vary which narrator lines and scenes come up. */
  gameNo: number;
  /** Standoff clock: seconds of narrator introduction, seconds each tied player gets to speak, then seconds to revote. */
  standoff: { intro: number; speech: number; vote: number };
  deadline: number | null;
  serverNow: number;
  /** Everyone seated, with tonight's standings: games won and played in this room. */
  lobby: { id: string; name: string; bot: boolean; /** The character they play: an index into the pack's cast. */ face: number; connected: boolean; wins: number; games: number }[];
  /** The server's choice of narrator line and scene version per story beat, for the current day. */
  picks: Record<string, number>;
  /** Replays played in a row in this lobby, and how many are allowed (0 = no limit). */
  replay: { streak: number; max: number };
  /** True while the TV plays the story intro of a game that has been dealt; nobody acts until it ends. */
  intro?: boolean;
  /** The intro story the current game opened with: index into the pack's `stories`, chapter from 0, and who won the game before. */
  story?: { pack: string; story: number; chapter: number; after: 'spies' | 'employees' | null } | null;
  minPlayers: number;
  maxPlayers: number;
  /** Playtest roles (design/playtest-roles.md): how many seats have a fixed role, and whether the running game was dealt with any. */
  playtest?: { set: number; thisGame: boolean };
  /** Sent to a playtest desk (/admin) only: the fixed roles, why they cannot be dealt (if so), the running game's roles, and this game size's deck. */
  desk?: { fixed: Record<string, Role>; problem: string | null; dealt: Record<string, Role> | null; preset: Record<Role, number> | null };
  /**
   * Sent to host screens only (design/store.md): whether this host is the game admin, whether the admin
   * is looking at the free player's view, the expansions unlocked by code, the pack ids this room may not
   * play, and whether unlock codes are switched on.
   */
  store?: { admin: boolean; freeView: boolean; owned: string[]; locked: string[]; codes: boolean };
  game: PublicView | null;
  /** Once a game has ended: the survey answers the TV shows in the credits. Design: design/credits.md. */
  credits?: CreditsCue | null;
  you?: string;
  me?: PlayerView | null;
}

export interface RoleInfo {
  name: string;
  faction: string;
  ability: string;
  goal: string;
  flavor: string;
}

export type Narration = Record<string, string[]> & {
  surveyAnswers: string[][];
  buzzwords: string[];
  /** Lines recorded once per character, with {name} for the character's name: clip `cast-<kind>-<portrait>`. */
  cast: Record<string, string>;
  /** What the narrator says when an eliminated player's role is revealed, per role: clip `reveal-<role>`. */
  reveal: Record<string, string>;
  /** Intro stories: one is told per run of games, a chapter per game. Clip `story-<id>-<chapter>-<line>`. */
  stories?: Story[];
};

/** A serial story the narrator tells in the animated intro, one chapter per game of a run. Design: design/intro.md. */
export interface Story {
  id: string;
  title: string;
  chapters: { title: string; lines: string[] }[];
}

/** One shot of a pack's intro animation: a piece of art, the effect drawn over it, and how the camera moves. */
export interface IntroShot {
  art: string;
  fx?: 'rain' | 'dust' | 'fog' | 'scan';
  move?: 'push' | 'pan';
}

/** A pack's own words for the end-of-game credits. Design: design/credits.md. */
export interface PackCredits {
  /** Art behind the credits, by name; defaults to the pack's title art. */
  art: string;
  /** Small line above the title. */
  kicker: string;
  title: string;
  /** Line under the title. */
  sub: string;
  /** Above each question: "Night {day}". */
  asked: string;
  /** Heading of the cast list that follows the answers. */
  castTitle: string;
  /** Joke small print after the answers, one line each, in the manner of film credits. */
  fine: string[];
  /** The last card. */
  end: string;
  /** The button that leaves the credits early. */
  skip: string;
  /** The end-screen button that rolls them again. */
  again: string;
}

/** A theme pack as the browser sees it: pack.json plus its roles and narration. Schema: design/packs.md. */
export interface Pack {
  id: string;
  name: string;
  tagline: string;
  loading: string;
  /** Looping or one-shot music per scene; empty for a pack without a soundtrack. */
  music: Partial<Record<'lobby' | 'night' | 'day' | 'spiesWin' | 'employeesWin' | 'intro' | 'credits', string>>;
  /** The animated intro's establishing shots, shown in turn before the cast and the title. */
  intro?: { shots: IntroShot[] };
  /** Words and art of the end-of-game credits; a pack without it gets plain defaults. Design: design/credits.md. */
  credits?: Partial<PackCredits>;
  /** CSS variable overrides, e.g. {"--red": "#c8362b"}. */
  theme: Record<string, string>;
  factions: Record<string, string>;
  portraits: string[];
  /** The characters' names, in the same order as `portraits`. Every player plays one; test bots are named after them. */
  botNames: string[];
  art: { title: string; lobby: string; night: string | string[]; morning: string | string[]; day: string | string[]; votedOut: string | string[]; deaths: string[]; spiesWin: string; employeesWin: string;
    /** Cast members (portrait names) who have their own death scene, `death-<name>`. Others get one of `deaths`. */
    characterDeaths?: string[];
    /** Which part of the title art the wide TV lobby banner shows, as a CSS object-position ("50% 14%").
     *  The banner is a thin strip of a 3:2 picture, so each pack aims it at its own faces. */
    titleFocus?: string };
  ui: Record<string, string>;
  roles: Record<Role, RoleInfo>;
  narr: Narration;
}

const json = (url: string) => fetch(url).then((r) => r.json());
const packCache = new Map<string, Promise<Pack>>();

/** Loads a theme pack once and remembers it. */
export function loadPack(id: string): Promise<Pack> {
  let p = packCache.get(id);
  if (!p) {
    const dir = `/data/packs/${encodeURIComponent(id)}`;
    p = Promise.all([json(`${dir}/pack.json`), json(`${dir}/roles.json`), json(`${dir}/narration.json`)]).then(([meta, roles, narr]) => ({ ...meta, roles, narr }) as Pack);
    packCache.set(id, p);
  }
  return p;
}

/** Every pack on offer, in picker order, plus the default one. */
export async function loadPackList(): Promise<{ defaultId: string; packs: Pack[] }> {
  const index = (await json('/data/packs/index.json')) as { default: string; packs: string[] };
  return { defaultId: index.default, packs: await Promise.all(index.packs.map(loadPack)) };
}

/** A paid set of packs, as data/store.json lists it. Design: design/store.md. */
export interface Expansion {
  id: string;
  name: string;
  price: string;
  blurb: string;
  packs: string[];
}

/** What is sold, and where: data/store.json. */
export async function loadStore(): Promise<{ buyUrl: string; expansions: Expansion[] }> {
  try {
    const s = await json('/data/store.json');
    return { buyUrl: String(s.buyUrl ?? ''), expansions: s.expansions ?? [] };
  } catch {
    return { buyUrl: '', expansions: [] };
  }
}

const ADMIN_KEY = 'mf-admin';
const CODES_KEY = 'mf-codes';

/**
 * The owner's admin key, remembered by this browser. It arrives once on the address (`?admin=...`) and is
 * taken off it straight away, so it is not left on screen or in a shared link.
 */
export function adminKey(): string | undefined {
  try {
    const q = new URLSearchParams(location.search);
    const given = q.get('admin');
    if (given !== null) {
      if (given) localStorage.setItem(ADMIN_KEY, given);
      else localStorage.removeItem(ADMIN_KEY);
      q.delete('admin');
      history.replaceState(null, '', location.pathname + (q.size ? `?${q}` : ''));
    }
    return localStorage.getItem(ADMIN_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

/** The unlock codes this browser has redeemed, so the expansion is still there next time. */
export function savedCodes(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(CODES_KEY) ?? '[]');
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

export function saveCode(code: string): void {
  try {
    localStorage.setItem(CODES_KEY, JSON.stringify([...new Set([...savedCodes(), code])].slice(-10)));
  } catch {
    /* Private browsing: the code works until this tab closes. */
  }
}

let current: Pack | null = null;

/** Makes `pack` the look of this page: colours, fonts (by body[data-pack]) and portraits. */
export function applyPack(pack: Pack): void {
  const root = document.documentElement;
  for (const k of Object.keys(current?.theme ?? {})) root.style.removeProperty(k);
  for (const [k, v] of Object.entries(pack.theme ?? {})) root.style.setProperty(k, v);
  document.body.dataset.pack = pack.id;
  // The browser's own bars (address bar, status bar on a phone) take the pack's background colour.
  const bg = pack.theme?.['--bg'];
  if (bg) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);
  document.title = `Mandatory Fun: ${pack.name}`;
  current = pack;
}

/** URL of a piece of the current pack's art. */
export function artUrl(name: string, pack: Pack | null = current): string {
  return `/packs/${pack?.id ?? 'corporate-hell'}/art/${name}.webp`;
}

/** A themed UI string from the current pack, with {placeholders} filled in. Values are inserted as given. */
export function ui(key: string, vars: Record<string, string | number> = {}): string {
  let text = current?.ui[key] ?? key;
  for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
  return text;
}

/** Like ui(), but escapes the template and wraps each (already escaped) value in <b>. */
export function uiHtml(key: string, vars: Record<string, string>): string {
  let text = esc(current?.ui[key] ?? key);
  for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, `<b>${v}</b>`);
  return text;
}

/** The current pack's name for a side. */
export function factionLabel(faction: string): string {
  return current?.factions[faction] ?? faction;
}

/** Stable pick: the same day and key give the same line on every screen. */
export function line(narr: Narration, key: string, seed: number, vars: Record<string, string> = {}): string {
  const list = narr[key] ?? [''];
  let text = list[Math.abs(seed) % list.length] ?? '';
  for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, v);
  return clean(text);
}

/** Removes the narrator's [audio direction] tags, which are for the voice recording only. */
export function clean(text: string): string {
  return text.replace(/\[[^\]]*\]\s*/g, '').replace(/\.\.\.\s+(?=[a-z])/g, '... ').trim();
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

const COLORS = ['#f4b23e', '#4aa3ff', '#3fbf7f', '#d65ce6', '#ff8a5c', '#7fd6e6', '#c9e65c', '#ff6b9a', '#a58cff', '#e6c95c', '#5ce6b0', '#ffa3a3'];

/** The character each seat plays, by lobby position, as the server last reported it. */
let seatFaces: number[] = [];

/** Tells the name and portrait helpers who plays which character. Call with every state from the server. */
export function setCast(lobby: { face?: number }[]): void {
  seatFaces = lobby.map((p) => (typeof p.face === 'number' ? p.face : -1));
}

/**
 * A player's portrait on a coloured disc, with their initials underneath in case the art is missing.
 * Characters are cosmetic: each player picks one in the lobby (or is dealt one), and it carries no game information.
 */
export function avatar(name: string, idx: number): string {
  const initials = name.split(/\s+/).map((w) => w[0] ?? '').join('').slice(0, 2).toUpperCase();
  const i = Math.max(0, idx);
  const face = faceOf(name, idx);
  const img = face ? `<img src="${artUrl(`portrait-${face}`)}" alt="" onerror="this.remove()">` : '';
  return `<span class="avatar" style="background:${COLORS[i % COLORS.length]}">${esc(initials)}${img}</span>`;
}

/** Which cast member's face a player wears (the portrait name), or null when the pack has no portraits. */
export function faceOf(name: string, idx: number): string | null {
  const i = Math.max(0, idx);
  const faces = current?.portraits ?? [];
  if (!faces.length) return null;
  const chosen = seatFaces[idx] ?? -1;
  if (chosen >= 0 && chosen < faces.length) return faces[chosen];
  // Fallback for a state without characters (an older server): the old dealing by name and seat.
  // A test bot named after a pack character wears that character's face; everyone else is dealt faces
  // from the other end of the cast, so people and bots only double up in a full room.
  const own = current?.botNames.indexOf(name) ?? -1;
  return faces[own >= 0 ? own % faces.length : faces.length - 1 - (i % faces.length)];
}

/**
 * The name of the character a player is playing (the cast member whose face they wear), or '' when the
 * pack has no cast. The narrator calls players by this name, so every screen shows it next to the name
 * the player typed in.
 */
export function characterOf(name: string, idx: number): string {
  const face = faceOf(name, idx);
  const i = face ? (current?.portraits.indexOf(face) ?? -1) : -1;
  return i >= 0 ? (current?.botNames[i] ?? '') : '';
}

/**
 * A player's name tag as HTML: the name they typed, with their character's name underneath.
 * A test bot is already named after its character, so it shows one name.
 */
export function nameTag(name: string, idx: number): string {
  const c = characterOf(name, idx);
  return c && c !== name ? `<span class="who"><b>${esc(name)}</b><i>${esc(c)}</i></span>` : `<span class="who"><b>${esc(name)}</b></span>`;
}

/** Both names in one line of text, character first because that is what the narrator says: "Big Sal (Kris)". */
export function fullName(name: string, idx: number): string {
  const c = characterOf(name, idx);
  return c && c !== name ? `${c} (${name})` : name;
}

/**
 * Which variant of a list to use for the n-th time it comes up this game. Each game shuffles every list
 * its own way (by `salt`), so replays sound different and nothing repeats until a list has been used up.
 */
export function variant(key: string, len: number, salt: string, n: number): number {
  if (len <= 1) return 0;
  const order = Array.from({ length: len }, (_, i) => i);
  let h = hash(`${salt}:${key}`) >>> 0;
  const rnd = () => {
    h = (Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0;
    h ^= h >>> 13;
    return (h >>> 0) / 4294967296;
  };
  for (let i = len - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order[Math.abs(n) % len];
}

export function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

/** The room connection: call it to send a message. */
export interface Link {
  (m: object): void;
  /** Stops reconnecting (this seat was opened on another screen). */
  stop(): void;
  /** Drops the current connection and opens a fresh one now. */
  restart(): void;
}

/** How often a screen asks the server "are you there?", and how long silence means the connection is dead. */
const PING_MS = 3000;
const DEAD_MS = 8000;
const CONNECT_MS = 4000;

/**
 * Opens the room socket and keeps it alive. Phones sleep, switch apps and wander out of Wi-Fi range, and
 * a connection that died that way often still looks open to the browser. So the screen pings the server
 * every few seconds, checks at once when the page is shown again or the network returns, and opens a
 * new connection the moment the old one stops answering. `onStatus` is told when the link drops and
 * when it is back, so the screen can say so.
 */
export function connect(onOpen: (send: (m: object) => void) => void, onMessage: (m: any) => void, onStatus: (online: boolean) => void = () => {}): Link {
  let ws: WebSocket | null = null;
  let gen = 0;
  let stopped = false;
  let heard = Date.now();
  let started = Date.now();
  let retry: ReturnType<typeof setTimeout> | null = null;
  let tries = 0;
  const send = ((m: object) => {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(m));
  }) as Link;
  const open = () => {
    if (stopped) return;
    if (retry) clearTimeout(retry);
    retry = null;
    const my = ++gen;
    started = Date.now();
    let sock: WebSocket;
    try {
      sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    } catch {
      retry = setTimeout(open, 1000);
      return;
    }
    ws = sock;
    sock.onopen = () => {
      if (my !== gen) return;
      heard = Date.now();
      tries = 0;
      onStatus(true);
      onOpen(send);
    };
    sock.onmessage = (e) => {
      if (my !== gen) return;
      heard = Date.now();
      const m = JSON.parse(e.data);
      if (m.t !== 'pong') onMessage(m);
    };
    sock.onclose = sock.onerror = () => {
      if (my !== gen) return;
      gen++;
      onStatus(false);
      if (retry) clearTimeout(retry);
      // First retry is quick (a blip), later ones back off to once a second.
      retry = setTimeout(open, tries++ ? 1000 : 300);
    };
  };
  const restart = () => {
    if (stopped) return;
    gen++;
    const old = ws;
    ws = null;
    try {
      old?.close();
    } catch {
      /* already closed */
    }
    onStatus(false);
    open();
  };
  send.stop = () => {
    stopped = true;
    gen++;
    if (retry) clearTimeout(retry);
    try {
      ws?.close();
    } catch {
      /* already closed */
    }
    ws = null;
  };
  send.restart = () => {
    stopped = false;
    restart();
  };
  setInterval(() => {
    if (stopped || !ws) return;
    // A connection that never finishes opening is as dead as one that stopped answering.
    if (ws.readyState === 0 && Date.now() - started > CONNECT_MS) return restart();
    if (ws.readyState !== 1) return;
    if (Date.now() - heard > DEAD_MS) restart();
    else send({ t: 'ping' });
  }, PING_MS);
  // Back from sleep or another app: ask the server at once, and reconnect if it does not answer.
  const check = () => {
    if (stopped || document.visibilityState === 'hidden') return;
    if (!ws || ws.readyState > 1) return restart();
    if (ws.readyState !== 1) return;
    const asked = Date.now();
    send({ t: 'ping' });
    setTimeout(() => {
      if (heard < asked) restart();
    }, 1500);
  };
  document.addEventListener('visibilitychange', check);
  window.addEventListener('pageshow', check);
  window.addEventListener('online', check);
  window.addEventListener('focus', check);
  open();
  return send;
}

/** Seconds left on the server's phase clock, corrected for clock skew. */
export function secondsLeft(st: ServerState | null, skew: number): number | null {
  if (!st?.deadline) return null;
  return Math.max(0, Math.ceil((st.deadline - (Date.now() + skew)) / 1000));
}

export function fmt(sec: number | null): string {
  if (sec === null) return '';
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

/**
 * A key handler that runs `then` on Enter (a phone keyboard's Next or Go key) and leaves every other key alone.
 * It never returns a value: a handler set as `el.onkeydown` that returns false cancels the key, so a handler
 * written as `e.key === 'Enter' && ...` blocks all typing in the box.
 */
export function onEnter(then: () => void): (e: { key: string; preventDefault: () => void }) => void {
  return (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    then();
  };
}
