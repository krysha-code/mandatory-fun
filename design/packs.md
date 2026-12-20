# Packs

Mandatory Fun is the game. A **pack** is the story it tells. The host picks the pack on the TV
lobby before a game; phones follow automatically. Decided Dec 11, 2026: the corporate theme was
too niche to lead with, so **Mafia Classic** is the flagship and default, and **Corporate Hell**
stays as the second pack, unchanged.

## What a pack changes, and what it never changes

A pack changes words, characters, art, narrator voice, music and colours. It never changes the
rules: the roles, night actions, voting, leaks and win conditions in `design/v2-rules.md` are the
same in every pack, so `data/balance.json` and the balance simulator apply to all of them. This is
deliberate. One tuned ruleset means a new pack is a writing and art job, not a rebalancing job.

| Rules concept (engine id) | Corporate Hell | Mafia Classic |
| --- | --- | --- |
| Town side (`employees`) | Employees | The Neighborhood |
| Hidden side (`spies`) | Corporate Spies | The Family |
| Plain townsperson (`employee`) | Employee | Paesano |
| Investigator (`auditor`) | Internal Auditor | Detective |
| Protector (`hr`) | HR Business Partner | Doc |
| Tracker (`it`) | IT Admin | Nonna (watches from her window) |
| Hidden-side member (`spy`) | Corporate Spy | Mafioso |
| Silencer (`blackmailer`) | Blackmailer (NDA: buzzwords only) | Consigliere (Omertà: Italian food words only) |
| Wants to be voted out (`seeker`) | Severance Seeker | Snitch (witness protection) |
| Night kill (`offboard`) | Offboard | Whack |
| Frame (`frame`) | Frame | Frame |
| Short discussion (`outage`) | Calendar Outage | Call in a Raid |
| Public role claim | Sworn Statement / Perjury | Swear on Your Mother / Liar |
| Leaked ballot | Survey Leak | A little bird sang |
| Ghost's one vote | Severance Vote | Vote from the Grave |
| Decoy night task | Mandatory survey | Nonna has a question |

## Mafia Classic direction

- **Premise:** a 1940s New York Little Italy neighborhood. The Family is taking it over one
  night at a time; the neighbors hold a sit-down every day to run somebody out of town.
