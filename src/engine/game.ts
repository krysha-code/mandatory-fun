/**
 * Mandatory Fun rules engine (v2 rules, Dec 2026).
 * Pure game logic: no timers, no networking. The server calls submit() and advance().
 * All randomness goes through the seeded RNG in state, so a seed replays a game exactly.
 */
import { nextFloat, nextInt, pick, shuffle } from './rng.ts';
import { fill, mergeText, type EngineText } from './text.ts';
import {
  ALL_ROLES,
  ROLE_FACTION,
  type Ballot,
  type Faction,
  type GameState,
  type Intent,
  type NightSubmissions,
  type Player,
  type Preset,
  type Result,
  type RevealMode,
  type Role,
  type Settings,
  type SpyBallot,
  type Timers,
  type RulesConfig,
  type VoteResult,
} from './types.ts';

/** The end-of-game credits on the TV (design/credits.md). */
export interface CreditsConfig {
  enabled: boolean;
  /** Longest the credits may run; they scroll faster rather than go over. */
  maxSeconds: number;
  /** Most answers shown per player. */
  perPlayer: number;
  /** Most answers shown in all. */
  maxAnswers: number;
}

export interface BalanceData {
  minPlayers: number;
  maxPlayers: number;
  presets: Record<string, Preset>;
  timers: Timers;
  rules: RulesConfig;
  /** Room-level replay settings; the rules engine itself does not use them. Design: design/replay.md. */
  replay?: { maxInARow: number };
  /** Room-level settings for the animated story intro; the rules engine does not use them. Design: design/intro.md. */
  intro?: { enabled: boolean; maxSeconds: number };
  /** Room-level settings for the end-of-game credits; the rules engine does not use them. Design: design/credits.md. */
  credits?: CreditsConfig;
}

/**
 * A pack's own table sizes, laid over data/balance.json: a pack with a bigger cast may seat more
 * players and brings the role deals for those sizes (pack.json `players`). Design: design/packs.md.
 */
export interface PackPlayers {
  maxPlayers?: number;
  presets?: Record<string, Preset>;
}

/** The balance data a pack plays with: the shared data, widened by the pack's own table sizes if it has any. */
export function balanceForPack(balance: BalanceData, players?: PackPlayers): BalanceData {
  if (!players) return balance;
  return { ...balance, maxPlayers: players.maxPlayers ?? balance.maxPlayers, presets: { ...balance.presets, ...(players.presets ?? {}) } };
}

export interface NewGameOptions {
  seed: number;
  balance: BalanceData;
  reveal?: RevealMode;
  /** Override the preset for this player count (host custom setup, tests). */
  preset?: Preset;
  /** A theme pack's wording for notes, log and awards. Rules are unaffected. */
  text?: Partial<EngineText>;
  /**
   * A theme pack's own rule switches (pack.json `rules`), laid over `balance.rules` for this game.
   * Keys the pack does not name keep the shared value. Design: design/packs.md "Pack rules".
   */
  rules?: Partial<RulesConfig>;
  /**
   * Playtest only: player id -> the role that player is dealt. Everyone else is dealt at random from
   * what is left. Absent or empty, the deal is fully random. Design: design/playtest-roles.md.
   */
  fixed?: Record<string, Role>;
}

/** Why a set of fixed roles cannot be dealt: one side was asked for more seats than the game size has. */
export interface FixedDealProblem {
  /** True for the hidden side, false for everyone else (the open side and the solo role share seats). */
  hidden: boolean;
  /** How many fixed roles asked for a seat on that side. */
  asked: number;
  /** How many seats that side has at this game size. */
  seats: number;
}

/** When a fixed role is not in the deck, the card it replaces: the plainest one on the same side first. */
const GIVE_UP_ORDER: Record<'hidden' | 'open', Role[]> = {
  hidden: ['spy', 'blackmailer'],
  open: ['employee', 'seeker', 'it', 'hr', 'auditor'],
};

/** The deck a preset deals, one card per player. */
export function deckOf(preset: Preset): Role[] {
  const deck: Role[] = [];
  for (const role of ALL_ROLES) for (let i = 0; i < (preset[role] ?? 0); i++) deck.push(role);
  return deck;
}

