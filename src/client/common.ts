/** Shared browser helpers for the TV and phone screens. */
import type { PlayerView, PublicView } from '../engine/views.ts';
import type { RevealMode, Role } from '../engine/types.ts';

export interface ServerState {
  t: 'state';
  role: 'host' | 'player';
  code: string;
  reveal: RevealMode;
  /** Theme pack id the room is playing. */
  pack: string;
  deadline: number | null;
  serverNow: number;
  lobby: { id: string; name: string; bot: boolean; connected: boolean }[];
  minPlayers: number;
  maxPlayers: number;
  game: PublicView | null;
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

export type Narration = Record<string, string[]> & { surveyAnswers: string[][]; buzzwords: string[] };

/** A theme pack as the browser sees it: pack.json plus its roles and narration. Schema: design/packs.md. */
export interface Pack {
  id: string;
  name: string;
  tagline: string;
  loading: string;
  /** Looping or one-shot music per scene; empty for a pack without a soundtrack. */
  music: Partial<Record<'lobby' | 'night' | 'day' | 'spiesWin' | 'employeesWin', string>>;
  /** CSS variable overrides, e.g. {"--red": "#c8362b"}. */
  theme: Record<string, string>;
  factions: Record<string, string>;
  portraits: string[];
  /** Character names for test bots, in the same order as `portraits`. */
  botNames: string[];
  art: { title: string; lobby: string; night: string; morning: string; day: string; votedOut: string; deaths: string[]; spiesWin: string; employeesWin: string };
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

let current: Pack | null = null;

/** Makes `pack` the look of this page: colours, fonts (by body[data-pack]) and portraits. */
export function applyPack(pack: Pack): void {
  const root = document.documentElement;
  for (const k of Object.keys(current?.theme ?? {})) root.style.removeProperty(k);
  for (const [k, v] of Object.entries(pack.theme ?? {})) root.style.setProperty(k, v);
  document.body.dataset.pack = pack.id;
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

/**
 * A player's portrait on a coloured disc, with their initials underneath in case the art is missing.
 * Portraits are cosmetic, handed out in lobby order from the current pack, and carry no game information.
 */
export function avatar(name: string, idx: number): string {
  const initials = name.split(/\s+/).map((w) => w[0] ?? '').join('').slice(0, 2).toUpperCase();
  const i = Math.max(0, idx);
  const faces = current?.portraits ?? [];
  // A test bot named after a pack character wears that character's face; everyone else is dealt faces
  // from the other end of the cast, so people and bots only double up in a full room.
  const own = current?.botNames.indexOf(name) ?? -1;
  const img = faces.length ? `<img src="${artUrl(`portrait-${faces[own >= 0 ? own % faces.length : (faces.length - 1 - (i % faces.length))]}`)}" alt="" onerror="this.remove()">` : '';
  return `<span class="avatar" style="background:${COLORS[i % COLORS.length]}">${esc(initials)}${img}</span>`;
}

export function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

/** Opens the room socket and reconnects automatically. */
export function connect(onOpen: (send: (m: object) => void) => void, onMessage: (m: any) => void): (m: object) => void {
  let ws: WebSocket;
  const send = (m: object) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
  const open = () => {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => onOpen(send);
    ws.onmessage = (e) => onMessage(JSON.parse(e.data));
    ws.onclose = () => setTimeout(open, 1000);
  };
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
