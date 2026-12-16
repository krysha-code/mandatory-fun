/** Core types for the Mandatory Fun rules engine. The engine owns all game truth. */
import type { EngineText } from './text.ts';

export type Role = 'employee' | 'auditor' | 'hr' | 'it' | 'spy' | 'blackmailer' | 'seeker';
export type Faction = 'employees' | 'spies' | 'neutral';
export type SpyAction = 'offboard' | 'frame' | 'outage';
export type RevealMode = 'faction' | 'role' | 'none';
export type Phase = 'night' | 'morning' | 'discussion' | 'vote' | 'tiebreak' | 'results' | 'ended';
export type Winner = 'employees' | 'spies';

export const ROLE_FACTION: Record<Role, Faction> = {
  employee: 'employees',
  auditor: 'employees',
  hr: 'employees',
  it: 'employees',
  spy: 'spies',
  blackmailer: 'spies',
  seeker: 'neutral',
};

export const ALL_ROLES: Role[] = ['employee', 'auditor', 'hr', 'it', 'spy', 'blackmailer', 'seeker'];

/** Count of each role for one player count. */
export type Preset = Record<Role, number>;

export interface Timers {
  nightSeconds: number;
  /** Length of night one, which also carries the narrator's how-to-play. Defaults to nightSeconds. */
  firstNightSeconds?: number;
  /** Longest the morning scene may run; the TV ends it sooner, when the narrator has finished. */
  morningSeconds: number;
  discussionSeconds: number;
  discussionPerEliminationSeconds: number;
  discussionMinSeconds: number;
  outageDiscussionSeconds: number;
  voteSeconds: number;
  /** Pause before the first standoff speaker, while the narrator explains the standoff. */
  tiebreakIntroSeconds?: number;
  /** Seconds a night or vote still waits for players whose phone is not connected, once everyone else has acted. */
  awayGraceSeconds?: number;
  /** Seconds a player gets to act when they reconnect while the room was about to move on without them. */
  rejoinSeconds?: number;
  tiebreakSpeechSeconds: number;
  tiebreakVoteSeconds: number;
  resultsSeconds: number;
}

export interface RulesConfig {
  noOffboardOnNightOne: boolean;
  minVotesToEliminate: number;
  frameExtraVotes: number;
  /** How many ballots go public when a vote leaks. */
  surveyLeaksPerVote: number;
  /**
   * Chance (0 to 1) that a vote leaks, indexed by how many votes in a row had no leak; the last
   * entry repeats. Absent: every vote leaks.
   */
  surveyLeakChance?: number[];
  /** Chance that the first vote of a game leaks. Absent: the first entry of surveyLeakChance. */
  surveyLeakFirstChance?: number;
  defaultReveal: RevealMode;
  /**
   * Pack ability "Debt of Honor" (Yakuza: Neon Oath): when the protector saves someone from the
   * night kill, the saved player gets a private note naming who protected them. Off by default.
   */
  saveRevealsProtector?: boolean;
  /**
   * Pack ability "Blackout" (Yakuza: Neon Oath): on a day shortened by the hidden side's outage
   * action, no ballot can leak. Off by default.
   */
  outageHidesLeak?: boolean;
  /**
   * Pack switch (Wizard World, the Un-toading Tonic): once per game the protector may spend their night
   * bringing back a player who was removed at night, instead of protecting. Off when absent.
   */
  protectorRevive?: boolean;
  /**
   * Pack ability (Deep Space, "Decontamination"): the protector's visit also removes a frame placed on that
   * player the same night, so it neither fools the investigator nor adds a hidden vote, and the protector
   * gets a private note saying so. Off unless a pack switches it on.
   */
  protectClearsFrame?: boolean;
  /**
   * Pack ability (Deep Space, "Perfect Copy"): the first time each game the silencer role (`blackmailer`) is
   * investigated, the verdict reads clear, and the silencer gets a private note that the disguise was used.
   * Later investigations read true. It does not apply in a game that dealt the silencer as the only hidden-side
   * player (the 6-player preset). Off unless a pack switches it on.
   */
  silencerFirstAuditClear?: boolean;
}

export interface Settings {
  reveal: RevealMode;
  timers: Timers;
  rules: RulesConfig;
}