/**
 * Takes the fixed roles of a playtest out of a deck and returns the cards left for everyone else.
 * The size of the hidden side never changes, so the game stays one the preset could have dealt:
 * a fixed role the deck holds uses that card, and one it does not hold replaces a card of the same
 * side (the hidden side, or everyone else), plainest first. Fails when one side is asked for more
 * seats than it has. Design: design/playtest-roles.md.
 */
export function dealAround(deck: readonly Role[], fixed: readonly Role[]): Result<Role[]> & { problem?: FixedDealProblem } {
  const rest = [...deck];
  const sideOf = (r: Role): 'hidden' | 'open' => (ROLE_FACTION[r] === 'spies' ? 'hidden' : 'open');
  for (const side of ['hidden', 'open'] as const) {
    const asked = fixed.filter((r) => sideOf(r) === side).length;
    const seats = deck.filter((r) => sideOf(r) === side).length;
    if (asked > seats) return { ok: false, error: `Fixed roles ask for ${asked} ${side}-side seats; this game size has ${seats}`, problem: { hidden: side === 'hidden', asked, seats } };
  }
  const unmatched: Role[] = [];
  for (const r of fixed) {
    const i = rest.indexOf(r);
    if (i >= 0) rest.splice(i, 1);
    else unmatched.push(r);
  }
  for (const r of unmatched) {
    const give = GIVE_UP_ORDER[sideOf(r)].find((c) => rest.includes(c))!;
    rest.splice(rest.indexOf(give), 1);
  }
  return { ok: true, value: rest };
}

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (error: string): Result<never> => ({ ok: false, error });

/** Roles with a night action of their own; everyone else answers the survey. */
const POWER_ROLES: ReadonlySet<Role> = new Set<Role>(['spy', 'blackmailer', 'auditor', 'hr', 'it']);

function emptyNight(): NightSubmissions {
  return { spy: {}, silence: {}, audit: {}, protect: {}, logs: {}, survey: {} };
}

export const factionOf = (role: Role): Faction => ROLE_FACTION[role];
export const isSpy = (p: Player): boolean => ROLE_FACTION[p.role] === 'spies';

export function getPlayer(s: GameState, id: string): Player | undefined {
  return s.players.find((p) => p.id === id);
}

export function living(s: GameState): Player[] {
  return s.players.filter((p) => p.alive);
}

export function livingSpies(s: GameState): Player[] {
  return s.players.filter((p) => p.alive && isSpy(p));
}

/** Creates a game with roles dealt at random (except any `opts.fixed` playtest roles). Night 1 starts immediately. */
export function createGame(roster: { id: string; name: string }[], opts: NewGameOptions): GameState {
  const n = roster.length;
  const { balance } = opts;
  if (n < balance.minPlayers || n > balance.maxPlayers) {
    throw new Error(`Player count ${n} is outside ${balance.minPlayers}-${balance.maxPlayers}`);
  }
  const preset = opts.preset ?? balance.presets[String(n)];
  if (!preset) throw new Error(`No preset for ${n} players`);
  const deck = deckOf(preset);
  if (deck.length !== n) throw new Error(`Preset for ${n} players deals ${deck.length} roles`);

  const settings: Settings = {
    reveal: opts.reveal ?? balance.rules.defaultReveal,
    timers: balance.timers,
    rules: { ...balance.rules, ...(opts.rules ?? {}) },
  };
  const s: GameState = {
    seed: opts.seed,
    rng: opts.seed | 0,
    settings,
    text: mergeText(opts.text),
    players: [],
    phase: 'night',
    day: 1,
    night: emptyNight(),
    dayEffects: { framed: [], outage: false, silenced: null },
    framedTonight: [],
    ballots: {},
    tiebreakIds: [],
    morning: null,
    lastVote: null,
    voteHistory: [],
    surveyLog: [],
    notes: {},
    log: [],
    winner: null,
    seekerWinners: [],
    spyLeadIndex: 0,
  };
  // Playtest: players with a fixed role get it, and the rest of the deck is shuffled over everyone else.
  const fixed = roster.map((r) => opts.fixed?.[r.id]).filter((r): r is Role => !!r && ALL_ROLES.includes(r));
  const around = dealAround(deck, fixed);
  if (!around.ok) throw new Error(around.error);
  const roles = shuffle(s, around.value);
  let next = 0;
  s.players = roster.map((r) => ({
    id: r.id,
    name: r.name,
    role: opts.fixed?.[r.id] && ALL_ROLES.includes(opts.fixed[r.id]) ? opts.fixed[r.id] : roles[next++],
    alive: true,
    sworn: null,
    severanceVoteUsed: false,
    hrSelfUsed: false,
    hrLastTarget: null,
    out: null,
  }));
  for (const p of s.players) s.notes[p.id] = [];
  const spies = s.players.filter(isSpy);
  for (const p of spies) {
    const mates = spies.filter((m) => m.id !== p.id).map((m) => m.name);
    addNote(s, p.id, 'spy', mates.length ? fill(s.text.noteTeam, { names: mates.join(', ') }) : s.text.noteTeamAlone);
  }
  log(s, fill(s.text.logDealt, { list: s.players.map((p) => `${p.name}=${s.text.roles[p.role]}`).join(', ') }), true);
  log(s, s.text.logFirstNight);
  return s;
}

