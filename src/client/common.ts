/** Shared browser helpers for the TV and phone screens. */
import type { PlayerView, PublicView } from '../engine/views.ts';
import type { RevealMode, Role } from '../engine/types.ts';

export interface ServerState {
  t: 'state';
  role: 'host' | 'player';
  code: string;
  reveal: RevealMode;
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

export async function loadData(): Promise<{ roles: Record<Role, RoleInfo>; narr: Narration }> {
  const [roles, narr] = await Promise.all([fetch('/data/roles.json').then((r) => r.json()), fetch('/data/narration.json').then((r) => r.json())]);
  return { roles, narr };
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

/** Cosmetic cartoon portraits, handed out in lobby order. They carry no game information. */
export const PORTRAITS = ['powerpoint-pete', 'regina-budget', 'karen-q4', 'synergy-steve', 'crypto-craig', 'hr-horrigan', 'beanie-brad', 'deliverable-diane', 'slack-samantha', 'reply-all-raj', 'intern-ivy', 'chairman-chuck'];

/** A player's portrait on a coloured disc, with their initials underneath in case the art is missing. */
export function avatar(name: string, idx: number): string {
  const initials = name.split(/\s+/).map((w) => w[0] ?? '').join('').slice(0, 2).toUpperCase();
  const i = Math.max(0, idx);
  return `<span class="avatar" style="background:${COLORS[i % COLORS.length]}">${esc(initials)}<img src="/art/portrait-${PORTRAITS[i % PORTRAITS.length]}.webp" alt="" onerror="this.remove()"></span>`;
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

export const FACTION_LABEL: Record<string, string> = { employees: 'Employee', spies: 'Corporate Spy', neutral: 'Wildcard' };
