/**
 * Simple bots for balance simulation. They are not good players; they are consistent ones.
 * Town bots read public evidence (reveals, leaked ballots, claims) plus a noisy "gut read"
 * with a small tell on Spies. Spy bots coordinate, fake-claim sometimes, and hunt claimers.
 */
import { advance, autofillNight, getPlayer, isSpy, living, livingSpies, submit } from '../engine/game.ts';
import { nextFloat, pick } from '../engine/rng.ts';
import { fill } from '../engine/text.ts';
import type { GameState, Player, PrivateNote } from '../engine/types.ts';

export interface BotParams {
  /** How readable Spies are to a human gut read (0 = not at all). */
  tell: number;
  /** Chance a Spy fake-claims Auditor and accuses someone. */
  fakeClaim: number;
  /** Chance Spies Frame instead of Offboard on a normal night. */
  frameRate: number;
  /** Chance a Spy votes with the crowd against a teammate (bussing). */
  bus: number;
}

export const DEFAULT_BOTS: BotParams = { tell: 0.35, fakeClaim: 0.3, frameRate: 0.2, bus: 0.25 };

interface Accusation {
  by: string;
  target: string;
  day: number;
}

interface Memory {
  /** Public accusations backed by a Sworn Statement. */
  accusations: Accusation[];
  /** Base suspicion from public evidence, shared by all town bots. */
  heat: Record<string, number>;
}