export interface Player {
  id: string;
  name: string;
  role: Role;
  alive: boolean;
  /** Role publicly sworn on a Sworn Statement, once per game. */
  sworn: Role | null;
  severanceVoteUsed: boolean;
  hrSelfUsed: boolean;
  hrLastTarget: string | null;
  /** True once the protector has spent their one revival (rules.protectorRevive). */
  hrReviveUsed?: boolean;
  /** Set once the silencer's one false-clear investigation has been spent (`rules.silencerFirstAuditClear`). */
  disguiseUsed?: boolean;
  /** How the player left the game, if they did. */
  out: null | { how: 'offboarded' | 'voted'; day: number };
}

/** A private result shown only on one player's phone. */
export interface PrivateNote {
  day: number;
  text: string;
  kind: 'audit' | 'logs' | 'protect' | 'spy' | 'info';
}

export interface SpyBallot {
  action: SpyAction;
  target: string | null;
  /** False while the pick is still open: teammates see it and the player may change it. Absent on a team decision. */
  locked?: boolean;
}

export interface NightSubmissions {
  spy: Record<string, SpyBallot>;
  silence: Record<string, string>;
  audit: Record<string, string>;
  protect: Record<string, string>;
  /** Protector id -> the removed player they bring back tonight (rules.protectorRevive). */
  revive?: Record<string, string>;
  logs: Record<string, string>;
  /** Players without a power answer a joke survey so every phone looks busy. */
  survey: Record<string, string>;
}

/**
 * One answer a player without a night power gave to the joke survey, kept for the end-of-game credits
 * (design/credits.md). Survey answers never affect the rules.
 */
export interface SurveyAnswer {
  /** Player id. */
  id: string;
  /** The night it was asked on. */
  day: number;
  /** Which question the phone showed: an index into the pack's `survey` list, or null if unknown. */
  q: number | null;
  answer: string;
}

export interface Ballot {
  voter: string;
  /** Player id, or null for Abstain. */
  target: string | null;
  severance: boolean;
}

export interface MorningReport {
  day: number;
  offboarded: string | null;
  protectedSave: boolean;
  outage: boolean;
  silenced: string | null;
  /** A player brought back last night by the protector's revival, if any. */
  revived?: string | null;
}

export interface VoteResult {
  day: number;
  totals: Record<string, number>;
  abstains: number;
  tiedIds: string[];
  eliminated: string | null;
  leaks: Ballot[];
  /** What the TV may say about the eliminated player, per the reveal setting. */
  revealed: null | { faction?: Faction; role?: Role };
  seekerWin: boolean;
  noElimination: 'too_few_votes' | 'second_tie' | null;
  /** Set on a revote: how the first, tied vote came out. Awards count these, since everyone voted freely then. */
  firstRound?: { totals: Record<string, number>; abstains: number } | null;
}

export interface LogEntry {
  day: number;
  phase: Phase;
  text: string;
  /** Only shown to everyone after the game ends. */
  secret?: boolean;
}

export interface GameState {
  seed: number;
  rng: number;
  settings: Settings;
  /** Wording for notes, log and awards, from the room's theme pack. */
  text: EngineText;
  players: Player[];
  phase: Phase;
  day: number;
  night: NightSubmissions;
  /** Effects decided at night that apply to the next day. */
  dayEffects: { framed: string[]; outage: boolean; silenced: string | null };
  /** Framed tonight: the Auditor reads them as Spy. */
  framedTonight: string[];
  ballots: Record<string, Ballot>;
  tiebreakIds: string[];
  morning: MorningReport | null;
  lastVote: VoteResult | null;
  /** Every finished vote, for the end-of-game recap and awards. */
  voteHistory: VoteResult[];
  /** Every survey answer a player actually tapped, for the end-of-game credits. */
  surveyLog: SurveyAnswer[];
  notes: Record<string, PrivateNote[]>;
  log: LogEntry[];
  winner: Winner | null;
  seekerWinners: string[];
  /** Rotates each night; breaks Spy ballot ties. */
  spyLeadIndex: number;
}

export type Intent =
  /** `tentative` shows the pick to the team without locking it in; without it the pick is locked. */
  | { type: 'spy'; action: SpyAction; target: string | null; tentative?: boolean }
  | { type: 'silence'; target: string }
  | { type: 'audit'; target: string }
  | { type: 'protect'; target: string }
  | { type: 'revive'; target: string }
  | { type: 'logs'; target: string }
  | { type: 'survey'; answer: string; /** Index of the question the phone showed, for the credits. */ q?: number }
  | { type: 'swear'; role: Role }
  | { type: 'vote'; target: string | null };

export type Result<T = void> = { ok: true; value: T } | { ok: false; error: string };
