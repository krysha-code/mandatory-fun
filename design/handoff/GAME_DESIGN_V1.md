# Mandatory Fun: Corporate Hell
## Game Design Document — Version 1 (reconstructed product draft)

This is a faithful substantive reconstruction of the GDD previously created in the chat workspace, not a byte-for-byte export. The founder's explicit decisions in PROJECT_CONTEXT.md take precedence over proposed details. All balance, timings and commercial entitlements remain subject to testing or confirmation.

## 1. Executive summary
Mandatory Fun is an expandable social deduction party-game platform centered on laughter, betrayal, roleplaying and group chaos. A shared TV/host display guides the room while phones provide private roles, actions, votes and clues. Corporate Hell, the launch theme, takes place during an over-the-top luxury company conference resort retreat. Corporate Spies attempt to seize leadership from within; Employees must identify and eliminate them. Inspired by Mafia and Werewolf, reimagined as a TV-and-phone party comedy with genuine strategic depth. Players should laugh, accuse each other, naturally roleplay, and want another round.

## 2. Product vision
Pitch: A dark-comedy social deduction party game where employees at a luxury corporate retreat use their phones to investigate, sabotage, vote and betray each other while the TV runs the world's worst leadership offsite. Player promise: “That was hilarious, everyone got way too into it, and I need a rematch.”

Five pillars: (1) Social chaos first: real conversation, bluffing, accusation, defense and spontaneous performance. (2) Comedy through systems: corporate framing, absurd role interactions and anonymous survey jokes rather than only scripted punchlines. (3) Strategic betrayal: winning matters, deduction and deception pay off. (4) Frictionless party access: one host, no player downloads, room-code joining. (5) Expandable story platform: Corporate Hell is the first of many mechanically distinct worlds.

## 3. Audience and play environment
Friend groups, college students, streamers, casual game nights, Jackbox and social deduction fans. Adult dark humor, sharp and potentially explicit, playful rather than lazy. Ideally 8–12 people in a living room, dorm, house party or group hangout with a shared display and spoken discussion. Streamer support for remote groups later/where practical. Session target 20–30 minutes, chaotic but strategic.

## 4. Platform and access
Web first: browser creates and runs a room; phones join by code. Shared display may be a TV connected via HDMI or supported casting; explore separate display pairing and native TV receiver support. Steam host app later, eventual consoles and TV apps contingent on traction. Recommended host-pays/players-join-free model to avoid friction. One shared backend and content engine, not separate game systems per platform.

## 5. Visual direction
Selected art style: stylized cartoon / animated party game. Cartoonish but polished, cinematic but silly, dark but colorful, expressive and legible. Overfunded tech-company aesthetics, luxury resort, motivational signage, satirical meeting dashboard, exaggerated employees, neon office accents. Palette: charcoal, deep navy, glass blue, red, warning amber, green, presentation white, occasional magenta/cyan. Strong silhouettes and recognizable office stereotypes. Final brand logo not settled. Reference images in assets/selected_cartoon; historical neon/3D alternatives in assets/style_exploration. Prior mockups are concept art, not approved UI requirements.

## 6. Theme and narrative
Setting: luxury conference resort, expensive and overdesigned with team-building events, wellness center, open bar, suspicious executive wing, leadership presentations. No need to trap attendees physically. A normal retreat becomes a hostile takeover by hidden Corporate Spies. Employees seek to stop them. Actual fictional death depicted visually; narration uses corporate euphemisms: offboarded from the mortal plane, unexpected headcount reduction, removed from stakeholder ecosystem, promoted to non-corporeal advisory role. Tone: HR/compliance, finance, startup, consulting, office politics, fake leadership principles, Slack drama, layoffs, performance reviews, forced fun. Fake metrics (Trust Index, Morale KPI, Sabotage Risk, Engagement Score, Backstab Velocity, Leadership Stability) used sparingly.

## 7. Core game overview
8–12 players, 20–30 minutes, automated game engine/narrator. Employees (uninformed majority) win by eliminating all Corporate Spies; Spies (informed minority) win by taking control of ownership/leadership. Proposed mechanical takeover: parity or controlling voting power, to be formalized with neutrals. Optional wildcards mostly for higher counts with distinct objectives. No fixed round cap; play until a faction wins. Cycle: Night -> Morning Report -> Discussion -> Nomination -> Anonymous Vote -> Elimination -> victory check -> repeat. Engine may also check victory after night resolution. No human narrator role.

