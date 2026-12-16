/**
 * Projections of the game state. The TV gets the public view; each phone gets its own player view.
 * Nothing secret may leave the server except through playerView for that player.
 */
import { decideSpyAction, discussionSeconds, factionOf, getPlayer, isSpy, livingSpies, nightComplete, nightTasks, spyTeamLocked } from './game.ts';
import { fill } from './text.ts';
import type { Ballot, Faction, GameState, Intent, Phase, PrivateNote, Role, SpyAction, VoteResult, Winner } from './types.ts';

export interface PublicPlayer {
  id: string;
  name: string;
  alive: boolean;
  sworn: Role | null;
  out: null | { how: 'offboarded' | 'voted'; day: number };
  revealedFaction: Faction | null;
  revealedRole: Role | null;
  hasVoted: boolean;
  severanceAvailable: boolean;
  /** Only filled in once the game has ended. */
  role: Role | null;
}

export interface PublicView {
  phase: Phase;
  day: number;
  players: PublicPlayer[];
  morning: GameState['morning'];
  lastVote: (Omit<VoteResult, 'leaks'> & { leaks: { voter: string; target: string | null }[] }) | null;
  silenced: string | null;
  outage: boolean;
  tiebreakIds: string[];
  /** Aggregate progress only: never who has or has not acted at night. */
  progress: { done: number; total: number };
  discussionSeconds: number;
  winner: Winner | null;
  seekerWinners: string[];
  /** Full log, only after the game ends. */
  endLog: string[] | null;
  awards: { title: string; name: string; why: string }[] | null;
}

export interface PlayerView {
  you: { id: string; name: string; role: Role; faction: Faction; alive: boolean; sworn: Role | null; severanceVoteUsed: boolean };
  teammates: { id: string; name: string; alive: boolean }[];
  notes: PrivateNote[];
  tasks: Intent['type'][];
  /** Live Spy team picks, open and locked, so Spies can converge without chat. */
  spyBallots: { voter: string; action: SpyAction; target: string | null; locked: boolean }[] | null;
  /** What the team does if nothing changes (plurality, Spy Lead breaks ties); null until someone has picked. */
  spyStanding: { action: SpyAction; target: string | null } | null;
  /** True once every living Spy has locked in: `spyStanding` is then tonight's decision. */
  spyDecided: boolean;
  spyLead: string | null;
  myBallot: string | null | undefined;
  canVote: boolean;
  hrLastTarget: string | null;
  hrSelfUsed: boolean;
  /** Pack rule (rules.protectorRevive): the removed players this protector may bring back tonight; empty when not theirs to use. */
  reviveTargets: string[];
  offboardAllowed: boolean;
}

function revealFor(s: GameState, id: string): { faction: Faction | null; role: Role | null } {
  const p = getPlayer(s, id)!;
  if (p.alive) return { faction: null, role: null };
  if (s.phase === 'ended') return { faction: factionOf(p.role), role: p.role };
  if (s.settings.reveal === 'none') return { faction: null, role: null };
  return { faction: factionOf(p.role), role: s.settings.reveal === 'role' ? p.role : null };
}

export function publicView(s: GameState): PublicView {
  const ended = s.phase === 'ended';
  const living = s.players.filter((p) => p.alive);
  let progress = { done: 0, total: living.length };
  if (s.phase === 'night') progress = { done: living.filter((p) => nightTasks(s, p.id).length === 0).length, total: living.length };
  if (s.phase === 'vote' || s.phase === 'tiebreak') progress = { done: living.filter((p) => s.ballots[p.id]).length, total: living.length };
  const lv = s.lastVote;
  return {
    phase: s.phase,
    day: s.day,
    players: s.players.map((p) => {
      const r = revealFor(s, p.id);
      return {
        id: p.id,
        name: p.name,
        alive: p.alive,
        sworn: p.sworn,
        out: p.out,
        revealedFaction: r.faction,
        revealedRole: r.role,
        hasVoted: (s.phase === 'vote' || s.phase === 'tiebreak') && !!s.ballots[p.id],
        severanceAvailable: !p.alive && !p.severanceVoteUsed,
        role: ended ? p.role : null,
      };
    }),
    morning: s.morning,
    lastVote: lv ? { ...lv, leaks: lv.leaks.map((b: Ballot) => ({ voter: b.voter, target: b.target })) } : null,
    silenced: s.dayEffects.silenced,
    outage: s.dayEffects.outage,
    tiebreakIds: s.tiebreakIds,
    progress,
    discussionSeconds: discussionSeconds(s),
    winner: s.winner,
    seekerWinners: s.seekerWinners,
    endLog: ended ? s.log.map((l) => `Day ${l.day}: ${l.text}`) : null,
    awards: ended ? awards(s) : null,
  };
}

