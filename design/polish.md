# Polish: graphics, animations and transitions

Requested by Kris, Dec 16, 2026: review the game's graphics, animations and transitions, and make it
as user friendly and smooth for players as possible without compromising visual appeal.

This is the record of that review and of what was changed. It covers the TV screen (`/tv`) and the
phone screen (`/play`) in all five packs. No rule of the game changed.

## What the review found

| # | Finding | Where | Fixed |
|---|---|---|---|
| 1 | Every scene change was a hard cut. Both screens redraw from scratch on each server message, and nothing animated in, so night, morning, discussion, vote and results snapped from one to the next. | TV and phone | Yes |
| 2 | Cinematics cut from picture to picture, and a picture that had not finished downloading appeared late over an empty card. | TV | Yes |
| 3 | The scene backdrop faded with a CSS transition that only Chrome supports; other browsers cut. | TV | Yes |
| 4 | Art, audio and fonts were sent with "never keep a copy", so every picture and narrator line was downloaded again each time it was used. Invisible on a home network, a real pause once the game is hosted online. | Server | Yes |
| 5 | Pack heading fonts exist only on Apple devices (Didot, Luminari, Avenir Next Condensed). On Windows, Android and smart TVs each pack fell back to a plain font and lost its look. | All packs | Yes |
| 6 | Buttons gave no feedback: no pressed state, no hover, no focus ring. A tap on a phone showed nothing until the server answered. | TV and phone | Yes |
| 7 | The phone never showed which player you voted for, only a line of text. | Phone | Yes |
| 8 | On the phone, the "Eyes on the big screen" panel during the intro was a screen-high empty box with its text cut off (its icon shared a class name with the TV page). | Phone | Yes |
| 9 | The phone's night background stopped at the end of the content, leaving a hard edge half way down the screen. | Phone | Yes |
| 10 | The Join form ignored the keyboard's Go key, and Join gave no sign it was working. | Phone | Yes |
| 11 | Pulling down on the phone page could reload it mid-game; the phone could dim and lock during a discussion; the TV could go to sleep. | Phone and TV | Yes |
| 12 | Players joining the lobby, ballots coming in, and players going out all appeared without any mark of the moment. Progress bars jumped. | TV | Yes |
| 13 | The vote count was a line of text ("Kris: 3 Maya: 2"), on a panel that is covered by the verdict card and then replaced by the next night, so the table hardly saw it. | TV | Yes |
| 14 | Lobby pack tiles hid their art behind a dark gradient and squeezed the tagline into type too small to read from a sofa. | TV | Yes |
| 15 | The countdown's last-seconds beat restarted on every redraw; confetti and the end-screen title used fixed colours instead of the pack's. | TV | Yes |
| 16 | No support for people who ask their device for reduced motion. | TV and phone | Yes |
| 17 | Sound effects are still synth placeholders. | TV | No: audio, outside this pass |
| 18 | The Wizard World lobby banner hides two characters because its art is tall. | TV | No: needs a wider picture (see `design/packs.md`) |
| 19 | Nothing has been tried on a real iPhone or Android phone. | Phone | No: needs hardware |

## What was built

Everything lives in a separate layer, so the base styles stay as they were:

- `public/polish.css`: loaded after `style.css` on the TV and phone pages.
- `src/client/motion.ts`: decides when a thing on screen counts as new.
- `public/fonts/`: three open-licence fonts (see `public/fonts/LICENSES.md`).

### Animating once, on a screen that redraws all the time

Both screens rebuild their HTML on every server message. A plain CSS entrance animation would replay
every time a ballot arrives. So nothing animates because it exists; it animates while it carries the
class `enter`:

- `entering(slot, key, ms)`: an entrance starts when `key` changes (a new phase, a new day, a
  cinematic lifting). A redraw in the middle gets the elapsed time back and the element is drawn with
  `--enter-skip` set to minus that time, so the animation carries on from where it was.