## 8. Game flow
### Lobby and introduction
Host creates room, chooses mode, roles, reveal setting, timers; auto-balance helps. TV shows code, roster, readiness and settings. Players select name, avatar and predefined humorous cosmetic persona. Secret roles are assigned independently. Animated opening introduces the premise and gives clear instructions; no separate beginner mode.

### Role assignment
Private mobile card shows role, faction, ability, win condition, flavor and instructions. Recommended house rule: do not openly claim exact role; hint, lie, imply or deflect. It is not hard-enforced. Add in-game role disclosure mechanisms instead. Public TV never reveals secret role information.

### Night
TV dark animated phase, timer, aggregate waiting status; private phone prompts. All living Spies coordinate through structured voting prompts, no freeform chat. They may select elimination or a worthwhile alternative such as frame, silence or sabotage. Other roles choose targets and act. Exact resolution and Spy ballot mechanics to be defined. Do not give away which player has an action through public status or phone vibration/sound.

### Morning report
TV reveals public outcome, animated elimination if relevant, recent events and role according to host setting (full or none). Survivors receive private clue/results where applicable. No death can be announced as a “retention win.” Example: PowerPoint Pete found beside Final_Final_v9_ACTUAL_FINAL.xlsx; “thank him for his service and circle back never.”

### Day discussion, nomination, voting
Players talk in person, verbally accuse and defend; no typed defense at launch. TV provides timer, roster, recent events, relevant public prompt and nominations. Phones nominate suspects. Exact nomination eligibility/count/tie policy unresolved. Anonymous votes, totals after voting; most votes wins elimination. Highest-vote tie randomly eliminates one tied player, maintaining pacing. No individual votes shown. Suggested line: “Your vote is anonymous, just like our employee engagement surveys. Which is to say: probably.” No live tally during secret ballot recommended to prevent strategic leakage (mockups are not binding).

### Elimination and endgame
Eliminated player enters Ghost Mode. Host decides full role reveal or no reveal. TV uses dramatic cartoon death and humorous corporate narration. Repeat until faction wins; endgame winning faction, all roles revealed, meaningful statistics, humorous awards, rematch. No fixed round limit. Exact neutral interaction and takeover timing unresolved.

## 9. Core rules
- Each player has one private role and faction; personas are cosmetic.
- House rule discourages explicit role claiming, not technologically enforced.
- Anonymous public voting; highest vote total determines elimination, random selection among tied highest totals.
- Host selects full role reveal or no reveal on elimination; endgame reveal all.
- Employees win by eliminating all Spies; Spy takeover when they control enough voting power, usually parity with Employees. Define exact formula/neutral cases before coding.
- Eliminated players cannot use living-player powers/votes or directly disclose identities; ghost actions bounded.
- No fixed round limit; fallback rules must prevent stuck phases and resolve nonresponses.

## 10. Role system — draft roster, 8–10 role types
Prioritize fun, easy-to-understand, recurring powers, useful social disruption. Some basic roles have no special power. Duplicate basic roles expected. Host role configuration and auto-balance needed.

| Role | Faction | Proposed ability | Sample flavor |
|---|---|---|---|
| Employee | Employees | None; discussion and vote | You came for networking, free drinks and a tote bag. Now save the company. |
| Corporate Spy | Spies | Coordinate team action via private voting prompts | You are not here for the retreat. You are here for the org chart. |
| Internal Auditor | Employees | Nightly investigate one player; suspicious/not suspicious result | Follow the paper trail, expense reports and smell of panic. |
| HR Business Partner | Employees | Nightly protect one player against elimination | You cannot stop violence, but you can schedule a meeting about it. |
| IT Admin | Employees | Nightly check whether a player used an ability | Password resets, suspicious logins, deleted messages. You see everything. |
| Compliance Officer | Employees | Put a player Under Review, blocking next ability | Nothing kills momentum like a compliance review. |
| Spin Doctor | Spies | Frame one player so investigations appear suspicious | You do not change the truth. You change the deck. |
| Blackmailer | Spies | Restrict target's next discussion (brief yes/no, buzzwords or limited speech) | Every conversation is better when one person is terrified. |
| Executive Assistant | Employees | Subtle private clue each morning | You know who cried near the espresso machine. |
| Consultant | TBD (Employees or Wildcard) | Random recurring bounded effect: clue, block, protect, frame, harmless waste | Nobody knows what you do, including you. |

