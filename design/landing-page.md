# Front page (landing page)

Requested by Kris, Dec 16, 2026: replace the bare index page with a proper landing page
(Host a game, how it works, trailer, age notice). Kris's call on the age: 13 and up, not 18+.

## What is on it

`public/index.html` with `public/landing.css`. Plain HTML and CSS, no build step, no web fonts,
so it also works on a home network with no internet.

1. **Hero**: the pitch, Host a game (`/tv`) and Join with my phone (`/play`), over pack title art
   that fades through all five packs. On a phone-width screen Join leads and Host steps back,
   because a phone visitor is nearly always joining.
2. **How it works**: four steps and four things that set the game apart (narrator, leaked ballot,
   ghosts keep talking, replays). Each line matches `design/v2-rules.md`; change both together.
3. **Trailer**: a slot. It shows "Trailer coming soon" until `public/trailer/trailer.json` names a
   video file (`video`, optional `poster` and `captions`). No code change is needed to switch it on.
4. **Stories**: the five packs. Mafia Classic and Corporate Hell are marked Free, the other three
   Expansion. No price and no buy button yet: where the expansion is sold is undecided.
5. **What you need** and the **age notice**.

## Server change

Video in Safari and on iPhones needs the server to send part of a file on request (HTTP Range).
`src/server/main.ts` now does, with the header parsing in `src/server/http.ts` (`byteRange`).
`.mp4`, `.vtt`, `.jpg` and `.ico` got content types.

## Age: 13 and up

Checked Dec 16, 2026 against every pack's `narration.json`, `pack.json`, `roles.json` and the
elimination art.

- **Language**: no profanity in any pack. The strongest word is "Hell" in a pack name.
- **Violence**: eliminations are told by euphemism (whacked, offboarded, turned into a toad, taken,
  fallen). Art shows chalk outlines, comic ghosts, toads, and in Yakuza: Neon Oath still bodies in
  the rain with no blood or wounds.
- **Other**: wine and whisky glasses on tables, organised crime as a theme, a low neckline on one
  Mafia Classic character. No sexual content, no drug use, no slurs.

That sits at or below what a PG-13 film or a Teen-rated game carries. The page says "ages 13 and
up" in its own words and does not use "PG-13" or "Teen" as a label: those are marks of the film
and game rating boards, and a game may only carry one after the board has rated it. A store
(Steam, the app stores) will ask its own content questions when the game is listed there.

The v1 founder note "adult dark humor" described the intended voice; the packs as written are dark
in theme and clean in language. Nothing in the packs needs changing for 13+.

## Tuning

- Hero art order and crop: the `<img>` list in `.hero-art` (`object-position` per image).
- Pack cards: the `.packs` block; names and taglines are copied from each `pack.json`
  (`tests/landing.test.ts` fails if a pack name on the page drifts).
