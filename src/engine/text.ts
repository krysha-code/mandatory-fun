/**
 * The words the rules engine writes: private notes, the end-of-game log and the awards.
 * The rules never depend on these. A theme pack re-words them through `engineText` in its
 * pack.json; anything a pack leaves out falls back to DEFAULT_TEXT (the Corporate Hell wording).
 */
import type { Role, SpyAction } from './types.ts';

export interface EngineText {
  /** Role names as they appear in the end-of-game log. */
  roles: Record<Role, string>;
  /** Spy team action names as they appear in the end-of-game log. */
  actions: Record<SpyAction, string>;
  noteTeam: string;
  noteTeamAlone: string;
  logDealt: string;
  logFirstNight: string;
  logSworn: string;
  logSpyChoice: string;
  logSpyChoiceNoTarget: string;
  logProtected: string;
  noteSaved: string;
  /** To the player who was saved, when the pack rule `saveRevealsProtector` is on. {name} is the protector. */
  noteSavedBy: string;
  /** The protector's revival (rules.protectorRevive): the public log line and the protector's own note. */
  logRevived: string;
  noteRevived: string;
  /** Protector's note when their visit removed a frame (`rules.protectClearsFrame`). */
  noteCleared: string;
  logCleared: string;
  /** Silencer's note when their one false-clear investigation was spent (`rules.silencerFirstAuditClear`). */
  noteDisguise: string;
  logDisguise: string;
  logKilled: string;
  verdictSpy: string;
  verdictPerjury: string;
  verdictClear: string;
  noteAudit: string;
  noteLogs: string;
  noteLogsNone: string;
  logVotedOutSeeker: string;
  logVotedOut: string;
  logEmployeesWin: string;
  logSpiesWin: string;
  logTie: string;
  awardInnocentTitle: string;
  awardInnocentWhy: string;
  awardFallTitle: string;
  awardFallWhy: string;
  awardSurvivorTitle: string;
  awardSurvivorWhy: string;
  awardCaughtTitle: string;
  awardCaughtWhy: string;
  awardSeekerTitle: string;
  awardSeekerWhy: string;
  awardQuietTitle: string;
  awardQuietWhy: string;
}

export const DEFAULT_TEXT: EngineText = {
  roles: { employee: 'employee', auditor: 'auditor', hr: 'hr', it: 'it', spy: 'spy', blackmailer: 'blackmailer', seeker: 'seeker' },
  actions: { offboard: 'offboard', frame: 'frame', outage: 'outage' },
  noteTeam: 'Your fellow Spies: {names}.',
  noteTeamAlone: 'You are the only Spy. Good luck.',
  logDealt: 'Roles dealt: {list}',
  logFirstNight: 'Orientation night begins.',
  logSworn: '{name} filed a Sworn Statement: {role}.',
  logSpyChoice: 'Spies chose {action} on {target}.',
  logSpyChoiceNoTarget: 'Spies chose {action}.',
  logProtected: 'HR protected {name} from Offboarding.',
  noteSaved: 'You saved {name} tonight. HR is calling it a culture win.',
  noteSavedBy: 'Someone came for you tonight. {name} protected you.',
  logRevived: '{name} was brought back.',
  noteRevived: 'You brought {name} back. That was your only one.',
  noteCleared: 'Someone tried to frame {name} tonight. You cleared it: {name} is not a Spy.',
  logCleared: 'The frame on {name} was cleared by their protector.',
  noteDisguise: 'You were audited tonight and read as clean. That will not work twice.',
  logDisguise: '{name} was audited and read as clean, once.',
  logKilled: '{name} was Offboarded.',
  verdictSpy: 'SPY',
  verdictPerjury: 'PERJURY (their Sworn Statement is false)',
  verdictClear: 'NOT A SPY',
  noteAudit: 'Audit of {name}: {verdict}.',
  noteLogs: 'Logs for {name}: they targeted {targets}.',
  noteLogsNone: 'Logs for {name}: no activity.',
  logVotedOutSeeker: '{name} was voted out and collected the severance package.',
  logVotedOut: '{name} was voted out.',
  logEmployeesWin: 'Employees win.',
  logSpiesWin: 'Spies win.',
  logTie: 'Tie between {names}.',
  awardInnocentTitle: 'Most Suspicious Innocent',
  awardInnocentWhy: '{n} votes against them, all of them wrong.',
  awardFallTitle: 'The Fall Guy',
  awardFallWhy: 'First honest employee the group voted out.',
  awardSurvivorTitle: 'Most Likely to Be Promoted After This',
  awardSurvivorWhy: 'A Spy who made it to the end.',
  awardCaughtTitle: 'Workplace Menace',
  awardCaughtWhy: 'The last Spy standing, until the vote.',
  awardSeekerTitle: 'Severance Package',
  awardSeekerWhy: 'Got fired on purpose. Paid in full.',
  awardQuietTitle: 'Quietest Threat',
  awardQuietWhy: 'Not a single vote against them all game.',
};

/** Fills a pack's partial wording in over the defaults. */
export function mergeText(over?: Partial<EngineText> | null): EngineText {
  return { ...DEFAULT_TEXT, ...(over ?? {}), roles: { ...DEFAULT_TEXT.roles, ...(over?.roles ?? {}) }, actions: { ...DEFAULT_TEXT.actions, ...(over?.actions ?? {}) } };
}

/** Replaces {placeholders} in a template. */
export function fill(template: string, vars: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