Role specifics TBD: self-target, repeat targets, effect order, blocking team actions vs personal abilities, information precision, role cooldowns, Consultant win condition and disclosure, balancing Spy specials against team action. Public Audit, Forced Disclosure, Performance Review, Anonymous Survey Leak, Executive Override were considered as partial role-reveal mechanisms. No final role table by player count yet.

## 11. Spy team action system
Instead of private chat, structured team prompts let each Spy vote on one action and target. Potential team actions: Eliminate (direct), Frame (mislead investigations), Silence (temporary discussion limitation), Sabotage (temporary day/night rule complication). Non-kill actions must be genuinely worthwhile, affect coordination, protect Spies or shift votes. Avoid unlimited arbitrary effects. Example sabotage ideas: anonymous survey leak, shortened discussion due to calendar outage, trust exercise confrontation, compliance freeze, incomplete clue due to bad Wi-Fi, executive session with timed defenses. Exact frequency, cost, whether replaces or accompanies kill, counterplay, ties and action priority unresolved. Standard vs Chaos should differ in frequency/variance without losing strategic fairness.

## 12. Ghost Mode
Keep players entertained after elimination without empowering them to solve the game. Proposed actions: Watch; one prewritten cryptic whisper per game; harmless visual/audio haunt (projector glitch, poster change, lights flicker); predict winner for recap (fictional points, no money); afterlife survey. Example whispers: “Someone quiet is enjoying this,” “One accusation felt too convenient,” “A loud person may be wrong.” No named targets, role/faction/ability-result leaks, vote manipulation, or freeform messages. Avoid supplying secret information they could use to coordinate. Final limits and timing TBD.

## 13. Modes
Standard: default balanced setup and pacing, moderate events. Chaos: more random corporate interruptions and sabotage opportunities, still playable. Streamer: hide join code, moderated names/display, audience-friendly overlays, clip-friendly results and rematch; consider as a presentation toggle over Standard/Chaos rather than separate mechanical mode (not decided). No beginner/competitive mode. Good narrated tutorial instead.

## 14. TV experience
Shared stage, automatic narrator and meeting dashboard. Always show room code (except streamer hiding), current phase, timer, alive players, recent events, relevant nominations and instructions as appropriate. Fake charts and jokes should not obscure actual status. Major screens: lobby/setup, intro cinematic, role assignment waiting, night, morning report, discussion, nomination results, vote, elimination, public ghost transition, final recap, rematch. Animate intro/night/elimination/victory. Design large text for couch distance; avoid exposing “YOU” or faction colors before reveal. Display-only pairing is a product opportunity. See approved cartoon reference images, not literal UI specs.

## 15. Mobile experience
Simple, focused screens: room join; name/avatar/cosmetic persona; ready; private role; ability/target; Spy coordinated vote; nomination; anonymous ballot; private clue/results; optional bounded anonymous tips; ghost actions; endgame recap. Use visual alerts only, no vibration or sound cues that reveal roles. Keep defenses and accusations verbal. Each phone shows only authorized private information. No freeform Spy chat at launch. Host can manage settings without human narrator privileges.

## 16. Replayability and configuration
Random role assignment; varied host-selected role mixes with auto-balance; optional wildcards for larger groups; modes; random event library; multiple narration and elimination variants; preset personas; anonymous votes/ties; different reveal settings; ghost actions; awards; rematch. Auto-balance should recommend sensible presets and flag impossible/overpowered combinations (e.g. too much Spy disruption vs information). Need tested player-count presets and interaction matrix. Mechanically truthful clues come from game state; scripted comedy must not masquerade as evidence.

## 17. AI strategy
Phase 1: no runtime AI personalization. Prewrite variants of openings, role flavors, clues, elimination scenes, dashboard jokes, awards, ghost whispers and sabotage events. Use preset personas. Phase 2: AI comedic personalization of opening, elimination, clue wording, awards, role flavor and potentially character bios; no invented meaningful clues or balance changes, no manual host approval required. Rule engine authoritative; structured output and validation, separate public/private prompts, moderation and fallback scripts. Later potential voice, custom story variants and marketplace; not MVP.

