# Playtest readiness: UAT and review rounds (Dec 12, 2026)

Goal: a group of real people can play over home Wi-Fi (TV on the host's Mac at `localhost:3000/tv`,
phones joining by the lobby QR code) without the game getting in the way. Scope: both packs, 6 to 12
players, several games in a row, avatar selection (PR 7) included.

## How it was tested

- **Code review** of the room server, rules engine entry points and both screens, looking for what a
  real group hits and scripted tests do not: phones that sleep, dropped Wi-Fi, lost tabs, late
  arrivals, host slips.
- **Scripted games through the real pages** with `tools/uat.mjs`: a TV and up to 12 phone pages in
  headless Chromium, robot players that tap whatever their phone shows, and every phone behind its own
  small network proxy so its connection can be frozen (asleep or out of range: nothing gets through and
  nothing is closed) or cut. The script checks every screen for layout overflow, console errors, failed
  requests, phones out of step with the game, stacked music, and that Play again takes a real click.
- **Unit tests** for each server fix: `tests/resilience.test.ts`.

Run it: start the server (`PORT=3111 npm run dev`), then
`node tools/uat.mjs --players 8 --games 2 --chaos sleep,reload,lost,late,tvreload,tvclose,leave`.

## Round 1, on main before any change

8 players, Mafia Classic, all events. Four blockers for a real group:

| # | What happened | Why |
|---|---|---|
| 1 | A phone that slept during the discussion never came back. 30 s after waking it still showed the discussion while the room was voting. | A connection that dies silently still looks open to the browser. Nothing checked it, so the page never reconnected. |
| 2 | A player who closed the tab (or re-scanned the QR in another browser) could not get back in: "A game is in progress". | A seat could only be reclaimed with a token saved in that browser. |
| 3 | A late arrival was turned away until the game ended, and then had to try again by hand. | Joining was refused while a game was running. |
| 4 | Closing the TV tab by accident and reopening `/tv` opened a new empty room. The game in progress was lost. | The TV kept its room in tab storage only. |

Found in review, same round:

| # | Issue |
|---|---|
| 5 | A player whose phone is off or who went home made every night and every vote run to the full clock. |
| 6 | The server had no "is this phone still there" check, so the TV showed sleeping phones as present. |
| 7 | An error while handling one message, or one broken connection, could stop the server for everyone. |
| 8 | After a reload of the TV page the browser blocks sound until a click. The narrator "finished" each scene instantly, so scenes flashed by in silence with no hint why. |
| 9 | The host had no way to remove a duplicate or stray player from the TV, and no way to end a game that was started by mistake. |
| 10 | On the phone, the closed role card filled the screen, so the night task and the vote buttons were below the fold. Its border colour also showed the player's side while "hidden". |
| 11 | The Mac's network address for the QR code was "the first one found", which can be a VPN. |
| 12 | The same seat open in two tabs would have fought over the connection. |
| 16 | The join form was redrawn when the connection or pack changed, wiping a name being typed. |

## Fixes

