# Art, animation and voice direction

Goal: the room should laugh at the TV before anyone reads the rules. Every big moment (night falls,
a body is found, the vote leaks, the company falls) is a short staged "cinematic" with a voice line,
and then gets out of the way so people can talk.

## Visual identity
- **Style:** the approved cartoon direction (`handoff/selected_cartoon/`). Thick outlines, exaggerated
  office archetypes, dark luxury-resort night, neon corporate accents.
- **Palette:** charcoal `#0f1424`, navy `#182038`, presentation white `#f5f3ee`, Spy red `#e8453c`,
  warning amber `#f4b23e`, Employee blue `#4aa3ff`, magenta for NDA `#d65ce6`, green for "good news".
- **The TV is a hostile corporate dashboard.** Keynote slides, KPI tiles, stamps, memos. Fake metrics
  are cosmetic and never carry secret information (they only use public facts like headcount).
- **Phones stay plain.** Big buttons, no animation that could tip off a neighbor, no sound, no vibration.

## Cinematics (TV only, 3 to 8 seconds each, skippable by the next phase)
| Moment | Staging | Voice |
| --- | --- | --- |
| Night falls | Keynote slide "NIGHT n" wipes in; lights dim; a printer light blinks; spotlight sweeps | Night line |
| Morning, death | Sunrise gradient; "INCIDENT REPORT" header; victim card drops in; red OFFBOARDED stamp slams; chalk outline | Offboarded line with the name |
| Morning, save | Same open, green "CULTURE WIN" stamp | Saved line |
| Vote closes | Ballot box shakes; bars grow like a quarterly chart | Vote line |
| Survey Leak | Envelope tears open; ballot slides out; amber LEAKED stamp | Leak line |
| Fired | Name card slides off to a "Clear your desk" box | Result line |
| Spies win | Screen glitches red; "UNDER NEW MANAGEMENT" banner | Spy win line |
| Employees win | Confetti in company colors; "TRUST RESTORED (PENDING LEGAL REVIEW)" | Employee win line |

## Narrator
- **Persona:** the retreat's events host. A warm, over-polished keynote MC who reads death notices
  with the cheer of a benefits webinar. Never winks at the joke; the deadpan is the joke.
- **Delivery:** mid-pace, crisp consonants, small pause before the punchline. Names spoken clearly.
- **Production:** one ElevenLabs voice, every line generated ahead of time into `public/packs/corporate-hell/audio/`.
  Lines with a player name are split: the fixed part is pre-recorded and the name is read by the
  browser voice, or we use name-free variants ("our colleague") until runtime TTS is worth paying for.
- **Stand-in:** until the files exist, the TV reads lines with the browser's built-in speech voice.

## Sound
- Ambient bed per phase (night hum, morning birds over HVAC, lobby jazz), stingers for stamps and
  reveals. Generated with ElevenLabs sound effects and music; placeholder synth stingers until then.

## Art to generate (OpenAI image API, approved mockups as references)
1. 12 cosmetic archetype portraits (PowerPoint Pete, Regina Budget, ...), same framing, transparent background.
2. 4 backgrounds: resort lobby, night corridor, morning terrace, boardroom.
3. Death vignettes: 6 comedic "found beside the ..." scenes without gore, reused at random.
4. Logo lockup and a Spy-win and Employee-win splash.

## What shipped (Dec 10, 2026)
- **Voice:** ElevenLabs "Brian" on the `eleven_v4` model, picked from a four-voice audition. Every spoken
  line lives in `data/packs/corporate-hell/narration.json` with `[bracketed]` delivery tags (hidden on screen). Spoken lines
  never contain a player's name: the TV shows the name, the voice says "a colleague". That keeps every
  moment in the real voice with no robot fallback. Clips are in `public/packs/corporate-hell/audio/`; `manifest.json` there
  records which text each clip was made from, so `npm run voice` re-records only lines that changed.
- **Art:** OpenAI `gpt-image-2.6-sunburst`, high quality, mockups as style references. 12 portraits
  (handed out in lobby order, cosmetic only), 4 phase backdrops, 4 offboarding scenes, a "fired" scene,
  two win splashes and title key art. Prompts are in `data/packs/corporate-hell/art-prompts.json`. `npm run art` regenerates
  missing pieces into `art-src/` (not committed) and shrinks them into `public/packs/corporate-hell/art/`.
- **Not done yet:** ambient beds and real stinger sound effects (still the synth placeholders).


> This document covers the **Corporate Hell** pack. Mafia Classic's direction is in `design/packs.md`.
