# Store: free packs and the paid expansion

**Status**: built Dec 16, 2026. Asked for by Kris for the official launch: Mafia Classic and Corporate
Hell are free to attract players; Wizard World, Deep Space and Yakuza: Neon Oath are one $5.99
expansion. Kris has full access as the admin and can look at the game as a free player.
**Not decided yet**: where the expansion is sold (Kris, Dec 16: decide later). Everything here works
without that choice; the checkout address is one setting.

## Overview

Every pack is always shown in the TV lobby's pack picker. A pack the host has not unlocked wears a
padlock and the price, and choosing it opens the unlock window instead of switching to it. The host
unlocks the expansion once with a code; guests on phones never pay and never see any of this
(founder decision: host pays, guests join free).

## Rules

1. **What is sold** is data, in `data/store.json`: a list of expansions, each with a name, a display
   price, a blurb and its pack ids, plus `buyUrl`, the checkout page. A pack in no expansion is free.
   The default pack must be free. The price there is display text; the checkout sets the real price.
2. **The server decides.** Each room knows the expansions its host has unlocked. Choosing a locked
   pack is refused by the server with a message, and a game cannot be dealt on one. Hiding buttons in
   the browser is never the lock.
3. **Unlock codes.** A code looks like `MF-XXXX-XXXX-XXXX-XXXX-XXXX`. It is a random part plus a seal
   only the holder of the server's `CODE_SECRET` can make, so there is no database of codes. The host
   types it into the unlock window on the TV; the browser remembers it and sends it along next time,
   so the expansion is still there for every later game on that browser. Six wrong tries make a screen
   wait ten minutes. With no `CODE_SECRET` set no code is accepted and the code box is not shown.
4. **The unlock window** shows the expansion's three packs, the price, and where to buy: with a
   `buyUrl`, a QR code and the address ("your code arrives by email"); without one, "On sale soon".
5. **The admin** (Kris) has every pack and the playtest desk, with no code.
   - On a hosted copy the server is given `ADMIN_KEY`. Opening `/tv?admin=<key>` once makes that
     browser the admin from then on (the key is taken off the address at once). `/tv?admin=` forgets it.
   - With no `ADMIN_KEY` (running on your own computer, `npm run dev`), the browser on that same
     computer is the admin. A connection that came through a hosting proxy never is, so forgetting to
     set the key on a hosted copy locks the paid packs for everyone rather than opening them.
6. **Free player view.** The admin's lobby has one extra button, "Admin: full access" / "Admin: free
   player view". In the free view the room has only what codes unlocked, exactly as a new player's
   would: all five packs shown, three locked, the unlock window working. If the room was on a paid
   pack it returns to the default pack. Lobby only. Nobody but the admin is sent that button.
7. **The playtest desk (`/admin`) is admin only**, which settles the open point in
   `design/playtest-roles.md`: players hosting their own games on a hosted copy cannot fix roles.

## Edge cases

- A code for an expansion already unlocked: accepted, nothing changes.
- The browser's saved codes no longer check out (the secret was changed): ignored quietly; the packs
  are locked again and the host can type a new code.
- The host clears their browser data: they type the code again. A code is not used up.
- Unlocking while guests are seated: the picker updates at once; nobody is moved.
- A game is running: the picker is not on screen; nothing changes mid-game.

## Known limits (deliberate, for now)

- **A code can be shared.** It is not tied to a person or a device and is never used up. Stopping
  that needs accounts or a list of activated codes kept on the server, which needs a database; the
  game has none yet. At $5.99 the bet is that most people simply pay.
- **No refunds switch.** A single code cannot be cancelled. Changing `CODE_SECRET` cancels all of them.
- **Running the code yourself unlocks everything** (the local computer is the admin). The lock protects
  the hosted game, which is where players will be.

## Selling it: what is left

1. Pick where it is sold and put that page's address in `buyUrl`.
2. Set `CODE_SECRET` and `ADMIN_KEY` on the host (long random values; never in the repo).
3. Get codes to buyers: `CODE_SECRET=... npm run codes -- --count 500` prints codes to load into a
   checkout service that hands one out per sale. A service that can call the game on each sale could
   instead be given a small endpoint that makes a code on demand (not built).

## Tuning knobs

- `data/store.json`: which packs are paid, the expansion's name, price text, blurb, `buyUrl`.
- `data/packs/index.json`: picker order (free packs first).
- `REDEEM_TRIES`, `REDEEM_WINDOW_MS` in `src/server/main.ts`: the guessing limit.

## Where it lives

- Data: `data/store.json`.
- Server: `src/server/store.ts` (store, codes, who is admin); `Room.admin`, `Room.freeView`,
  `Room.owned`, `locked`, `setFreeView`, `redeem`, `restore` in `src/server/rooms.ts`; messages
  `redeem`, `freeView` and `host` with `adminKey` / `codes` in `src/server/main.ts`.
- Screens: `packPicker`, `shopWindow` in `src/client/tv.ts`; `adminKey`, `savedCodes` in
  `src/client/common.ts`. Phones are untouched.
- Tool: `tools/make-codes.ts` (`npm run codes`).
- Tests: `tests/store.test.ts`. Evidence: `production/qa/evidence/2026-12-16-store/`.

## Acceptance criteria

- A host with no code sees five packs, can play two, and is refused the other three by the server.
- A genuine code unlocks all three; a wrong one, or one made with another secret, does not.
- The admin plays any pack, switches to the free player view and back, and codes work in that view.
- A phone is never sent store information.