- **Tone:** an old storyteller who treats everything as grand opera. The joke is the gap between
  the gravity of the delivery and the smallness of the subject (cannoli, bingo night, a tab at Sal's).
- **Originality rule:** the tone borrows from mob-movie melodrama; nothing else does. No film
  characters, quotes, likenesses or musical themes. Every character, line and track is original.
- **Cast (portraits and test-bot names):** Big Sal, Nonna Lucia, Vinnie Watches, Donna Bianca,
  Father Fettuccine, Gina Pistachio, Frankie the Fish, Rosa the Florist, Accordion Aldo,
  Officer O'Malley, Tiny Tino, Don Cannoli, and four added Dec 20, 2026 for tables of 13 to 16:
  Carmela Curlers (the hairdresser who knows everything), Lucky Luigi (the unluckiest gambler alive),
  Diva Ottavia (the opera singer) and Pigeon Pasquale (the rooftop pigeon keeper).
- **Art:** same thick-outline cel-shaded cartoon style as Corporate Hell so the two packs read as
  one game, with a burgundy, espresso and gold palette and noir lighting. Deaths are funny, never gory.
- **Narrator:** ElevenLabs library voice "Jerry B. - New York Italian Mobster"
  (`QzTKubutNn9TjrB7Xb2Q`), model `eleven_v4`. Spoken lines never contain player names.
- **Music:** five original instrumentals from ElevenLabs Music: lobby waltz, night suspense,
  sit-down tango (these three loop and duck under the narrator), and two short win themes.
- **Look:** serif type (Didot / Bodoni headings on a Mac), gold on dark brown, italic titles.

## Yakuza: Neon Oath direction

Requested by Kris, Dec 15, 2026, as "Japanese Mafia / Yakuza", with the tone set the same day: this
is the **super serious and dramatic** pack (Wizard World is the funny one).

- **Premise:** Nekomachi, an imaginary rain-soaked 1980s neon entertainment district. The Black Moon
  Clan is taking it over one night at a time; the District holds a council every day to exile someone.
- **Tone:** a tragic crime epic played completely straight. The narrator never jokes; the drama is
  honor, debt, loyalty and rain. Eliminations are dignified and bloodless.
- **Originality rule:** nothing from existing films or games: no characters, quotes, likenesses or
  musical themes. The district, the clan and every character are invented.
- **Roles:** Shopkeeper (`employee`), Inspector (`auditor`), Bodyguard (`hr`), Night Driver (`it`),
  Clan Soldier (`spy`), Underboss (`blackmailer`; the Vow: haiku only), Drifter (`seeker`).
  Night kill = Strike, Frame = Plant Evidence, short discussion = Blackout, public claim = Swear an
  Oath / Oathbreaker, leaked ballot = The Rain Whispers, ghost's vote = Last Vote.
- **Cast:** Boss Kurogane, Madame Shizuka, Silent Jiro, Inspector Hayashi, Old Man Genzo,
  Yuki Silverhand, Fujio the Mountain, Kenji the Stray, Aiko the Ledger, Tetsu the Driver,
  Ren the Needle, Mama Reiko. `spokenNames` spells the harder names for the narrator.
- **Art:** the same thick-outline cel-shaded technique as the other packs, drawn as a grave graphic
  novel: indigo night, hot pink and cyan neon, red lanterns, woodblock-print clouds and moon.
- **Narrator:** ElevenLabs library voice "Odom - Deep, Powerful, Dramatic" (`5vsgZsi667xMyGinrNIM`),
  model `eleven_v4`: a deep film-trailer voice with no put-on accent.
- **Music:** five original instrumentals: shakuhachi, koto, shamisen and taiko with dark strings and a
  restrained 1980s synth (main theme, night dread, council ostinato, two finales).
- **Look:** condensed capitals with a neon glow that flickers, red seal stamps, rain over every cinematic.
- **Intro stories:** The Empty Seat; The Black Ledger.

### Its two abilities (pack rules)

| Switch in `rules` | Ability | What it does |
| --- | --- | --- |
| `saveRevealsProtector` | Debt of Honor | When the Bodyguard saves someone from the Strike, the saved player gets a private note naming the Bodyguard (not when the Bodyguard guarded themselves). One trusted bond for the District; it also tells a Clan member who was "saved" who the Bodyguard is, which cannot happen because the Clan never strikes its own. |
| `outageHidesLeak` | Blackout | On a day the Clan cut short with a Blackout, no ballot can leak. The Clan can vote freely that day, at the price of not striking the night before. A hidden vote counts as a quiet vote for the leak chance, so the next vote is more likely to leak. |

Bot simulator with the fixed bots and retuned presets (PR 14), 5,000 games per player count, Dec 15,
2026: the two switches move the Clan's win rate by one point or less at every player count (6 to 12
players: 40.8, 47.0, 45.7, 45.5, 54.1, 51.1, 42.1 percent against a base of 40.9, 46.2, 46.0, 45.7,
54.5, 51.7, 41.1). The bots do not act on the private bond, so its real worth to the District needs people.
## Deep Space direction

Requested by Kris, Dec 15, 2026: an Aliens / Space pack with full art, narration and music, its own
abilities where they fit, and a **serious** tone (Wizards funny, Aliens serious, Yakuza the most dramatic).

- **Premise:** the survey vessel Perihelion answered a signal at the edge of the charts and brought
  one sealed cylinder aboard. The **Echoes** copy a person perfectly, memories included. The crew holds
  a muster every day to confine one of their own to cryo.
- **Tone:** a tense thriller played straight. No jokes; the dread comes from understatement. The
  narrator is **Vesper**, the ship's computer, who cares for the crew and cannot tell them from the copies.
- **Originality rule:** hidden aliens among a crew is a genre idea, and that is all this pack takes.
  The ship, crew, Vesper, the Echoes, every line and every track are original. No look, name, level,
  phrase or music from any existing game, film or show, and none of another space deduction game's
  devices (no tasks, vents, emergency meetings or airlock ejections).
- **The Echoes are never drawn as creatures:** only as a double, a reflection that does not match,
  a silhouette, or a pale violet light. Violet is used for nothing else.
- **Cast:** Captain Okoro, Pilot Reyes, Engineer Volkov, Navigator Tanaka, Botanist Hale, Chaplain
  Moreau, Quartermaster Dunn, Geologist Singh, Cadet Finch, Surveyor Abara, Archivist Soto, Unit K-7
  (a maintenance android; spoken as "Unit Kay Seven").
