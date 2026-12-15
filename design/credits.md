# The end-of-game credits

Requested by Kris, Dec 15, 2026: after the game is won, play a credits-like video that shows how the
common roles with no abilities answered the random questions they were given.

## What plays

Players whose role has no night power (Employee / Paesano, and the Severance Seeker) answer a joke
question on their phone each night, so every phone looks busy. Nobody sees those answers during the
game. Once a side has won, the TV plays, in order:

1. **The verdict**, as before: the win picture and the narrator's closing line.
2. **Title card.** Letterbox bars close in over the pack's art, with the pack's own title for the
   credits ("What the Paesani Told Nonna", "The Results Are In"). The narrator introduces them
   (`credits` in `narration.json`) and the music changes to the pack's main theme.
3. **The crawl.** One card per player who answered: portrait, both names, role, and for each answer
   the night, the question they were shown and what they tapped, in large type.
4. **The cast.** Everyone at the table with the role they turned out to have.
5. **The small print**, a few joke lines per pack, and a closing card.

Then the credits fade into the usual end screen (awards, standings, Play again), and the narrator
points at Play again as before.

## Which answers are shown

- Only answers a player actually tapped. A night that ran out of time ("no answer") is left out.
- Only roles with no night power. A role with a power never appears, whatever its phone sends.
- At most `perPlayer` answers per player, to different questions where they have them, and at most
  `maxAnswers` in all. When that is too tight, everyone keeps a first answer before anyone gets a
  second (`pickCredits` in `src/engine/credits.ts`). No chance is involved.
- If nobody answered anything, there are no credits and the end screen comes up as before.
- Test bots answer the survey for real, so a host trying the game alone sees credits too.

The phone sends the number of the question it showed along with the answer; the engine keeps both
in `GameState.surveyLog`. Answers still have no effect on the rules.

## They never get in the way

A cinematic once stayed up and covered the Play again button. The credits are built so that cannot
happen:

- They are decoration on top of the end screen. The game has ended; the server waits for nothing.
- **Play again** (or Back to the lobby, at the replay cap) is a button on the credits the whole
  time, next to **Skip credits**. Esc skips too.
- They end by the clock, not by the animation: title card, crawl and closing card add up to at most
  `credits.maxSeconds`. A long crawl scrolls faster rather than run over.
- Anything that moves the room on (Play again, lobby, a new game) removes them from the page.
- The end screen has a **Roll the credits** button to watch them again.

Measured: about 43 seconds with 8 players, 55 with 12.

## Adding or changing things

| What | Where |
| --- | --- |
| Switch credits off, time limit, how many answers | `data/balance.json` `credits` (`enabled`, `maxSeconds`, `perPlayer`, `maxAnswers`) |
| Questions and answers | `data/packs/<id>/narration.json` `survey`, `surveyAnswers` |
| Narrator's line over the title card | `credits` in the same file (then `npm run voice -- --pack <id>`) |
| Title, small print, closing card, button words, art | `data/packs/<id>/pack.json` `credits` (`art`, `kicker`, `title`, `sub`, `asked`, `castTitle`, `fine`, `end`, `skip`, `again`) |
| Music | `pack.json` `music.credits`; falls back to the lobby theme |
| The film itself | `src/client/credits.ts`, `public/credits.css`; the flow is `rollCredits` in `src/client/tv.ts` |

A pack needs nothing in `pack.json` for credits to work: without a `credits` block it gets plain
default words, its title art and its lobby theme. It does need the `credits` narrator lines, because
every pack carries the same narration keys.

Tests: `tests/credits.test.ts`; `tools/uat.mjs` checks the credits come up, offer Play again and
Skip, and leave by themselves.
