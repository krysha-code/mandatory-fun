# Replay and variety

Requested by Kris, Dec 11, 2026: let the same lobby play again without re-joining, cap it at three
replays in a row if a cap is needed, and vary the narrator's lines and the scenes between replays
and between new games.

## Play again

- The end screen on the TV offers **Play again** and **Back to the lobby**.
- Play again keeps every seat, deals new roles and goes straight to night one. Phones do nothing:
  they stay on the page and receive a new role.
- A player whose phone is away keeps their seat (a sleeping phone reconnects by itself). The end
  screen lists who is away so the host can go to the lobby and remove them instead.
- **Cap:** `replay.maxInARow` in `data/balance.json`, set to 3, so a run is at most four games.
  After the last one only the lobby is offered. Starting again from the lobby begins a new run.
  A cap is not technically required; it is kept as a deliberate pause where people can join or
  leave, the host can switch pack, and the table resets. `0` removes the cap.
- The narrator opens a replay with a `replay` line and the final game of a run with a `lastRound`
  line, before the usual first-night line.
- Since Dec 12, 2026 every game opens with the animated story intro, and a replay continues the
  run's story with its next chapter (`design/intro.md`). The `replay` and `lastRound` lines are
  only spoken when intros are switched off.

## Tonight's standings

The room counts games played and games won per seat for as long as it is open. A win is your side
winning, or the solo win of the role that wants to be voted out. From the second game on, the TV
shows each player's tally on the end screen and in the lobby, and phones show their own. A seat
removed in the lobby loses its tally. Standings are cosmetic and never affect the rules.

## Variety: the director

`src/server/director.ts`. Every story beat (a night opening, a death, a verdict, a backdrop) has
several versions. For each beat the director keeps a shuffled bag of its versions and deals them
one at a time:

1. A version cannot return until every other version of that beat has been used.
2. A refilled bag never starts with the version used last.
3. The bags belong to the room, so they carry across replays and across runs in the same room.
4. The TV remembers in the browser (`localStorage`, key `mf-heard`) the last 40 versions it played
   per beat and hands them to the server when it opens a new room. The first bag for each beat then
   starts with versions this TV has not played lately, followed by the ones it has, oldest first.
   So a brand-new game on the same TV also opens differently.

The server chooses (`RoomManager.cue` in `src/server/rooms.ts`) and sends the choices to every
screen as `picks`, so the TV and any second TV always agree. A beat the server does not name falls
back to the TV's own per-game shuffle (`variant()` in `src/client/common.ts`).

Death scenes are not rotated: they show the victim's own character (see `design/packs.md`).

### Scenes

In `pack.json`, the art slots `night`, `morning`, `day` and `votedOut` may be a single file name or
a list of interchangeable versions. The director deals one per day. Each pack ships three versions
of the night, morning and day backdrops and two of the voted-out scene.

### Why a bag and not plain chance

With plain chance and 10 versions of a line, a lobby playing four games hears a repeat within the
first four uses about half the time, and people notice repeated jokes far more than they
notice new ones. A bag spends all the material before repeating any of it.

## Tuning

| Knob | Where | Now |
| --- | --- | --- |
| Replays in a row | `data/balance.json` `replay.maxInARow` | 3 |
| Versions per line | `data/packs/<id>/narration.json` (then `npm run voice -- --pack <id>`) | 3 to 12 |
| Versions per scene | `data/packs/<id>/pack.json` `art.<slot>` (then `npm run art`) | 2 to 3 |
| History a TV keeps per beat | `HEARD_LIMIT` in `src/client/tv.ts`, `RECENT_LIMIT` in `src/server/director.ts` | 40 |

Tests: `tests/director.test.ts`, `tests/replay.test.ts`.
