/**
 * The end-of-game credits: which survey answers the TV shows once a game is won.
 *
 * Players whose role has no night power answer a joke question on their phone each night, so every
 * phone looks busy. Nobody sees those answers during the game; the credits finally show them.
 * This module only chooses what is shown. It uses no chance, so the same game always rolls the same
 * credits. Design: design/credits.md.
 */
import type { CreditsConfig } from './game.ts';
import type { GameState, SurveyAnswer } from './types.ts';

/** What the TV needs to roll the credits of a finished game. */
export interface CreditsCue {
  /** Longest the credits may run, in seconds. */
  maxSeconds: number;
  /** The answers to show, grouped by player in seating order, each player's in the order they were asked. */
  answers: SurveyAnswer[];
}

/**
 * Chooses the answers for the credits from everything that was logged.
 * Each player gets at most `perPlayer` answers, to different questions where they have them. When
 * that is still more than `maxAnswers`, everyone keeps their first answer before anyone gets a second,
 * so a big table does not push the quiet end of it off the screen.
 */
export function pickCredits(log: SurveyAnswer[], order: string[], perPlayer: number, maxAnswers: number): SurveyAnswer[] {
  const per = Math.max(0, Math.floor(perPlayer));
  const max = Math.max(0, Math.floor(maxAnswers));
  const lists = order.map((id) => {
    const mine = log.filter((a) => a.id === id).sort((a, b) => a.day - b.day);
    const fresh: SurveyAnswer[] = [];
    const repeats: SurveyAnswer[] = [];
    for (const a of mine) (a.q !== null && fresh.some((f) => f.q === a.q) ? repeats : fresh).push(a);
    return [...fresh, ...repeats].slice(0, per);
  });
  const keep = lists.map(() => 0);
  let left = max;
  for (let round = 0; round < per && left > 0; round++) {
    for (let i = 0; i < lists.length && left > 0; i++) {
      if (lists[i].length > round) {
        keep[i]++;
        left--;
      }
    }
  }
  return lists.flatMap((list, i) => list.slice(0, keep[i]).sort((a, b) => a.day - b.day));
}

/** The credits for a game, or null when it has not ended, credits are switched off, or nobody answered anything. */
export function creditsFor(s: GameState, cfg: CreditsConfig | undefined): CreditsCue | null {
  if (!cfg?.enabled || s.phase !== 'ended') return null;
  const answers = pickCredits(s.surveyLog, s.players.map((p) => p.id), cfg.perPlayer, cfg.maxAnswers);
  return answers.length ? { maxSeconds: cfg.maxSeconds, answers } : null;
}