- **Art:** the game's thick-outline cel-shaded style with realistic proportions and no caricature;
  near-black blue, steel teal, small amber lights. A character's own "taken" scene shows the moment
  they see a reflection that is not copying them. Nothing gory, no bodies, no weapons.
- **Narrator:** ElevenLabs library voice "Lauren - Immersive, Gripping Narrator"
  (`wcxHjmDxxWpJJnP7rNHh`), model `eleven_v4`, chosen by Kris from two auditions.
- **Music:** five original instrumentals from ElevenLabs Music: a piano and cello departure theme,
  a near-silent night drone, a ticking muster loop, and two endings.
- **Look:** condensed sans headings in capitals, monospace kickers and timers, teal on near-black.

| Rules concept (engine id) | Deep Space |
| --- | --- |
| Town side (`employees`) | The Crew |
| Hidden side (`spies`) | The Echoes |
| Plain townsperson (`employee`) | Technician |
| Investigator (`auditor`) | Xenobiologist (bioscan: Echo, Human or False Entry) |
| Protector (`hr`) | Medic (quarantine) |
| Tracker (`it`) | Watch Officer (corridor sensors) |
| Hidden-side member (`spy`) | Echo |
| Silencer (`blackmailer`) | Prime Echo (jams comms: ten words only) |
| Wants to be voted out (`seeker`) | Deserter (the cryo pod is rigged to launch for home) |
| Night kill (`offboard`) | Take |
| Frame (`frame`) | Mark (leaves an Echo trace) |
| Short discussion (`outage`) | Blackout |
| Voted out | Confined to cryo |
| Public role claim | Log Entry / False Entry |
| Leaked ballot | Open channel |
| Ghost's one vote | Last Transmission |
| Decoy night task | Routine crew evaluation |

### Deep Space abilities

Two switches in the pack's `rules` (see "Pack rules"). Both are off in every other pack.

- **Decontamination** (`protectClearsFrame`): a player the Medic has in quarantine cannot be Marked that
  night. The trace is removed, so it neither fools the Xenobiologist nor adds a hidden vote, and the Medic
  gets a private note that someone Marked that player, which clears them. A reward for a good
  protection even on a night with no Take.
- **Perfect Copy** (`silencerFirstAuditClear`): the first bioscan of the Prime Echo in a game reads Human.
  The Prime Echo gets a private note that the copy held and will not hold again. The role card of the
  Xenobiologist says so, so a single Human reading is strong evidence, not proof.

Why these two: they pull in opposite directions and both create things to argue about (a Medic vouching
for someone, a Xenobiologist who cannot fully trust one clear reading). Perfect Copy only exists in games
that deal a Prime Echo and at least one other Echo (8, 9, 11 and 12 players with the Dec 15 presets). A
Prime Echo dealt alone (6 players) has no disguise: sims put a lone disguised Prime Echo 14 points up.

Balance, `npm run sim -- 5000 faction --pack deep-space` against the base game, Echo win rate, with the
fixed bots and retuned presets of Dec 15, 2026 (noise about 1.5 points):

| Players | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Base rules | 40.9% | 46.2% | 46.0% | 45.7% | 54.5% | 51.7% | 41.1% |
| Decontamination only | 40.9% | 44.1% | 44.1% | 44.1% | 52.7% | 50.3% | 39.6% |
| Perfect Copy only | 40.9% | 46.2% | 54.3% | 53.0% | 54.5% | 57.1% | 46.1% |
| Deep Space (both) | 40.9% | 44.1% | 52.5% | 51.3% | 52.7% | 55.8% | 44.5% |

Decontamination costs the Echoes about 2 points wherever there is a Medic. Perfect Copy gives them 5 to 8
where it applies. Together every count stays inside the 40 to 55% gate except 11 players, which sits on
its upper edge. If playtests find the Echoes too strong at 8, 9 or 11, switch Perfect Copy off in
`data/packs/deep-space/pack.json` `rules`.

## Corporate Hell music