function addNote(s: GameState, id: string, kind: 'audit' | 'logs' | 'protect' | 'spy' | 'info', text: string): void {
  (s.notes[id] ??= []).push({ day: s.day, kind, text });
}

function log(s: GameState, text: string, secret = false): void {
  s.log.push({ day: s.day, phase: s.phase, text, secret });
}

/** What a player still has to do this night (empty when done or not alive). */
export function nightTasks(s: GameState, id: string): Intent['type'][] {
  const p = getPlayer(s, id);
  if (!p || !p.alive || s.phase !== 'night') return [];
  const n = s.night;
  const todo: Intent['type'][] = [];
  switch (p.role) {
    case 'spy':
      if (!n.spy[id]?.locked) todo.push('spy');
      break;
    case 'blackmailer':
      if (!n.spy[id]?.locked) todo.push('spy');
      if (!n.silence[id]) todo.push('silence');
      break;
    case 'auditor':
      if (!n.audit[id]) todo.push('audit');
      break;
    case 'hr':
      // The revival is the protector's last potion: afterwards they get the decoy question like anyone without a power.
      if (p.hrReviveUsed) {
        if (!n.survey[id]) todo.push('survey');
      } else if (!n.protect[id] && !n.revive?.[id]) todo.push('protect');
      break;
    case 'it':
      if (!n.logs[id]) todo.push('logs');
      break;
    default:
      if (!n.survey[id]) todo.push('survey');
  }
  return todo;
}

/** True when every living player has finished their night tasks. */
export function nightComplete(s: GameState): boolean {
  return living(s).every((p) => nightTasks(s, p.id).length === 0);
}

/** True when every living player has cast a ballot in the current vote. */
export function votesComplete(s: GameState): boolean {
  if (s.phase !== 'vote' && s.phase !== 'tiebreak') return false;
  return living(s).every((p) => s.ballots[p.id]);
}

