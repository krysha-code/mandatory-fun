# UAT cycle on all five packs (Dec 15, 2026)

Scope: Mafia Classic, Wizard World, Corporate Hell, Deep Space and Yakuza: Neon Oath on main after
PRs 9 to 17 (story intro, credits film, leaked-ballot chance, retuned line-ups, pack `rules` and the
pack abilities). Goal: find and fix defects before a group plays, and say plainly what a script
cannot judge.

## How it was tested

- **Content audit**, new `tools/audit-packs.mjs`: for each pack, every text key and narration line
  the screens ask for, every art file `pack.json` names, every cast and reveal clip, survey counts,
  the five music slots and role fields. `--loudness` measures music and narrator levels (ffmpeg
  ebur128). Plus `tools/gen-voice.ts --dry-run` per pack for missing or stale clips.
- **Scripted games through the real pages**, `tools/uat.mjs`: a TV and 6 to 12 phone pages in headless
  Chromium with robot players and bad-Wi-Fi events. It checks each screen for overflow, console
  errors, failed requests, phones out of step, stacked music, that the intro plays and ends, and that
  the credits appear and Play again works from them.
- **Pack abilities on purpose**, new `tools/uat-abilities.mjs`: a steered 8-player game per pack with
  the real TV as host; a real phone page takes the seat over at the moment that matters.
- **The test suite**, run whole many times in a row to catch the network test that sometimes failed.

## Games played

| Pack | Players | Games | Events | Result |
|---|---|---|---|---|
| Mafia Classic | 9 | 2 | lost phone | clean |
| Mafia Classic | 12 | 1 and replay started | sleep, leave | clean |
| Wizard World | 8 | 1 and replay started | sleep, late, lost | clean |
| Wizard World | 12 | 1 and most of a replay | leave, TV reload | clean (the run's time limit ended game two on day four) |
| Corporate Hell | 6 | 2 | lost phone, TV closed | clean |
| Corporate Hell | 9 | 2 | sleep, late | clean |
| Deep Space | 7 | 2 | reload, leave | clean |
| Deep Space | 11 | 1 and replay started | late | clean |
| Yakuza | 10 | 2 | TV reload, sleep | clean |
| Yakuza | 6 | 4 (to the replay cap) | reload | clean; "4 in a row" notice and Back to the lobby shown |

"Clean" means the script raised no finding. In every game the intro ran 25 to 35 seconds and ended by
itself, and Play again was clicked on the credits. Robot players vote at random, so who won says
nothing about balance.

## Pack abilities

All checks pass (`node tools/uat-abilities.mjs`):

- **Wizard World, Un-toading Tonic**: a villager toaded on night two is offered to the Potioneer on
  night three under the antidote choice; one tap brings them back; the TV names them in the morning;
  the Potioneer has no potion task from the next night on.
- **Deep Space, Decontamination**: the Medic who quarantines a Marked player is told the Mark was
  removed. **Perfect Copy**: the first bioscan of the Prime Echo reads HUMAN and the Prime Echo is
  told the copy is spent; the second scan reads ECHO.
- **Yakuza, Debt of Honor**: the saved player's phone names the Bodyguard. **Blackout**: the outage
  day is announced and no ballot leaked on it.

## Defects found and fixed

| # | Defect | Fix |
|---|---|---|
| 1 | Deep Space said "All twelve lamps are lit", "all twelve cabin doors" and similar at any table size | Four narrator lines and the first-morning title reworded to "every"; four clips re-recorded |
| 2 | Deep Space night music 8 dB louder than any other pack's, day music 3 dB louder | Lowered in place to the level of the other packs |
| 3 | Deep Space and Mafia Classic narrators 3 to 4 dB quieter than the other three | Raised with a limiter; all five narrators now within about 1 dB |
| 4 | Lobby pack picker: with five packs the "Playing" badge covered pack names | Badge only on the chosen pack, in the bottom corner |
| 5 | Roster tag for a silenced player carried the whole sentence and spilled out of the card | Tag shows the short name (Omertà, Babble Hex, ...) with the sentence as tooltip |
| 6 | Morning text put the silenced player's name before the narrator's line about them | Narrator line first, then the name, as it is spoken |
| 7 | `tests/e2e.test.ts` failed about one full-suite run in ten: its game loop was a fixed number of 50 ms steps and phones sent stale skips | Loop bounded by the clock, host skips each scene once, waits fail with a reason |
| 8 | Network tests used fixed ports, so a server left over from an interrupted run made the next run hang | Server reports its real port (`PORT=0` works); tests share `tests/server-harness.ts` on a free port and always stop the server |

After 7 and 8 the whole suite passed 12 times in a row.

Nothing was missing in any pack: no clip, art file, music slot or text key.

## What still needs real people

- **Ears.** Levels are measured and clips are checked by transcription only. Nobody has listened to
  the three new narrators at length, to the re-levelled Deep Space and Mafia Classic clips, or to
  music under narration in a real room on real TV speakers.
- **Names said aloud.** "Twang the Bard" sometimes transcribes as "Twain".
- **Whether the abilities are fun and understood** from the phone text alone, and whether Perfect Copy
  feels fair to the Xenobiologist.
- **Balance with people.** Win rates come from bots.
- **Length and pacing** of the intro (about 30 s) and credits (43 to 55 s) with a real group.
- **Real phones.** iPhone Safari and Android Chrome on home Wi-Fi; the script uses desktop Chromium.
- **Deep Space pack tagline** still says "Twelve answered the signal"; left as flavour.
