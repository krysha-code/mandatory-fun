# Playtest roles (the playtest desk)

**Status**: built Dec 16, 2026. Asked for by Kris: playtests are usually two people plus test bots, so
the two people need to be able to land on the roles being tested instead of waiting for the shuffle.

## Overview

A private host page, `/admin` ("Playtest desk"), lets the host choose the role any seat (person or
bot) is dealt. Every seat left on **Random** is dealt from the remaining roles as usual. With nothing
chosen the game deals exactly as before. It works in every pack, because packs only rename the seven
engine roles.

## Rules

1. **Reaching it.** Open `/admin` in the same browser as the TV screen; it attaches to that TV's room.
   Nothing on the TV or the phones links to it. The desk shows a QR code that opens the same desk on the
   host's own phone, for when other people can see the computer screen. The link carries the room's host
   key, so it is not for players.
2. **Choosing.** One picker per seat: Random, or one of the pack's seven roles. Changes are allowed at
   any time; a game already running is not changed, they apply from the next game dealt.
3. **They stay.** Choices persist through Play again and back to the lobby until changed or cleared
   ("Back to all random"). Removing a player drops their choice.
4. **Side sizes never change.** The hidden side keeps the size the preset for that player count gives it
   (`data/balance.json`), so a playtest game is still a balanced game.
   - A fixed role the preset deals uses that card; the deal is still exactly the preset.
   - A fixed role the preset does not deal at that size replaces a card of the same side, plainest
     first: on the hidden side `spy` then `blackmailer`; on the other side `employee`, `seeker`, `it`,
     `hr`, `auditor`. (The solo role shares seats with the open side.)
   - Asking for more hidden-side players than the size has seats (or more of the other side than it has)
     cannot be dealt. The desk says so at once, and Start game is refused with the same message.
5. **Nobody is fooled.** While any role is fixed the TV shows a small "Playtest" mark in the lobby, and
   "Playtest deal" during a game dealt that way. It never shows who got what. Only desk screens are sent
   the fixed roles; the TV and the phones are sent only the count.
6. **Seeing the deal.** During a game the desk can show every player's dealt role behind a "Show this
   game's roles (spoilers)" button, off by default.

## Edge cases

- Fewer than the minimum players: no preset yet, so nothing is checked until enough have joined.
- A choice valid at 7 players may be invalid at 6: the check runs against whoever is seated now.
- Late joiners are dealt in next game and can be given a role like anyone else.

## Where it lives

- Engine: `dealAround`, `deckOf`, `NewGameOptions.fixed` in `src/engine/game.ts`.
- Room: `Room.fixed`, `Room.desks`, `fixRole`, `clearFixed`, `fixedProblem` in `src/server/rooms.ts`;
  messages `fixRole`, `fixClear` and `host` with `desk: true` in `src/server/main.ts`.
- Screens: `src/client/admin.ts`, `public/admin.html`; the TV mark is `playtestMark` in `src/client/tv.ts`.
- Tests: `tests/playtest-roles.test.ts`. Evidence: `production/qa/evidence/2026-12-16-playtest-roles/`.

## Who can use it

Only the game admin (decided Dec 16, 2026 with the paid expansion, `design/store.md`): on your own
computer that is the browser on the same machine; on a hosted copy it is the browser that opened
`/tv?admin=<ADMIN_KEY>`. The desk's phone QR works for an admin's room without the key. Players
hosting their own rooms on a hosted copy are refused the desk and its two messages.
