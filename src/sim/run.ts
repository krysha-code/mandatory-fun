/**
 * Balance simulator. Plays thousands of bot games per player count and reports Spy win rate.
 * Usage: npm run sim -- [gamesPerCount] [reveal]
 * Target (Gate 1): Spy win rate between 40% and 55% for every player count.
 */
import { readFileSync } from 'node:fs';
import { createGame, type BalanceData } from '../engine/game.ts';
import type { RevealMode } from '../engine/types.ts';
import { DEFAULT_BOTS, playBotGame } from './bots.ts';

const balance = JSON.parse(readFileSync(new URL('../../data/balance.json', import.meta.url), 'utf8')) as BalanceData;
const games = Number(process.argv[2] ?? 3000);
const reveal = (process.argv[3] ?? balance.rules.defaultReveal) as RevealMode;
const minutesPerDay = 5;

console.log(`Mandatory Fun balance sim: ${games} games per player count, reveal=${reveal}`);
console.log('Players | Spy win | Avg days | Est. minutes | Seeker wins | Verdict');
for (let n = balance.minPlayers; n <= balance.maxPlayers; n++) {
  let spyWins = 0;
  let days = 0;
  let seeker = 0;
  for (let g = 0; g < games; g++) {
    const roster = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
    const s = createGame(roster, { seed: n * 100003 + g * 7919, balance, reveal });
    const r = playBotGame(s, DEFAULT_BOTS);
    if (r.winner === 'spies') spyWins++;
    days += r.days;
    if (r.seekerWon) seeker++;
  }
  const rate = spyWins / games;
  const verdict = rate < 0.4 ? 'too easy for Employees' : rate > 0.55 ? 'too easy for Spies' : 'in range';
  console.log(
    `${String(n).padStart(7)} | ${(rate * 100).toFixed(1).padStart(6)}% | ${(days / games).toFixed(2).padStart(8)} | ${String(Math.round((days / games) * minutesPerDay)).padStart(12)} | ${((seeker / games) * 100).toFixed(1).padStart(10)}% | ${verdict}`,
  );
}