Five original instrumentals from ElevenLabs Music (prompts in `data/packs/corporate-hell/music-prompts.json`):
a too-cheerful bossa nova "hold music" lobby, quiet after-hours office suspense for the night, a
passive-aggressive pizzicato and marimba boardroom loop for the day, a cold hostile-takeover finale
when the Spies win and a cheesy motivational anthem when the Employees win. The three loops were
turned down after generating so their loudness matches the Mafia Classic loops, which keeps the
shared volume and narrator-ducking levels in `src/client/fx.ts` right for both packs.
`node tools/uat.mjs --pack corporate-hell` now watches the TV's audio and fails the run if two
tracks are heard at once or the music is above 0.05 while the narrator talks.

## Wizard World direction

Added Dec 15, 2026 (Kris asked for a wizard pack; tone: the funny one).

- **Premise:** Grumblewick, a soggy mountain village where everybody is a wizard and almost nobody is a
  good one. A secret Coven meets in a damp cellar and turns one villager into a toad each night; by day the
  village holds a Moot and banishes somebody through the Door to Somewhere Else.
- **Tone:** the village chronicler, a pompous and weary old wizard who treats every small disaster as legend.
  Nobody dies: they are toads, and the toads are cross about it.
- **Originality rule:** the whole world is invented for this game. No names, characters, places, houses,
  spells, creatures, looks or musical themes from any existing wizard story.
- **Cast:** Mage Bumblewort, Granny Hexbottom, Singed Fizzwick, Madame Zolga, Friar Fumble,
  Pippa Puddlejump, Sir Clanksalot, Dame Thistle, Twang the Bard, Constable Crumb, Moss the Troll,
  Baron von Gloom. Each character's "death" picture is that character as a toad.
- **Art:** the same thick-outline cel-shaded cartoon style, in indigo, violet, candle gold and potion green.
- **Narrator:** ElevenLabs library voice "Gerald - Exciting Older Character" (`fGIZlgPQ75MMlvQ6WxgY`), chosen by Kris on Dec 16, 2026 from eight auditions (the first narrator, "Daniel", was replaced),
  model `eleven_v4`.
- **Music:** five original instrumentals from ElevenLabs Music, played as a medieval village band that
  believes it is a symphony orchestra: lobby march, night suspense, the Moot jig, two short win themes.
- **Stories:** The Night the Moon Went Missing; The Great Stew-Off.

| Rules concept (engine id) | Wizard World |
| --- | --- |
| Town side (`employees`) / hidden side (`spies`) | The Village / The Coven |
| `employee`, `auditor`, `hr`, `it` | Hedge Wizard, Seer (crystal ball), Potioneer (antidote), Cat Keeper (the cat follows someone) |
| `spy`, `blackmailer`, `seeker` | Hexer, Spellbinder (Babble Hex: magic words only), Imp (the Door leads home) |
| `offboard`, `frame`, `outage` | Toad, Jinx, Crack the Hourglass |
| Role claim, leaked ballot, ghost vote, decoy task | Wizard's Oath / Oathbreaker, the gargoyle blabbed, Last Word, the cauldron has a question |

### Wizard World's own rules

Set in the pack's `rules` (see "Pack rules"); every other pack plays without them.

- **The Un-toading Tonic** (`protectorRevive`). Once per game the Potioneer may spend the night turning a
  toad (a player removed at night, never a banished one) back into a wizard instead of leaving an antidote.
  The returned player is a living wizard again in every way. It is the last potion the Potioneer brews:
  afterwards there are no more antidotes and their phone gets the cauldron's question like any Hedge
  Wizard's. A Potioneer who is toaded the same night never finishes the tonic. The Cat Keeper sees the visit.
  The morning announces it (`revived` in `narration.json`, `revivedNote` / `reviveTitle` / `reviveHelp`
  in `ui`; these four keys are optional and only this pack has them).
- **A nastier Jinx** (`frameExtraVotes: 2`). The tonic helps the village, so the Coven's Jinx carries two
  hidden votes here instead of one.
- **Why both:** judged by how far the pack moves win rates from the base game, in bot sims of 3,000 games
  per table size (Dec 15, 2026). The tonic alone moved every table 1 to 5 points toward the village.
  Making it the last potion and doubling the Jinx brings every table back to within about 2.5 points of the
  base game. With the presets retuned in PR 14, Coven wins for 6 to 12 players are 44, 48, 47, 46, 53, 51,
  43 against a base of 41, 47, 47, 45, 53, 52, 42: every table size is inside the 40 to 55 target. Bots use
  the tonic at the first chance, which real players may not. Re-check with
  `npm run sim -- 3000 faction --pack wizard-world`.

