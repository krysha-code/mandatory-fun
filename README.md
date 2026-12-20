# Mandatory Fun

A phone-and-TV social deduction party game for 6 to 12 players (up to 16 in the Mafia Classic pack). One screen runs the
show; everyone plays on their own phone in the browser. A hidden team works against
the group, and the group tries to find them first.

Mandatory Fun is the game. The story it tells comes from a **pack**, picked on the host
screen before each game. Every pack plays by the same rules and has its own characters,
roles, script, art, narrator and music:

| Pack | Story |
| --- | --- |
| **Mafia Classic** (default) | A Little Italy neighborhood against the Family, told like an overly dramatic mob movie. |
| **Corporate Hell** | A leadership retreat where Corporate Spies try to take over the company. |

How packs are built, and how to add one: [design/packs.md](design/packs.md).

Built on the [Claude Code Game Studios](docs/STUDIO-TEMPLATE-README.md) template.
Rules: [design/v2-rules.md](design/v2-rules.md). Original concept: [design/handoff/](design/handoff/).

## Run it on your Mac

```bash
npm install
npm run dev
```

Then:

- **TV / host screen:** open `http://localhost:3000/tv` in Chrome (full screen it, or AirPlay/HDMI to the TV).
- **Phones:** on the same Wi-Fi, scan the QR code on the TV lobby (or open the "Phones join at" address the terminal prints and enter the room code).
- **Remote play:** everyone on a Discord or Zoom call; the host shares the `/tv` tab. Remote phones need the game
  online (hosting comes later), or use test bots for now.
- **Solo testing:** on the TV screen press "Add test bot" until you have 6, then open `/play` in a few browser tabs.
- **Free and paid packs:** Mafia Classic and Corporate Hell are free; the other three are the paid expansion (`data/store.json`). On your own computer you are the admin and have everything. To see what a new player sees, press **Admin: full access** in the lobby to switch to the free player view; press it again to switch back. To try unlocking with a code: `CODE_SECRET=test npm run dev`, then in another Terminal `CODE_SECRET=test npm run codes`. Rules and launch settings: `design/store.md`.
- **Choosing roles for a playtest:** with the TV screen open, open `http://localhost:3000/admin` in the same browser (the playtest desk). Pick a role for any player or bot; everyone left on Random is dealt as usual. The TV shows a small "Playtest" mark while any role is fixed. Rules: `design/playtest-roles.md`.

## Playtest night

```bash
npm install
npm run party
```

`npm run party` is `npm run dev` that also keeps the Mac and its display awake.

- The first time, macOS asks whether to allow incoming connections for `node`: choose **Allow**, or phones cannot reach the game.
- Phones must be on the **same Wi-Fi as the Mac**, with a VPN off. A guest network that keeps devices apart will not work.
- Click once anywhere on the TV page before people join: browsers hold sound back until a click.
- A phone that sleeps or drops off Wi-Fi comes back by itself when it is woken. If a browser has forgotten its player, scanning the code again and typing **the same name** gives the seat (and the role) back.
- Late arrivals can scan the code at any time and are dealt into the next game.
- On the TV: **✕** on a lobby card removes a player, **Skip** moves a phase along, **End game** (press twice) goes back to the lobby. A reload or a closed tab picks the same room up again; `/tv?new` starts a fresh room.
- Fewer than six people? "Add test bot" fills the table.

What was tested before the first group playtest, and how: [production/qa/playtest-readiness-2026-12-12.md](production/qa/playtest-readiness-2026-12-12.md).

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Builds the browser code and starts the server on port 3000 |
| `npm run party` | Same, and keeps the Mac awake for a playtest night |
| `npm test` | Rules engine tests plus a full networked game |
| `npm run sim -- 3000` | Balance simulator: Spy win rate per player count (target 40 to 55%) |
| `npm run typecheck` | TypeScript check |
| `CODE_SECRET=... npm run codes -- --count 20` | Prints unlock codes for the paid expansion (`design/store.md`) |
| `npm run voice -- --pack <id>` | Re-records a pack's narrator lines (needs `ELEVENLABS_API_KEY`) |
| `npm run art -- --pack <id>` | Redraws a pack's missing art (needs `OPENAI_API_KEY`), then `python3 tools/optimize-art.py <id>` |
| `npm run music -- --pack <id>` | Generates a pack's missing music tracks (needs `ELEVENLABS_API_KEY`) |

## Layout

| Path | What |
| --- | --- |
| `src/engine/` | Rules engine. Owns all game truth. Pure, seeded, no networking. |
| `src/sim/` | Bot players and the balance simulator |
| `src/server/` | HTTP + WebSocket room server, phase timers |
| `src/client/` | TV and phone screens (vanilla TypeScript, bundled by esbuild) |
| `data/` | Presets and timers (`balance.json`). Tune the game here, not in code. |
| `data/packs/` | One folder per pack: roles, script, on-screen wording, art and music prompts |
| `public/packs/` | Each pack's finished art and audio |
| `tests/` | Engine and end-to-end tests |
