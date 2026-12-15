# Spoken guidance

Requested by Kris after the first playtest, Dec 11, 2026: a new player should be able to play by
ear, with far less reading; the narrator may call players by their character's name; music must
never stack or compete with the narrator.

## Principles

1. **Story first, then one short instruction.** Every phase opens with its story line, followed by
   what to do, in character and in one or two sentences.
2. **Full how-to once, short cues after.** The first game a room plays explains every step
   (`roles`, `nightHow`, `discussHow`, `voteHow`). From day two, and in every later game, the
   narrator only gives a short cue (`nightGo`, `discussGo`).
3. **No per-play cost.** Everything is recorded ahead of time. Nothing is generated while people
   play, so a game costs nothing to run and works without any keys.
4. **The narrator never talks over himself.** A sentence being spoken always finishes; whatever was
   queued behind it is dropped when a newer line arrives. Only the host pressing Start, Skip, Play
   again or Back to the lobby cuts him off.

## Character names

Every player wears one of the pack's 12 characters (the portrait they are dealt in the lobby). The
narrator calls players by that character's name: recording the names people type in would need
text-to-speech during play (cost, delay, a second voice), so it is not done. Every screen therefore
shows both names: the typed name, with the character's name under it; sentences on the TV read
"Big Sal (Kris)". Phones show "Tonight you are Big Sal" in the lobby.

In `narration.json`:

- `cast` holds lines with `{name}`, recorded once per character as `cast-<kind>-<portrait>.mp3`:
  `killed`, `out`, `leakFrom` ("... voted for") and `name` (the bare name, used for the leaked
  ballot's target, the standoff speakers and the silenced player).
- `reveal` holds one line per role (`reveal-<role>.mp3`) for rooms that reveal the full role;
  `sideSpies`, `sideEmployees`, `sideNeutral` cover the default "side only" reveal.
- `pack.json` may give `spokenNames` to spell a name the way it should be said.

## What is said when

| Moment | Lines, in order |
| --- | --- |
| Lobby, first click | `intro`, `howToJoin` |
| Lobby reaches the minimum | `lobbyReady` |
| Game start (Start or Play again) | The story intro: this game's chapter of the run's story, with `storyAfterSpies` / `storyAfterEmployees` from chapter two on (`design/intro.md`) |
| Night one | (`replay` or `lastRound`, only when intros are switched off), `orientation`, then `roles` + `nightHow` in a first game, else `nightGo` |
| Later nights | `night`, `nightGo` |
| Night, 15 seconds left and someone has not acted | `nightNudge` |
| Morning with a death | `offboarded` (suspense card), `cast.killed` (victim revealed), side or role, `ghostHow` on the game's first elimination, then `outage`, `silenced` + `cast.name` |
| Discussion | `discussion`, then `discussHow` (first game, day one) or `discussGo` |
| Discussion, 30 seconds left | `discussWarn` |
| Vote | `vote`, plus `voteHow` on day one of a first game |
| Standoff | `tie`; each speaker gets `cast.name` + `floorGo`; then `tieRevote` |
| Results | `fired` (suspense card), `cast.out`, side or role, `ghostHow` if first; then, only when a ballot leaked (about half of all votes), `leak`, `cast.leakFrom`, `cast.name` or `leakAbstain` |
| End | `spyWin` or `employeeWin`, then `again` (or `capReached` at the replay cap) |

## Pacing

The morning and the vote results are scenes nobody acts in. The TV tells the server when the
narrator has finished them (`narrated`) and the game moves on about a second later, so there is no
dead air after a short line and no line is cut off by the clock. `morningSeconds` and
`resultsSeconds` in `data/balance.json` are now only upper limits. Night one has its own, longer
clock (`firstNightSeconds`) to fit the how-to-play, and a standoff starts with
`tiebreakIntroSeconds` for the narrator before the first speaker's 20 seconds begin. With the
narrator switched off, each line is given reading time on screen instead.

## Music

One track at a time. A new scene cross-fades to its track and every other track is faded out and
stopped (the earlier build could leave old tracks playing underneath, which is the stacking Kris
heard). While the narrator talks the music drops to about a tenth of its normal level within a
quarter of a second, and returns over about a second and a half when he stops. Levels are the
constants at the top of `src/client/fx.ts`.