/** Validates and records one player's action. Never advances the phase. */
export function submit(s: GameState, playerId: string, intent: Intent): Result {
  const p = getPlayer(s, playerId);
  if (!p) return fail('Unknown player');
  if (s.phase === 'ended') return fail('The game is over');

  if (intent.type === 'swear') {
    if (!p.alive) return fail('Ghosts cannot file statements');
    if (s.phase === 'night') return fail('Statements are filed by day');
    if (p.sworn) return fail('You already filed your Sworn Statement');
    if (!ALL_ROLES.includes(intent.role)) return fail('Unknown role');
    p.sworn = intent.role;
    log(s, fill(s.text.logSworn, { name: p.name, role: s.text.roles[intent.role] }));
    return ok(undefined);
  }

  if (intent.type === 'vote') {
    if (s.phase !== 'vote' && s.phase !== 'tiebreak') return fail('Voting is closed');
    const severance = !p.alive;
    if (severance && p.severanceVoteUsed) return fail('You already spent your Severance Vote');
    if (intent.target !== null) {
      const t = getPlayer(s, intent.target);
      if (!t || !t.alive) return fail('Pick a living player');
      if (t.id === p.id) return fail('You cannot vote for yourself');
      if (s.phase === 'tiebreak' && !s.tiebreakIds.includes(t.id)) return fail('Pick one of the tied players');
    }
    s.ballots[p.id] = { voter: p.id, target: intent.target, severance };
    return ok(undefined);
  }

  // Night actions.
  if (s.phase !== 'night') return fail('That is a night action');
  if (!p.alive) return fail('Ghosts have no night actions');
  const target = 'target' in intent && intent.target ? getPlayer(s, intent.target) : undefined;
  const needLivingTarget = (allowSelf: boolean): Result | null => {
    if (!target || !target.alive) return fail('Pick a living player');
    if (!allowSelf && target.id === p.id) return fail('Pick someone else');
    return null;
  };

  switch (intent.type) {
    case 'spy': {
      if (!isSpy(p)) return fail('Only Spies vote on the Spy action');
      // Picks stay open, and visible to the team, until every living teammate has locked in.
      if (spyTeamLocked(s)) return fail('Your team has already locked in for tonight');
      const locked = !intent.tentative;
      if (intent.action === 'outage') {
        s.night.spy[p.id] = { action: 'outage', target: null, locked };
        return ok(undefined);
      }
      if (intent.action === 'offboard' && s.day === 1 && s.settings.rules.noOffboardOnNightOne) {
        return fail('Orientation night: no Offboarding yet');
      }
      const bad = needLivingTarget(false);
      if (bad) return bad;
      if (intent.action === 'offboard' && isSpy(target!)) return fail('You cannot Offboard a fellow Spy');
      s.night.spy[p.id] = { action: intent.action, target: target!.id, locked };
      return ok(undefined);
    }
    case 'silence': {
      if (p.role !== 'blackmailer') return fail('Only the Blackmailer does that');
      const bad = needLivingTarget(false);
      if (bad) return bad;
      s.night.silence[p.id] = target!.id;
      return ok(undefined);
    }
    case 'audit': {
      if (p.role !== 'auditor') return fail('Only the Internal Auditor audits');
      const bad = needLivingTarget(false);
      if (bad) return bad;
      s.night.audit[p.id] = target!.id;
      return ok(undefined);
    }
    case 'protect': {
      if (p.role !== 'hr') return fail('Only HR protects');
      if (p.hrReviveUsed) return fail('You have nothing left to protect with');
      const bad = needLivingTarget(true);
      if (bad) return bad;
      if (target!.id === p.hrLastTarget) return fail('Not the same player two nights in a row');
      if (target!.id === p.id && p.hrSelfUsed) return fail('You already protected yourself once');
      if (s.night.revive) delete s.night.revive[p.id];
      s.night.protect[p.id] = target!.id;
      return ok(undefined);
    }
    case 'revive': {
      // Pack rule: the protector's one revival replaces tonight's protection.
      if (p.role !== 'hr' || !s.settings.rules.protectorRevive) return fail('You cannot do that');
      if (p.hrReviveUsed) return fail('You already used it this game');
      const gone = getPlayer(s, intent.target);
      if (!gone || gone.alive || gone.out?.how !== 'offboarded') return fail('Pick a player who was removed at night');
      delete s.night.protect[p.id];
      (s.night.revive ??= {})[p.id] = gone.id;
      return ok(undefined);
    }
    case 'logs': {
      if (p.role !== 'it') return fail('Only IT pulls logs');
      const bad = needLivingTarget(false);
      if (bad) return bad;
      s.night.logs[p.id] = target!.id;
      return ok(undefined);
    }
    case 'survey': {
      const answer = String(intent.answer).slice(0, 40);
      s.night.survey[p.id] = answer;
      // Kept for the end-of-game credits, for roles that really have nothing else to do at night.
      // A changed answer replaces the earlier one for that night.
      if (!POWER_ROLES.has(p.role)) {
        const q = Number.isInteger(intent.q) && intent.q! >= 0 && intent.q! < 1000 ? intent.q! : null;
        s.surveyLog = s.surveyLog.filter((a) => a.id !== p.id || a.day !== s.day);
        s.surveyLog.push({ id: p.id, day: s.day, q, answer });
      }
      return ok(undefined);
    }
  }
  return fail('Unknown action');
}

