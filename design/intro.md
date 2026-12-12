# The animated story intro

Requested by Kris, Dec 12, 2026: when the host presses Start, run a short animation while the
narrator tells an opening story that sets the mood. The animation may be the same every time; the
story should differ from game to game and may continue across replays with the same lobby.

## What plays

When a game is dealt (Start in the lobby, or Play again on the end screen) the TV plays a short
film before night one:

1. **Opening shot.** Black screen, letterbox bars close in, and the camera pushes slowly into an
   establishing picture with weather drawn over it (rain in Mafia Classic, fog and embers in
   Corporate Hell). The story's title and the chapter appear over it.
2. **Second shot** (chapter one only): the camera pans across a second picture.
3. **Roll call.** Tonight's players are dealt onto the screen one by one, with both of their names.
   From the second game on, each card carries the seat's tally from tonight's standings.
4. **Title card.** MANDATORY FUN and the pack name slam in over the pack's key art, and the film
   fades into the usual "Night 1" scene.

Each narrator line cues the next picture, so the film always keeps time with the voice. Every line
is also shown as a caption in the lower bar, for a noisy room or a muted narrator.

Phones show "Eyes on the big screen" until the intro ends; the role card arrives with night one.

## The stories

`narration.json` has `stories`: each is a serial in four chapters (one per game of a full run of
replays, see `design/replay.md`).

- A game started from the lobby begins a **new story at chapter one**. Stories are dealt by the
  director's bag (`design/replay.md`), so two runs in a row never tell the same story, and the TV's
  memory of what it played carries to new rooms.
- **Play again continues the same story** with the next chapter. The last game before the replay
  cap always gets the final chapter, so the story ends when the run does
  (`chapterFor` in `src/server/rooms.ts`; without a cap the story loops).
- From chapter two on the narrator first **looks back at who won the last game**
  (`storyAfterSpies`, `storyAfterEmployees`), over the roll call and its standings.
- A chapter replaces the old "back again" line on night one (`replay`, `lastRound`); those are
  still used when intros are switched off.

Chapter one has four lines (two shots, roll call, title card); later chapters have three (one
shot, roll call, title card) plus the look-back. That is about 30 seconds for a first game and
about 26 for a replay. Shipped: two stories per pack. All of it is original writing in the pack's
voice: no film quotes, characters or likenesses.

| Pack | Stories |
| --- | --- |
| Mafia Classic | The Secret of the Sauce; The Wedding of the Century |
| Corporate Hell | The Merger; The Four Million Dollar Snack Budget |

## It always ends

A cinematic once stayed up and covered the Play again button, so the intro is owned by the server:

- The game is dealt but night one has not started; nobody can act (`Room.intro`).
- The intro ends when the TV reports the story told (`narrated` with phase `intro`), when the host
  presses **Skip intro** (button on the film, or Esc), or after `intro.maxSeconds` on the server's
  own clock, whichever comes first. A TV with no sound, a closed tab or a reload cannot hold it up.
- When the server says the intro is over, the TV removes the film from the page entirely.
- End game during the intro goes back to the lobby as usual.

## Adding or changing things

| What | Where |
| --- | --- |
| Switch intros off, or change the upper time limit | `data/balance.json` `intro.enabled`, `intro.maxSeconds` |
| Stories and chapters | `data/packs/<id>/narration.json` `stories` (then `npm run voice -- --pack <id>`); clips are `story-<story id>-<chapter>-<line>` |
| Look-back lines | `storyAfterSpies`, `storyAfterEmployees` in the same file |
| The shots, their weather (`rain`, `dust`, `fog`, `scan`) and camera move (`push`, `pan`) | `data/packs/<id>/pack.json` `intro.shots`; art prompts `intro-*` in `art-prompts.json` |
| Music under the intro | `pack.json` `music.intro`; falls back to the lobby theme |
| On-screen words | `pack.json` `ui`: `introKicker`, `introChapter`, `introCastTitle`, `introSkip`, `phoneIntroTitle`, `phoneIntro` |
| The film itself | `src/client/intro.ts`, styles under "Animated story intro" in `public/style.css` |

A story needs one chapter per game of a full run (replay cap + 1) and at least three lines per
chapter: the last line lands on the title card, the one before it on the roll call.

Tests: `tests/intro.test.ts`; the end-to-end test and `tools/uat.mjs` both sit through the intro.