## Table sizes

The game seats 6 to 12 (`data/balance.json`). A pack may seat more by bringing a bigger cast and its
own role deals for the extra sizes, in `players` in its pack.json. This does not change a rule: it
is the same seven roles dealt in different numbers, and sizes 6 to 12 are untouched.

**Mafia Classic seats up to 16** (asked for by Kris, Dec 19, 2026, for a playtest group of 16). The
other four packs stay at 12.

| Players | Mafioso | Consigliere | Detective | Doc | Nonna | Snitch | Paesano | Family wins (bots) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 13 | 3 | 1 | 2 | 1 | 1 | 0 | 5 | 51% |
| 14 | 3 | 1 | 2 | 1 | 1 | 0 | 6 | 44% |
| 15 | 3 | 1 | 2 | 1 | 1 | 1 | 6 | 41% |
| 16 | 4 | 1 | 2 | 2 | 1 | 0 | 6 | 50% |

Why these: with one Detective the Family of four wins 60% or more at 13 and 14, and a Family of three
wins under 40% from 13 up. A second Detective holds a Family of four inside the 40 to 55% target and
gives one more player a night job, which matters more as the table grows. At 15 the Snitch soaks up
votes to lift the Family back into range; at 16 the Family grows to five and a second Doc answers it.
There is never a second Consigliere: only one player can be under Omertà in a day.
Numbers are from `npm run sim -- 5000 --pack mafia-classic` (Dec 20, 2026), about 1.5 points of noise;
the bots are crude, so real playtests decide. A 16-player bot game lasts about 8 days, so expect
40 minutes or more.

- A room on another pack is full at 12. A table of 13 or more cannot switch to a 12-seat pack until
  enough people are removed; the TV says so.
- The TV lobby and roster use four columns up to 16; the intro's cast shot uses two rows of eight.

## Choosing a character

Every player plays one of the pack's characters (12, or 16 in Mafia Classic). The character is the "avatar": it carries the
portrait, the character's own death scene and the name the narrator says out loud.

- On joining, a phone is dealt a free character straight away (from the end of the cast, so people
  and test bots start at opposite ends). Nobody has to choose for the game to start.
- In the lobby the phone shows the whole cast. Tap a face to play as that character.
- A character another person holds is taken and cannot be tapped. A character a test bot holds can be
  claimed: the bot moves to the character the player just left and is renamed after it.
- Characters lock when the game starts and stay through "Play again". Back in the lobby they can be
  changed again.
- If the host switches packs, everyone keeps their place in the cast and becomes the new pack's
  character in that place (Big Sal becomes PowerPoint Pete).
- The server owns the choice (`Seat.face` in `src/server/rooms.ts`, sent as `lobby[].face`); the
  phone sends `{ t: 'character', face }`. Wording: `pickTitle`, `pickHelp`, `pickYou` in `ui`.

## Files

```
data/packs/index.json                 which packs exist, picker order, and the default
data/packs/<id>/pack.json             name, tagline, colours, cast, art slots, voice, music, all on-screen wording
data/packs/<id>/roles.json            the 7 role cards (name, faction, ability, goal, flavor)
data/packs/<id>/narration.json        narrator lines per story beat, decoy questions, silenced-player word list
data/packs/<id>/art-prompts.json      prompts for tools/gen-art.ts
data/packs/<id>/music-prompts.json    prompts for tools/gen-music.ts (only if the pack has music)
public/packs/<id>/art/*.webp          finished art
public/packs/<id>/audio/*.mp3         narrator clips (+ manifest.json) and music
```

### pack.json fields