## 18. Monetization
Founder wants host party pass + paid story packs, $14.99 target price. Host-pays/players-free recommendation. Previous assistant ideas: free demo, $4.99 24-hour pass, $14.99 permanent unlock, future paid packs. These are proposals only: term of founder's $14.99 pass and purchase entitlement remain open. Future expansions have new themes, factions, roles, events, animation, narration and awards, not merely cosmetic reskins. See project context for candidate worlds and go-to-market.

## 19. Year-one goal
20,000 copies sold; $299,800 theoretical gross at full $14.99 price before fees, refunds, taxes, discounts and expenses. Multi-platform launch and strong social marketing to gain traction. Side project with startup/acquisition ambition. No forecast or guaranteed outcome.

## 20. MVP scope
Web host/shared screen; phone room join; 8–12 players; one Corporate Hell theme; secret role assignment; night/day loop; basic Employee and Spy plus 6–8 special roles (total 8–10 types); anonymous nomination/voting design; random tie elimination; full/no reveal; basic sabotage events; Ghost Mode v1; automatic narration; endgame recap; cartoon style; Standard/Chaos/Streamer modes; host configuration and auto-balance. Prioritize working game over production-level art during internal prototype. Not in MVP: runtime AI, user story marketplace, private Spy chat, Steam/console launch, competitive mode, typed defenses, large role library, campaign progression. Exact commercial features and production animation scope to be planned.

## 21. Open design questions
1. Spy counts for each 8–12 player count, basic/special Employee ratio, wildcard threshold and objectives.
2. Does sabotage replace elimination or sometimes accompany it? How often? How to resolve team action vote and target vote?
3. Blackmailer limits, Compliance repeat targets, Consultant faction, role interaction ordering, clue strength.
4. Reveal setting balance, nomination eligibility, public/anonymous nomination totals, abstentions, timeout handling, win conditions with neutrals.
5. Ghost whisper selection, frequency and anti-leak safeguards.
6. Which animations matter first, narrated tutorial length, TV pairing UX, host surprise controls vs automatic engine.
7. Exact pricing pass duration, logo and name clearance, launch platform requirements.

## 22. Immediate next steps
Product: finalize launch roles, balance table 8–12, Spy action menu, event library, Ghost Mode, actual TV and phone screen flows. Creative: archetype roster, tone guide, narration variants, euphemisms, awards, cartoon style and animation guide. Technical: state machine, action resolver, role/room data model, host vs player projections, reconnect and testing plan, choose web stack and build prototype. Validate game with real groups before expanding features.

## Appendix A — narration samples
- Opening: “Welcome to the Blackridge Executive Leadership Retreat, where trust is mandatory, participation is tracked, and no one knows why the CFO brought night-vision goggles.”
- Night: “Night falls over the resort. Somewhere, a printer turns on by itself. That is never a good sign.”
- Vote: “Your votes are anonymous, just like our employee surveys. Please ignore the camera above the snack table.”
- Elimination: “Regina Budget has been offboarded from the mortal plane. Her badge still works, which feels like a compliance issue.”
- No elimination: “No one died tonight. HR is calling this a culture win.”
- Spy win: “The Corporate Spies have taken control. The company is under new management, and morale has been reclassified as optional.”
- Employee win: “The Employees have eliminated the Spies. Trust has been restored, pending legal review.”

## Appendix B — endgame awards
Biggest Liar; Most Suspicious Innocent; Workplace Menace; Quietest Threat; Worst Detective; Most Confidently Wrong; Best Fake Alibi; HR Nightmare; Meeting That Should Have Been an Email; Most Likely to Be Promoted After This; Most Betrayed; Sabotage MVP; Chaos Consultant; The Fall Guy; Least Valuable Player, Spiritually. Use recorded facts or peer voting rather than pretending to analyze unrecorded conversations.

## Appendix C — character archetypes
Calendar Tyrant; Reply-All Menace; Crypto Visionary; HR Empath; PowerPoint War Criminal; Budget Goblin; LinkedIn Thought Leader; Wellness Influencer; Spreadsheet Prophet; Intern Who Knows Too Much; Slack Lurker; Expense Report Criminal; Culture Champion; Consultant With No Deliverables; Founder's Favorite; Strategy Guy Who Says Nothing; Overpaid Whisperer; Lunch-and-Learn Survivor; Person Who Asks Questions at 4:59 PM; Manager of Vibes. Cosmetic, not hidden roles.