/** True once every living Spy has locked in a pick tonight: from then on the team action cannot change. */
export function spyTeamLocked(s: GameState): boolean {
  const spies = livingSpies(s);
  return s.phase === 'night' && spies.length > 0 && spies.every((p) => s.night.spy[p.id]?.locked);
}

/**
 * The Spy team's decision: plurality, ties broken by the rotating Spy Lead. Counts open picks too, so
 * during the night it is "what happens if nothing changes" and at the end of the night it is the result.
 */
export function decideSpyAction(s: GameState): SpyBallot | null {
  const spies = livingSpies(s);
  const ballots = spies.map((p) => s.night.spy[p.id]).filter((b): b is SpyBallot => !!b);
  if (ballots.length === 0) return null;
  const key = (b: SpyBallot) => `${b.action}|${b.target ?? ''}`;
  const counts = new Map<string, number>();
  for (const b of ballots) counts.set(key(b), (counts.get(key(b)) ?? 0) + 1);
  const max = Math.max(...counts.values());
  const tied = [...counts.entries()].filter(([, c]) => c === max).map(([k]) => k);
  let chosen = tied[0];
  if (tied.length > 1) {
    const lead = spies[s.spyLeadIndex % spies.length];
    const leadBallot = s.night.spy[lead.id];
    if (leadBallot && tied.includes(key(leadBallot))) chosen = key(leadBallot);
  }
  const [action, target] = chosen.split('|');
  return { action: action as SpyBallot['action'], target: target || null };
}

/** Who a player targeted tonight, for the IT Admin's logs. */
function tonightTargets(s: GameState, p: Player): string[] {
  const n = s.night;
  const ids: (string | null | undefined)[] = [];
  switch (p.role) {
    case 'spy':
      ids.push(n.spy[p.id]?.target);
      break;
    case 'blackmailer':
      ids.push(n.spy[p.id]?.target, n.silence[p.id]);
      break;
    case 'auditor':
      ids.push(n.audit[p.id]);
      break;
    case 'hr':
      ids.push(n.protect[p.id], n.revive?.[p.id]);
      break;
    case 'it':
      ids.push(n.logs[p.id]);
      break;
  }
  return [...new Set(ids.filter((x): x is string => !!x))];
}