| Field | Meaning |
| --- | --- |
| `id`, `name`, `tagline`, `loading` | Identity and picker text. `id` is the folder name. |
| `voice` | ElevenLabs `voiceId`, `model`, `stability` (0 to 1, lower is more expressive), `similarity` (0 to 1). |
| `music` | Track file names for `lobby`, `night`, `day`, `spiesWin`, `employeesWin`, and optionally `intro` (else the lobby theme plays under the intro). `{}` means no soundtrack. |
| `theme` | CSS colour variables to override (see `:root` in `public/style.css`). `{}` keeps the defaults. Fonts and other pack styling live in `style.css` under `body[data-pack="<id>"]`. |
| `factions` | Display names for `employees`, `spies`, `neutral`. |
| `portraits`, `botNames` | One per seat (12, or the pack's own `players.maxPlayers`), same order. Portrait files are `portrait-<name>.webp`. Bot names are at most 18 characters. |
| `art` | Which file fills each slot: `title`, `lobby`, `night`, `morning`, `day`, `votedOut`, `deaths` (list), `spiesWin`, `employeesWin`. `characterDeaths` lists the portraits that have their own `death-<portrait>.webp` scene; the TV shows the victim's own scene and falls back to `deaths` for anyone not listed. `titleFocus` (optional, `"50% 14%"`) aims the wide TV lobby banner, which shows only a strip about two fifths of the title art's height: the second number moves the strip from the top (0%) to the bottom (100%) of the picture, so set it to where the faces are. Left out, the banner shows the middle (`50% 52%`). |
| | `night`, `morning`, `day` and `votedOut` may each be a list of versions; the game rotates them (see `design/replay.md`). |
| `players` | Optional. `maxPlayers` above the shared 12 and `presets` for each extra size (see "Table sizes"). Only Mafia Classic has it. |
| `rules` | Optional rule switches for this pack only (see "Pack rules"). Deep Space and Yakuza: Neon Oath each use it for two abilities. |
| `intro` | The animated story intro's establishing `shots`: each has `art` (a file name), `fx` (`rain`, `dust`, `fog` or `scan`) and `move` (`push` or `pan`). The stories told over it are `stories` in `narration.json`. See `design/intro.md`. |
| `credits` | Optional. The pack's words and art for the end-of-game credits: `art`, `kicker`, `title`, `sub`, `asked`, `castTitle`, `fine` (list), `end`, `skip`, `again`. Left out, the credits use plain defaults. See `design/credits.md`. |
| `ui` | Every themed word on the TV and phones. Both packs must have exactly the same keys. `{placeholders}` are filled in by the screens. |
| `engineText` | Optional. Re-words the private notes, end-of-game log and awards the rules engine writes. Keys and defaults: `src/engine/text.ts`. |

### Narrator lines and replay

Each story beat in `narration.json` has several lines. The screens shuffle every list once per game
(`variant()` in `src/client/common.ts`, seeded by room code and game number), so no line repeats inside
a game until its list is used up and the order changes from one game to the next. To add variety, add
lines to the list and run `npm run voice -- --pack <id>`; only new or changed lines are recorded.
`firstMorning` is the opener for the first morning. `survey` / `surveyAnswers` are the decoy questions.

An item in `art-prompts.json` may carry `refs`: extra reference images (for example a portrait) so a
scene shows the same character. `npm run art -- --pack <id>` with no ids only draws art that is not
already in `public/packs/<id>/art/`; name ids to redraw something on purpose.

`tests/packs.test.ts` fails if a pack is missing a string, a role, a narration key, a piece of
art, a narrator clip (or has one recorded from an older line), or a music track.

## Pack rules

A pack may switch on rules of its own (added Dec 15, 2026, when Kris invited pack-specific abilities).
`pack.json` may carry a `rules` object; when a room deals a game it is laid over `rules` in
`data/balance.json` for that game only (`NewGameOptions.rules` in `src/engine/game.ts`, passed by `deal` in
`src/server/rooms.ts`). Keys the pack does not name keep the shared value, so a pack with no `rules` plays
the base game exactly. Every switch is an optional key of `RulesConfig` in `src/engine/types.ts`, off by
default. Check a pack's balance with `npm run sim -- 3000 faction --pack <id>`.

## Adding a pack

1. Copy `data/packs/mafia-classic/` to `data/packs/<new-id>/` and rewrite every file.
2. Add the id to `data/packs/index.json`.
3. `npm run art -- --pack <new-id>` then `python3 tools/optimize-art.py <new-id>`;
   `npm run voice -- --pack <new-id>`; `npm run music -- --pack <new-id>`.
4. Add a `body[data-pack="<new-id>"]` block to `public/style.css` if it needs its own fonts.
5. `npm test`, then play a game in each pack.

## Spoken guidance and character names

Each pack also carries how-to-play lines, per-character name clips (`cast`), role reveal lines (`reveal`) and optional `spokenNames`. See `design/narration.md`.
