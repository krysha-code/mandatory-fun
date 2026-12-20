# Mandatory Fun v2 rules (approved Dec 10, 2026)

Source of truth for the first playable build. Where this differs from `handoff/GAME_DESIGN_V1.md`,
this wins. Full reasoning: https://claude.ai/artifact/Tf29Kyp1YQbh7Mw8mB2R8D

## Players and roles
6 to 12 players (Mafia Classic seats up to 16 with its own deals for 13 to 16, see `design/packs.md` "Table sizes"). Presets live in `data/balance.json`; roles and wording in each pack's `data/packs/<pack>/roles.json` (see `design/packs.md`; role names below are the Corporate Hell names).

| Role | Side | Night ability |
| --- | --- | --- |
| Employee | Employees | None (answers a joke survey so every phone looks busy) |
| Internal Auditor | Employees | Audit one player: Spy / Not a Spy / Perjury. Framed players read Spy. |
| HR Business Partner | Employees | Protect one player from Offboarding. Not the same player twice in a row; self once. |
| IT Admin | Employees | Pull logs: who a player targeted tonight |
| Corporate Spy | Spies | Vote on the team action: Offboard, Frame or Calendar Outage |
| Blackmailer | Spies | Votes on the team action; also puts one player under NDA (buzzwords only) |
| Severance Seeker | Neutral | Wins alone if voted out by day; game continues |

## Round
1. **Night.** Everyone taps their phone. Night 1 is Orientation: no Offboarding. The Spies get one team action a
   night, not one each. Each Spy taps a pick; it shows on every teammate's phone at once ("not locked")
   and can be changed freely. A Spy then locks in. A locked pick can still be changed (which unlocks it)
   until every living Spy has locked in; from then the action is fixed and each Spy's phone shows it.
   The action is a plurality vote; ties go to the rotating Spy Lead, and the phones show what happens
   "as it stands" while picks differ. If the clock runs out, open picks stand and a Spy with no pick goes
   along with a teammate. Next morning every living Spy gets a private note of what the team did. No Spy
   chat: the picks are the only channel. The Blackmailer's NDA is a separate, extra pick. Offboarding resolves first:
   the victim's own action fails that night.
2. **Morning.** Death (with euphemism), save, outage and NDA announced. Private results go to phones.
   The first morning has its own opener (`firstMorning` lines): nobody can be gone yet, so the narrator
   sets up the story instead of reporting a quiet night. A death shows the victim's own character scene.
3. **Discussion.** 180 s minus 15 s per player gone (min 90 s); 60 s after a Calendar Outage.
   Sworn Statements: once per game, any time by day, shown on the TV.
4. **Vote.** One step. Tap a player or Abstain. Plurality with at least 2 votes eliminates.
   Framed players carry 1 hidden extra vote if anyone voted for them.
5. **Tiebreak.** Tied players get 20 s each, then a revote among them. A second tie: no elimination.
   The TV names the tied player who has the floor, runs their own 20 s clock, shows who is next, then
   tells everyone to vote again. Speaking order is the order of the tied names.
   Awards and vote counts use the first vote of the turn (everyone voted freely); the revote only
   decides who leaves. At most one ballot is leaked per voting turn, from the revote when there is one.
6. **Results.** Totals, the eliminated player's side (host can choose full role or nothing), then
   sometimes one random leaked ballot (Survey Leak). A vote does not leak every time: the chance is
   30% right after a leak, 60% after one vote with no leak (and for the first vote of a game), and
   certain after two quiet votes in a row (`rules.surveyLeakChance`, `surveyLeakFirstChance` in
   `data/balance.json`). About half of all votes leak. Random on purpose, not every other round:
   if players could tell a vote was safe, the hidden side would vote freely on it and the threat
   would be gone. A vote with no leak says and shows nothing about it; the results just end sooner.

## Ghosts
Eliminated players may keep talking, still win or lose with their side, and get one Severance Vote
to spend in any later vote.

## Winning
Employees: every Spy is out. Spies: living Spies are at least as many as everyone else alive.
Checked after each night and each vote.

## Balance status
Bot simulator results (crude bots, Dec 15, 2026, 5,000 games per player count): Spies win about
41% at 6 players, 46% at 7, 8 and 9, 55% at 10, 52% at 11 and 41% at 12, all inside the 40 to 55% range.
The Dec 10 presets were tuned on bots whose Auditor accused everyone it audited; with that fixed they
gave Spies only 23 to 40%, so the presets were retuned. Retune again with real playtests.