function resolveNight(s: GameState): void {
  const decision = decideSpyAction(s);
  const nm = (id: string | null | undefined) => (id ? getPlayer(s, id)?.name ?? '?' : 'nobody');
  s.framedTonight = [];
  let offboardTarget: string | null = null;
  let outage = false;
  if (decision) {
    const choice = fill(decision.target ? s.text.logSpyChoice : s.text.logSpyChoiceNoTarget, { action: s.text.actions[decision.action], target: nm(decision.target) });
    log(s, choice, true);
    // The whole hidden team is told what the team did, including a teammate who was outvoted.
    for (const sp of livingSpies(s)) addNote(s, sp.id, 'spy', choice);
    if (decision.action === 'frame' && decision.target) s.framedTonight.push(decision.target);
    if (decision.action === 'outage') outage = true;
    if (decision.action === 'offboard') offboardTarget = decision.target;
  }

  // HR protection.
  const protectedIds = new Set<string>();
  for (const hr of living(s).filter((p) => p.role === 'hr')) {
    const t = s.night.protect[hr.id];
    if (t) {
      protectedIds.add(t);
      if (t === hr.id) hr.hrSelfUsed = true;
    }
    hr.hrLastTarget = t ?? null;
  }

  // Pack ability: a protected player cannot be framed the same night, and their protector learns of the attempt.
  if (s.settings.rules.protectClearsFrame) {
    for (const f of s.framedTonight.filter((id) => protectedIds.has(id))) {
      log(s, fill(s.text.logCleared, { name: nm(f) }), true);
      for (const hr of living(s).filter((p) => p.role === 'hr')) {
        if (s.night.protect[hr.id] === f) addNote(s, hr.id, 'protect', fill(s.text.noteCleared, { name: nm(f) }));
      }
    }
    s.framedTonight = s.framedTonight.filter((id) => !protectedIds.has(id));
  }

  // Offboarding happens first: the victim's own action fails.
  let offboarded: string | null = null;
  let protectedSave = false;
  if (offboardTarget) {
    if (protectedIds.has(offboardTarget)) {
      protectedSave = true;
      log(s, fill(s.text.logProtected, { name: nm(offboardTarget) }), true);
      for (const hr of living(s).filter((p) => p.role === 'hr')) {
        if (s.night.protect[hr.id] !== offboardTarget) continue;
        addNote(s, hr.id, 'protect', fill(s.text.noteSaved, { name: nm(offboardTarget) }));
        // Pack ability "Debt of Honor": the saved player learns who stood guard (not when they guarded themselves).
        if (s.settings.rules.saveRevealsProtector && hr.id !== offboardTarget) addNote(s, offboardTarget, 'protect', fill(s.text.noteSavedBy, { name: hr.name }));
      }
    } else {
      const victim = getPlayer(s, offboardTarget)!;
      victim.alive = false;
      victim.out = { how: 'offboarded', day: s.day };
      offboarded = victim.id;
      log(s, fill(s.text.logKilled, { name: victim.name }));
    }
  }

  // The protector's revival (pack rule). A protector removed tonight never finishes theirs.
  let revived: string | null = null;
  for (const hr of living(s).filter((p) => p.role === 'hr')) {
    const t = s.night.revive?.[hr.id];
    const back = t ? getPlayer(s, t) : undefined;
    if (!back || back.alive || hr.hrReviveUsed) continue;
    hr.hrReviveUsed = true;
    back.alive = true;
    back.out = null;
    revived = back.id;
    log(s, fill(s.text.logRevived, { name: back.name }));
    addNote(s, hr.id, 'protect', fill(s.text.noteRevived, { name: back.name }));
  }

  // Silence (Blackmailer).
  let silenced: string | null = null;
  for (const bm of living(s).filter((p) => p.role === 'blackmailer')) {
    const t = s.night.silence[bm.id];
    if (t && getPlayer(s, t)?.alive) silenced = t;
  }

  // Audits.
  for (const aud of living(s).filter((p) => p.role === 'auditor')) {
    const t = s.night.audit[aud.id];
    const tp = t ? getPlayer(s, t) : undefined;
    if (!tp) continue;
    let verdict: string;
    if (s.settings.rules.silencerFirstAuditClear && tp.role === 'blackmailer' && !tp.disguiseUsed && s.players.filter(isSpy).length > 1) {
      // Pack ability: the silencer's first investigation reads clear, once per game. Not when the silencer
      // was dealt as the only hidden-side player: sims put a lone disguised silencer 14 points up.
      tp.disguiseUsed = true;
      verdict = s.text.verdictClear;
      if (tp.alive) addNote(s, tp.id, 'spy', s.text.noteDisguise);
      log(s, fill(s.text.logDisguise, { name: tp.name }), true);
    } else if (isSpy(tp) || s.framedTonight.includes(tp.id)) verdict = s.text.verdictSpy;
    else if (tp.sworn && tp.sworn !== tp.role) verdict = s.text.verdictPerjury;
    else verdict = s.text.verdictClear;
    addNote(s, aud.id, 'audit', fill(s.text.noteAudit, { name: tp.name, verdict }));
  }

  // IT logs.
  for (const it of living(s).filter((p) => p.role === 'it')) {
    const t = s.night.logs[it.id];
    const tp = t ? getPlayer(s, t) : undefined;
    if (!tp) continue;
    const targets = tonightTargets(s, tp).map(nm);
    addNote(s, it.id, 'logs', targets.length ? fill(s.text.noteLogs, { name: tp.name, targets: targets.join(' and ') }) : fill(s.text.noteLogsNone, { name: tp.name }));
  }

  s.dayEffects = { framed: [...s.framedTonight], outage, silenced };
  s.morning = { day: s.day, offboarded, protectedSave, outage, silenced, revived };
  s.spyLeadIndex++;
  s.night = emptyNight();
}