| # | Fix | Where |
|---|---|---|
| 1, 6 | Screens ping the server every 3 s, check at once when the page is shown again, and reconnect the moment the link stops answering. The server pings every phone and drops the dead ones. Phones show "Reconnecting..." while the link is down. | `src/client/common.ts` `connect`, `src/server/main.ts` heartbeat |
| 2 | Typing the same name takes the seat back when that seat's phone is not connected. Same seat, same role. | `RoomManager.join` |
| 3 | A newcomer can sit down at any time. Mid-game they see "You are in for the next one" and are dealt in on Play again or the next start. The TV end screen lists who is joining. | `RoomManager.join`, `play.ts`, `tv.ts` |
| 4 | The TV remembers its room across reloads and closed tabs. `/tv?new` opens a fresh room. | `tv.ts` |
| 5 | Once everyone who is connected has acted, the phase waits `awayGraceSeconds` (8) for the rest, then moves on. A player who reconnects in that window gets `rejoinSeconds` (15) to act. | `RoomManager.maybeEarly`, `data/balance.json` |
| 7 | Message handling is wrapped, connection errors are handled, and an unexpected error is logged instead of ending the process. A second copy on the same port explains itself. | `src/server/main.ts` |
| 8 | When the browser blocks sound, the TV shows "Sound is off. Click anywhere on this screen" and gives each line reading time until then. | `fx.ts`, `tv.ts` |
| 9 | Lobby cards have a remove button. A running game has a two-press "End game" button. | `tv.ts` |
| 10 | The closed role card is one line and shows no side colour. | `play.ts` |
| 11 | Home Wi-Fi address ranges and the Wi-Fi/Ethernet ports are preferred. | `lanAddress` |
| 12 | A seat opened on a second screen tells the first one to stop; it offers "Play on this screen instead". | `RoomManager.join`, `play.ts` |
| 16 | The join form keeps what was typed when it is redrawn. | `play.ts` |
| — | `npm run party` starts the game and keeps the Mac and its display awake. The lobby QR code is larger. | `package.json`, `style.css` |

## Round 2, fixes plus avatars

Same script. All four blockers gone: the sleeping phone was back 0.3 to 5.8 s after waking (the script
cannot fire the "page shown again" event, so real phones should sit at the low end), the lost tab
rejoined into the same role, the late arrival was seated and dealt into game 2, the reopened TV tab
picked the game up. New findings, fixed:

| # | Finding | Fix |
|---|---|---|
| 13 | The returning sleeper could still miss the vote: the 8 s grace did not restart when they came back. | `rejoinSeconds` window (see 5). |
| 14 | A standoff between 3 or more players ran off the TV: the title was too big, and the panel behind it overflowed by 45 px. | Title scales with the number of names; the panel refits when the speaker changes. |
| 15 | Test bots plus a late arrival in the same room crashed the bots' night move. | Bots ignore seats that are not in the game. |

## Round 3, breadth

| Run | Result |
|---|---|
| 6 players, Mafia Classic, sleep + late arrival | clean |
| 7 players, Mafia Classic, lost tab | clean |
| 12 players, Mafia Classic, sleep + reload + a player leaving | clean |
| 9 players, Corporate Hell, 2 games, sleep + lost tab + late arrival + TV reload | clean |
| 10 players, Corporate Hell, reload | clean |
| 8 players, Mafia Classic, games back to back with Play again, sleep + a player gone for good + TV tab closed | games 1 and 2 clean, Play again clickable 0.1 s into each ending, the departed player's seat kept and never stalled a night; game 3 was still clean when the run's time limit cut it off |

Pacing seen with instant robot players (narration plays in real time): morning 20 to 36 s, vote results
34 to 44 s, ending 24 s before Play again is pointed at. A two-way standoff is 72 s; each extra tied
player adds 20 s.

## Not covered, needs people

- Real iPhones and Android phones on real Wi-Fi. Headless Chromium stands in for all of them.
- Whether the narrator can be heard and followed in a room of talking people. Clips were checked by
  transcription only.
- Whether 80 s is enough for a first night with first-time players.

## Known and left as is

- Play again is pressed on the TV only.
- Corporate Hell has no music; sound effects are synth placeholders.
- Phones on plain `http` cannot be kept awake by the page. They will sleep in a three-minute discussion
  and reconnect when woken; that is what fixes 1 and 5 are for.
- Anyone can take an *unconnected* seat by typing its name. Fine among friends; revisit before going online.

## Evidence

Screens touched, in `production/qa/evidence/2026-12-12-playtest-readiness/`: TV lobby with remove
buttons, TV sound notice, TV End game confirm, TV night with a player away, phone reconnecting banner,
phone with the role card closed, phone late arrival waiting, phone seat moved to another screen.