function gauss(s: GameState): number {
  const u = Math.max(1e-9, nextFloat(s));
  const v = nextFloat(s);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function nightPhase(s: GameState, m: Memory, p: BotParams): void {
  const alive = living(s);
  const spies = livingSpies(s);
  const nonSpies = alive.filter((x) => !isSpy(x));
  const claimers = nonSpies.filter((x) => x.sworn && ['auditor', 'it'].includes(x.sworn));
  const accusers = nonSpies.filter((x) => m.accusations.some((a) => a.by === x.id && spies.some((sp) => sp.id === a.target)));
  const teammateHot = spies.some((sp) => (m.heat[sp.id] ?? 0) > 2);

  let action: 'offboard' | 'frame' | 'outage' = 'offboard';
  if (s.day === 1) action = nextFloat(s) < 0.7 ? 'frame' : 'outage';
  else if (teammateHot && nextFloat(s) < 0.3) action = 'outage';
  else if (nextFloat(s) < p.frameRate) action = 'frame';

  let target: Player | undefined;
  if (action === 'offboard') target = pick(s, accusers) ?? pick(s, claimers) ?? pick(s, nonSpies);
  if (action === 'frame') {
    // Frame whoever the town is already circling, if not a Spy.
    target = nonSpies.slice().sort((a, b) => (m.heat[b.id] ?? 0) - (m.heat[a.id] ?? 0))[0] ?? pick(s, nonSpies);
  }
  for (const sp of spies) submit(s, sp.id, { type: 'spy', action, target: target?.id ?? null });
  for (const bm of spies.filter((x) => x.role === 'blackmailer')) {
    const t = pick(s, claimers) ?? pick(s, nonSpies);
    if (t) submit(s, bm.id, { type: 'silence', target: t.id });
  }
  for (const x of alive) {
    const others = alive.filter((o) => o.id !== x.id);
    if (x.role === 'auditor') {
      // Audit someone not yet audited, hottest first.
      const done = new Set((s.notes[x.id] ?? []).map((n) => n.text.match(/Audit of (\S+):/)?.[1]));
      const pool = others.filter((o) => !done.has(o.name)).sort((a, b) => (m.heat[b.id] ?? 0) - (m.heat[a.id] ?? 0) + gauss(s));
      if (pool[0]) submit(s, x.id, { type: 'audit', target: pool[0].id });
    }
    if (x.role === 'hr') {
      // Pack rule: spend the one revival on a removed player as soon as there is one (claimed investigators first).
      if (s.settings.rules.protectorRevive && !x.hrReviveUsed) {
        const gone = s.players.filter((o) => !o.alive && o.out?.how === 'offboarded');
        const back = gone.find((o) => o.sworn === 'auditor' || o.sworn === 'it') ?? gone[0];
        if (back && submit(s, x.id, { type: 'revive', target: back.id }).ok) continue;
      }
      const prefer = others.filter((o) => o.sworn === 'auditor' || o.sworn === 'it');
      const t = pick(s, prefer.filter((o) => o.id !== x.hrLastTarget)) ?? pick(s, others.filter((o) => o.id !== x.hrLastTarget));
      if (t) submit(s, x.id, { type: 'protect', target: t.id });
    }
    if (x.role === 'it') {
      const t = others.sort((a, b) => (m.heat[b.id] ?? 0) - (m.heat[a.id] ?? 0) + gauss(s))[0];
      if (t) submit(s, x.id, { type: 'logs', target: t.id });
    }
  }
  autofillNight(s);
  advance(s);
}

/**
 * Who an audit note incriminates, if anyone. A note accuses only when it carries the Spy or the
 * perjury verdict. The clear verdict ("NOT A SPY" in the default text) contains the Spy verdict as
 * a substring, so notes are compared whole against the engine's own wording, never pattern-matched.
 */
export function auditAccused(s: GameState, note: PrivateNote, candidates: Player[]): Player | undefined {
  if (note.kind !== 'audit') return undefined;
  return candidates.find((o) =>
    [s.text.verdictSpy, s.text.verdictPerjury].some((verdict) => note.text === fill(s.text.noteAudit, { name: o.name, verdict })),
  );
}

/** Day talk: real investigators share results; Spies may fake-claim. */
function discussion(s: GameState, m: Memory, p: BotParams): void {
  const alive = living(s);
  const silenced = s.dayEffects.silenced;
  const offboarded = s.morning?.offboarded;
  for (const x of alive) {
    if (x.id === silenced) continue;
    const notes = (s.notes[x.id] ?? []).filter((n) => n.day === s.day);
    for (const n of notes) {
      let accused: Player | undefined;
      if (n.kind === 'audit') accused = auditAccused(s, n, alive);
      if (n.kind === 'logs' && offboarded) {
        const victim = getPlayer(s, offboarded)!;
        if (n.text.includes(`targeted ${victim.name}`)) accused = alive.find((o) => n.text.includes(`Logs for ${o.name}:`));
      }
      // Pack ability (protectClearsFrame): a protector who cleared a frame vouches for that player in public.
      if (n.kind === 'protect') {
        const cleared = alive.find((o) => n.text === fill(s.text.noteCleared, { name: o.name }));
        if (cleared) m.heat[cleared.id] = (m.heat[cleared.id] ?? 0) - 3;
      }
      if (accused) {
        if (!x.sworn) submit(s, x.id, { type: 'swear', role: x.role });
        m.accusations.push({ by: x.id, target: accused.id, day: s.day });
      }
    }
    if (isSpy(x) && !x.sworn && s.day >= 2 && nextFloat(s) < p.fakeClaim / Math.max(1, livingSpies(s).length)) {
      const victim = pick(s, alive.filter((o) => !isSpy(o)));
      if (victim) {
        submit(s, x.id, { type: 'swear', role: 'auditor' });
        m.accusations.push({ by: x.id, target: victim.id, day: s.day });
      }
    }
  }
  // Town weighs accusations: an accuser with a rival claim to the same role is less credible.
  for (const a of m.accusations.filter((a) => a.day === s.day)) {
    const by = getPlayer(s, a.by)!;
    const rivals = alive.filter((o) => o.id !== by.id && o.sworn && o.sworn === by.sworn).length;
    m.heat[a.target] = (m.heat[a.target] ?? 0) + (rivals ? 1.5 : 4);
    if (rivals) m.heat[by.id] = (m.heat[by.id] ?? 0) + 1.5;
  }
}

function vote(s: GameState, m: Memory, p: BotParams): void {
  const alive = living(s);
  const candidates = s.phase === 'tiebreak' ? alive.filter((o) => s.tiebreakIds.includes(o.id)) : alive;
  const score = (voter: Player, o: Player): number =>
    (m.heat[o.id] ?? 0) + gauss(s) + (isSpy(o) ? p.tell : 0) + (o.role === 'seeker' ? 0.4 : 0);
  const townPick = (voter: Player) =>
    candidates.filter((o) => o.id !== voter.id).sort((a, b) => score(voter, b) - score(voter, a))[0];
  // Expected town consensus, which Spies try to ride.
  const consensus = candidates.slice().sort((a, b) => (m.heat[b.id] ?? 0) - (m.heat[a.id] ?? 0))[0];
  for (const x of alive) {
    let t: Player | undefined;
    if (isSpy(x)) {
      if (consensus && !isSpy(consensus) && consensus.id !== x.id) t = consensus;
      else if (consensus && isSpy(consensus) && consensus.id !== x.id && nextFloat(s) < p.bus) t = consensus;
      else t = candidates.filter((o) => !isSpy(o) && o.id !== x.id).sort((a, b) => (m.heat[b.id] ?? 0) - (m.heat[a.id] ?? 0))[0];
    } else if (x.role === 'seeker') {
      t = pick(s, candidates.filter((o) => o.id !== x.id));
    } else {
      t = townPick(x);
    }
    submit(s, x.id, { type: 'vote', target: t?.id ?? null });
  }
  // Ghosts on the Employee side spend their Severance Vote once they have a strong suspect.
  for (const g of s.players.filter((g) => !g.alive && !g.severanceVoteUsed && !isSpy(g) && g.role !== 'seeker')) {
    const t = townPick(g);
    if (t && (m.heat[t.id] ?? 0) > 3) submit(s, g.id, { type: 'vote', target: t.id });
  }
  advance(s);
}

/** After a vote, leaked ballots and reveals update public heat. */
function learn(s: GameState, m: Memory): void {
  const r = s.lastVote;
  if (!r) return;
  const out = r.eliminated ? getPlayer(s, r.eliminated) : undefined;
  const outSpy = out ? isSpy(out) : null;
  for (const leak of r.leaks) {
    if (!leak.target) continue;
    const target = getPlayer(s, leak.target)!;
    if (!target.alive && r.revealed?.faction) {
      const wasSpy = r.revealed.faction === 'spies';
      m.heat[leak.voter] = (m.heat[leak.voter] ?? 0) + (wasSpy ? -1.5 : 1.5);
    }
  }
  // An accuser whose target was revealed innocent loses credibility.
  if (out && outSpy === false && s.settings.reveal !== 'none') {
    for (const a of m.accusations.filter((a) => a.target === out.id)) m.heat[a.by] = (m.heat[a.by] ?? 0) + 3;
  }
  if (out && outSpy) for (const a of m.accusations.filter((a) => a.target === out.id)) m.heat[a.by] = (m.heat[a.by] ?? 0) - 2;
  // Night victims' accusations were probably true.
  const victim = s.morning?.offboarded;
  if (victim) for (const a of m.accusations.filter((a) => a.by === victim)) m.heat[a.target] = (m.heat[a.target] ?? 0) + 2;
}

export interface SimOutcome {
  winner: 'employees' | 'spies';
  days: number;
  seekerWon: boolean;
}

/** Plays one full game with bots. */
export function playBotGame(s: GameState, params: BotParams = DEFAULT_BOTS): SimOutcome {
  const m: Memory = { accusations: [], heat: {} };
  let guard = 0;
  while (s.phase !== 'ended' && guard++ < 200) {
    switch (s.phase) {
      case 'night':
        nightPhase(s, m, params);
        break;
      case 'morning':
        discussion(s, m, params);
        advance(s);
        break;
      case 'discussion':
        advance(s);
        break;
      case 'vote':
      case 'tiebreak':
        vote(s, m, params);
        break;
      case 'results':
        learn(s, m);
        advance(s);
        break;
    }
  }
  if (!s.winner) throw new Error('Game did not finish');
  return { winner: s.winner, days: s.day, seekerWon: s.seekerWinners.length > 0 };
}