/** Current discussion length in seconds, after eliminations and outages. */
export function discussionSeconds(s: GameState): number {
  const t = s.settings.timers;
  if (s.dayEffects.outage) return t.outageDiscussionSeconds;
  const gone = s.players.filter((p) => !p.alive).length;
  return Math.max(t.discussionMinSeconds, t.discussionSeconds - gone * t.discussionPerEliminationSeconds);
}

function reveal(s: GameState, p: Player): VoteResult['revealed'] {
  if (s.settings.reveal === 'none') return null;
  if (s.settings.reveal === 'faction') return { faction: factionOf(p.role) };
  return { faction: factionOf(p.role), role: p.role };
}

function tally(s: GameState, candidates: string[] | null): VoteResult {
  const ballots = Object.values(s.ballots);
  const totals: Record<string, number> = {};
  let abstains = 0;
  for (const b of ballots) {
    if (b.severance) {
      const ghost = getPlayer(s, b.voter);
      if (ghost) ghost.severanceVoteUsed = true;
    }
    if (b.target === null) abstains++;
    else totals[b.target] = (totals[b.target] ?? 0) + 1;
  }
  // Framed players carry hidden extra votes (only if someone actually voted for them).
  for (const f of s.dayEffects.framed) {
    if (totals[f] && (!candidates || candidates.includes(f))) totals[f] += s.settings.rules.frameExtraVotes;
  }
  const max = Math.max(0, ...Object.values(totals));
  const top = Object.keys(totals).filter((id) => totals[id] === max);
  return {
    day: s.day,
    totals,
    abstains,
    tiedIds: max > 0 && top.length > 1 ? top : [],
    eliminated: max >= s.settings.rules.minVotesToEliminate && top.length === 1 ? top[0] : null,
    leaks: [],
    revealed: null,
    seekerWin: false,
    noElimination: max < s.settings.rules.minVotesToEliminate ? 'too_few_votes' : null,
  };
}

/**
 * Chance (0 to 1) that the vote being resolved leaks a ballot. It depends on how many finished
 * votes in a row had no leak (`rules.surveyLeakChance`, last entry repeats), so a leak is never
 * certain and never ruled out until the list says so. The first vote of a game may have its own
 * chance (`rules.surveyLeakFirstChance`). With no list, every vote leaks. Design: design/v2-rules.md.
 */
export function leakChance(s: GameState): number {
  const { surveyLeakChance: chances, surveyLeakFirstChance: first } = s.settings.rules;
  if (!s.voteHistory.length && first !== undefined) return first;
  if (!chances?.length) return 1;
  let quiet = 0;
  for (let i = s.voteHistory.length - 1; i >= 0 && !s.voteHistory[i].leaks.length; i--) quiet++;
  return chances[Math.min(quiet, chances.length - 1)];
}

/** Picks the ballots that go public for this voting turn, if the leak happens at all. Abstentions leak only when nobody voted. */
function drawLeaks(s: GameState): Ballot[] {
  const ballots = Object.values(s.ballots);
  const cast = ballots.filter((b) => b.target !== null);
  const pool = cast.length ? cast : ballots.slice();
  const leaks: Ballot[] = [];
  // Pack ability "Blackout": nothing leaks on a day the hidden side cut short.
  if (s.settings.rules.outageHidesLeak && s.dayEffects.outage) return leaks;
  if (nextFloat(s) >= leakChance(s)) return leaks;
  for (let i = 0; i < s.settings.rules.surveyLeaksPerVote && pool.length; i++) {
    leaks.push(pool.splice(nextInt(s, pool.length), 1)[0]);
  }
  return leaks;
}

function applyElimination(s: GameState, r: VoteResult): void {
  if (!r.eliminated) return;
  const p = getPlayer(s, r.eliminated)!;
  p.alive = false;
  p.out = { how: 'voted', day: s.day };
  r.revealed = reveal(s, p);
  if (p.role === 'seeker') {
    r.seekerWin = true;
    s.seekerWinners.push(p.id);
    log(s, fill(s.text.logVotedOutSeeker, { name: p.name }));
  } else {
    log(s, fill(s.text.logVotedOut, { name: p.name }));
  }
}

