# Mandatory Fun: Corporate Hell

A phone-and-TV social deduction party game for 6 to 12 players. One screen runs the
retreat; everyone plays on their own phone in the browser. Corporate Spies try to take
over the company; Employees try to find them first.

Built on the [Claude Code Game Studios](docs/STUDIO-TEMPLATE-README.md) template.
Rules: [design/v2-rules.md](design/v2-rules.md). Original concept: [design/handoff/](design/handoff/).

## Run it on your Mac

```bash
npm install
npm run dev
```

Then:

- **TV / host screen:** open `http://localhost:3000/tv` in Chrome (full screen it, or AirPlay/HDMI to the TV).
- **Phones:** on the same Wi-Fi, open the "Phones join at" address the terminal prints, and enter the room code.
- **Remote play:** everyone on a Discord or Zoom call; the host shares the `/tv` tab. Remote phones need the game
  online (hosting comes later), or use test bots for now.
- **Solo testing:** on the TV screen press "Add test bot" until you have 6, then open `/play` in a few browser tabs.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Builds the browser code and starts the server on port 3000 |
| `npm test` | Rules engine tests plus a full networked game |
| `npm run sim -- 3000` | Balance simulator: Spy win rate per player count (target 40 to 55%) |
| `npm run typecheck` | TypeScript check |

## Layout

| Path | What |
| --- | --- |
| `src/engine/` | Rules engine. Owns all game truth. Pure, seeded, no networking. |
| `src/sim/` | Bot players and the balance simulator |
| `src/server/` | HTTP + WebSocket room server, phase timers |
| `src/client/` | TV and phone screens (vanilla TypeScript, bundled by esbuild) |
| `data/` | Presets, timers, roles and narration. Tune the game here, not in code. |
| `tests/` | Engine and end-to-end tests |