- `newcomers(list, scope, ids, ms)`: which ids in a list are new since the last draw (a player who
  just sat down, a ballot that just came in, a player who just went out). The first draw of a list
  marks nobody, so reloading the TV does not make the whole table pop.
- `previous(slot, scope, value)`: the last value drawn, so a progress bar is drawn at the old width
  and glides to the new one.

### TV

- **Scene changes.** The story panel and the table rise in, the table a beat later, players one after
  another. The same entrance plays when a cinematic lifts, so the panel underneath arrives as the
  overlay fades instead of sitting there finished.
- **Backdrop.** Two layers cross-fade once the new picture has loaded (`setBackdrop`).
- **Cinematics.** One picture fades into the next over the same overlay, only after it has loaded;
  the words of each card fade in. The pictures a scene will need are fetched during the scene before
  it (`preloadAll` in `present()` and `usePack()`).
- **The table.** A new player pops in; a new "Voted" tag pops; a player who has just gone out gets
  one red flash before the card fades.
- **Counts.** Progress bars glide. The vote count is drawn as bars, longest first, with the bar of
  whoever went out in red. The same bars sit on the verdict card itself (top five, the rest folded
  into "Others", `TALLY_CARD_ROWS` in `tv.ts`), because the results panel under the card is only on
  screen for a moment before the next night begins.
- **Verdict stamp.** On the card of a player voted out, the stamp sits across the portrait instead
  of across the name.
- **Lobby.** Pack tiles show their art with the name on it; the tagline is in the hero text and the
  narrator's welcome, and on the tile's tooltip.
- **Overlays.** The warning pill, the unlock window and the story recap arrive instead of appearing.

### Phone

- **Each step arrives.** A new phase slides its panels in and pops the phase tag. Taps in between
  redraw with no movement.
- **Touch.** Every button presses down under the finger; a tapped target is marked at once, before
  the server answers. Targets are at least 48 px high. The vote shows who you voted for.
- **Role card.** Opens like a card being turned, has a chevron to show it can be tapped, and glows
  in its side's colour while open.
- **Waiting.** Three moving dots wherever the phone is waiting on the TV or the host; a tick draws
  itself when tonight's job is done.
- **Night.** Fades in and out over the whole screen in the pack's night colours.
- **Top bar.** Name, room and phase stay in view while the page scrolls.
- **Join.** The keyboard's Next and Go keys work the form; an empty box gets the cursor; Join shows
  "Joining..." until the server answers.
- **Staying put.** No pull-to-reload; the notch and home bar are cleared; the phone stays awake
  while a game is on (and is released in the lobby and at the end), and so does the TV.

### Fonts

Each pack still asks for its Apple font first, so nothing changes on a Mac or iPhone. Where that font
is missing, the pack now gets a stand-in of the same character instead of a plain fallback:

| Pack | First choice | Stand-in |
|---|---|---|
| Mafia Classic | Didot | Playfair Display |
| Wizard World | Luminari | Almendra |
| Deep Space, Yakuza: Neon Oath | Avenir Next Condensed | Barlow Condensed |

About 125 KB in all, downloaded only by a device that needs them.

### Server

Static files now carry a fingerprint (`ETag`), and a browser that already has a file is answered
"not modified". Art, audio, video and fonts may be reused for an hour without asking
(`cacheControl` in `src/server/http.ts`); pages, scripts, styles and data are still checked every
time, so an update shows at once.

### Less motion

With "reduce motion" switched on in the device's settings, everything still appears but nothing
moves, and the confetti is left out.

## Tuning

Durations and easings are in `public/polish.css`. The lengths of the entrances that the code tracks
are the `ms` arguments at each `markEntering`, `entering` and `newcomers` call in `src/client/tv.ts`
and `src/client/play.ts`; each must be at least as long as its CSS animation including its delay.

## New packs

A new pack needs nothing for this layer unless it sets its own night gradient in `style.css`: then
add its two colours as `--night-a` and `--night-b` under `body.phone-page[data-pack="<id>"]` in
`polish.css` (a test checks this).