/** Checks the win conditions; sets winner and phase when the game is over. */
export function checkWin(s: GameState): boolean {
  const spies = livingSpies(s).length;
  const others = living(s).length - spies;
  if (spies === 0) s.winner = 'employees';
  else if (spies >= others) s.winner = 'spies';
  if (s.winner) {
    s.phase = 'ended';
    log(s, s.winner === 'employees' ? s.text.logEmployeesWin : s.text.logSpiesWin);
    return true;
  }
  return false;
}

/** Ends the current phase with whatever was submitted and moves to the next one. */
export function advance(s: GameState): void {
  switch (s.phase) {
    case 'night':
      resolveNight(s);
      if (checkWin(s)) return;
      s.phase = 'morning';
      return;
    case 'morning':
      s.phase = 'discussion';
      return;
    case 'discussion':
      s.ballots = {};
      s.tiebreakIds = [];
      s.phase = 'vote';
      return;
    case 'vote': {
      const r = tally(s, null);
      if (r.tiedIds.length > 1) {
        s.tiebreakIds = r.tiedIds;
        s.lastVote = r;
        s.ballots = {};
        s.phase = 'tiebreak';
        log(s, fill(s.text.logTie, { names: r.tiedIds.map((id) => getPlayer(s, id)!.name).join(' and ') }));
        return;
      }
      r.leaks = drawLeaks(s);
      applyElimination(s, r);
      s.lastVote = r;
      s.voteHistory.push(r);
      s.phase = 'results';
      return;
    }
    case 'tiebreak': {
      const first = s.lastVote;
      const r = tally(s, s.tiebreakIds);
      if (first) r.firstRound = { totals: first.totals, abstains: first.abstains };
      if (r.tiedIds.length > 1 || (!r.eliminated && !r.noElimination)) {
        r.eliminated = null;
        r.noElimination = 'second_tie';
      }
      r.leaks = drawLeaks(s);
      applyElimination(s, r);
      s.lastVote = r;
      s.voteHistory.push(r);
      s.phase = 'results';
      return;
    }
    case 'results':
      if (checkWin(s)) return;
      s.day++;
      s.dayEffects = { framed: [], outage: false, silenced: null };
      s.morning = null;
      s.ballots = {};
      s.tiebreakIds = [];
      s.phase = 'night';
      return;
    case 'ended':
      return;
  }
}

/** Fills in a random legal action for anyone who has not acted (used on timeout). */
export function autofillNight(s: GameState, onlyIds?: Set<string>): void {
  for (const p of living(s)) {
    if (onlyIds && !onlyIds.has(p.id)) continue;
    for (const task of nightTasks(s, p.id)) {
      const others = living(s).filter((o) => o.id !== p.id);
      const nonSpies = others.filter((o) => !isSpy(o));
      switch (task) {
        case 'spy': {
          // A Spy who timed out goes along with whatever a teammate picked, else Frames.
          // An open pick that was never locked in stands as it is.
          const own = s.night.spy[p.id];
          if (own) {
            own.locked = true;
            break;
          }
          const mate = livingSpies(s).map((m) => s.night.spy[m.id]).find(Boolean);
          if (mate) s.night.spy[p.id] = { ...mate, locked: true };
          else {
            const t = pick(s, nonSpies);
            if (t) s.night.spy[p.id] = { action: 'frame', target: t.id, locked: true };
          }
          break;
        }
        case 'silence':
          s.night.silence[p.id] = pick(s, others)?.id ?? p.id;
          break;
        case 'audit':
        case 'logs': {
          const t = pick(s, others);
          if (t) s.night[task === 'audit' ? 'audit' : 'logs'][p.id] = t.id;
          break;
        }
        case 'protect': {
          if (p.hrReviveUsed) break;
          const t = pick(s, living(s).filter((o) => o.id !== p.hrLastTarget && (o.id !== p.id || !p.hrSelfUsed)));
          if (t) s.night.protect[p.id] = t.id;
          break;
        }
        case 'survey':
          s.night.survey[p.id] = 'no answer';
          break;
      }
    }
  }
}