/** Funny awards from recorded facts only (never from unrecorded talk). */
function awards(s: GameState): { title: string; name: string; why: string }[] {
  const out: { title: string; name: string; why: string }[] = [];
  const t = s.text;
  const received: Record<string, number> = {};
  // After a standoff, count the first vote (everyone's free choice), not the forced revote between the tied players.
  for (const v of s.voteHistory) for (const [id, n] of Object.entries(v.firstRound?.totals ?? v.totals)) received[id] = (received[id] ?? 0) + n;
  const innocents = s.players.filter((p) => !isSpy(p) && received[p.id]);
  innocents.sort((a, b) => received[b.id] - received[a.id]);
  if (innocents[0]) out.push({ title: t.awardInnocentTitle, name: innocents[0].name, why: fill(t.awardInnocentWhy, { n: received[innocents[0].id] }) });
  const fall = s.voteHistory.map((v) => (v.eliminated ? getPlayer(s, v.eliminated)! : null)).find((p) => p && !isSpy(p) && p.role !== 'seeker');
  if (fall) out.push({ title: t.awardFallTitle, name: fall.name, why: t.awardFallWhy });
  const spies = s.players.filter(isSpy);
  const survivor = spies.find((p) => p.alive);
  if (survivor) out.push({ title: t.awardSurvivorTitle, name: survivor.name, why: t.awardSurvivorWhy });
  const caughtLast = spies.filter((p) => p.out?.how === 'voted').sort((a, b) => (b.out!.day - a.out!.day))[0];
  if (!survivor && caughtLast) out.push({ title: t.awardCaughtTitle, name: caughtLast.name, why: t.awardCaughtWhy });
  for (const id of s.seekerWinners) out.push({ title: t.awardSeekerTitle, name: getPlayer(s, id)!.name, why: t.awardSeekerWhy });
  const quiet = s.players.filter((p) => !received[p.id] && p.alive);
  if (quiet.length) out.push({ title: t.awardQuietTitle, name: quiet[0].name, why: t.awardQuietWhy });
  return out;
}

export function playerView(s: GameState, id: string): PlayerView | null {
  const p = getPlayer(s, id);
  if (!p) return null;
  const spy = isSpy(p);
  const spies = livingSpies(s);
  return {
    you: { id: p.id, name: p.name, role: p.role, faction: factionOf(p.role), alive: p.alive, sworn: p.sworn, severanceVoteUsed: p.severanceVoteUsed },
    teammates: spy ? s.players.filter((m) => isSpy(m) && m.id !== p.id).map((m) => ({ id: m.id, name: m.name, alive: m.alive })) : [],
    notes: s.notes[p.id] ?? [],
    tasks: nightTasks(s, p.id),
    spyBallots:
      spy && s.phase === 'night'
        ? Object.entries(s.night.spy).map(([voter, b]) => ({ voter, action: b.action, target: b.target, locked: !!b.locked }))
        : null,
    spyStanding: spy && s.phase === 'night' ? decideSpyAction(s) : null,
    spyDecided: spy && spyTeamLocked(s),
    spyLead: spy && spies.length ? spies[s.spyLeadIndex % spies.length].id : null,
    myBallot: s.ballots[p.id] ? s.ballots[p.id].target : undefined,
    canVote: (s.phase === 'vote' || s.phase === 'tiebreak') && (p.alive || !p.severanceVoteUsed),
    hrLastTarget: p.hrLastTarget,
    hrSelfUsed: p.hrSelfUsed,
    reviveTargets:
      p.role === 'hr' && p.alive && s.phase === 'night' && s.settings.rules.protectorRevive && !p.hrReviveUsed
        ? s.players.filter((o) => !o.alive && o.out?.how === 'offboarded').map((o) => o.id)
        : [],
    offboardAllowed: !(s.day === 1 && s.settings.rules.noOffboardOnNightOne),
  };
}

export { nightComplete };
