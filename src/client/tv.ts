/** TV / host screen. Shows only public information. Share this tab on a call for remote play. */
import qrcode from 'qrcode-generator';
import { adminKey, applyPack, artUrl, avatar, characterOf, clean, connect, esc, faceOf, factionLabel, fmt, fullName, hash, nameTag, loadPack, loadPackList, loadStore, saveCode, savedCodes, secondsLeft, setCast, ui, uiHtml, variant, type Expansion, type Narration, type Pack, type RoleInfo, type ServerState } from './common.ts';
import type { PublicView } from '../engine/views.ts';
import type { Role } from '../engine/types.ts';
import { closeIntro, introOpen, openIntro } from './intro.ts';
import { closeCredits, creditsOpen, creditsWords, openCredits } from './credits.ts';
import { entering, enterStyle, glideBars, keepAwake, markEntering, newcomers, preload, preloadAll, previous, setBackdrop } from './motion.ts';
import { audibleTracks, audioAllowed, audioBlocked, onAudioBlocked, cineArtUrl, cinematic, closeCinematic, confetti, onCinematicClosed, hush, isMuted, music, setAudioPack, setMuted, speak, sting, unlockAudio, type Say } from './fx.ts';

const app = document.getElementById('app')!;
// For the automated audio checks: lets a test ask which music tracks are audible.
Object.assign(window, { mfDebug: { audibleTracks } });
let st: ServerState | null = null;
let skew = 0;
let lanJoinUrl: string | null = null;
let pack: Pack | null = null;
let packs: Pack[] = [];
/** What is sold and where (data/store.json). Design: design/store.md. */
let shop: { buyUrl: string; expansions: Expansion[] } = { buyUrl: '', expansions: [] };
/** The expansion whose "unlock" window is open, if any. */
let shopOpen: string | null = null;
let shopNote = '';
const boss = adminKey();
let roles: Record<Role, RoleInfo>;
let narr: Narration;
let err = '';
/** Set when the host picks a pack, so its narrator introduces it once it has loaded. */
let announce = false;
/** The game (room code and game number) whose credits have started rolling; its end screen keeps the credits music. */
let creditsGame = '';
/** The end-of-game story overlay is open. */
let recapOpen = false;
/** Changes each time the story overlay is opened, so it makes its entrance once per opening. */
let recapKey = '';

/**
 * This TV's room, remembered across page reloads and a tab closed by accident, so the game in progress
 * is picked up again. Open /tv?new to start a fresh room instead.
 */
const HOST_KEY = 'mf-host';
function savedRoom(): { code: string; hostToken: string } | null {
  if (new URLSearchParams(location.search).has('new')) return null;
  try {
    return JSON.parse(localStorage.getItem(HOST_KEY) ?? sessionStorage.getItem(HOST_KEY) ?? 'null');
  } catch {
    return null;
  }
}
let saved = savedRoom();
/** The connection to the game server is down (the server was stopped, or the Mac went to sleep). */
let offline = false;
/** The host asked to end the running game and has to press once more to confirm. */
let endArmed = false;
let endTimer: ReturnType<typeof setTimeout> | null = null;

const send = connect(
  (s) => s({ t: 'host', code: saved?.code, hostToken: saved?.hostToken, recent: heardSoFar(), adminKey: boss, codes: savedCodes() }),
  (m) => {
    if (m.t === 'hosted') {
      saved = { code: m.code, hostToken: m.hostToken };
      try {
        localStorage.setItem(HOST_KEY, JSON.stringify(saved));
        sessionStorage.setItem(HOST_KEY, JSON.stringify(saved));
      } catch {
        /* Private browsing: the room is still remembered until this tab closes. */
      }
      // Asked for a fresh room with /tv?new: drop the flag, so a reload stays in this room.
      if (location.search.includes('new')) history.replaceState(null, '', location.pathname);
      lanJoinUrl = m.lanJoinUrl;
    }
    if (m.t === 'state') {
      st = m;
      // The unlock window closes itself once its expansion is unlocked or a game starts.
      if (shopOpen && (m.game || !shop.expansions.find((x) => x.id === shopOpen)?.packs.some((id) => m.store?.locked.includes(id)))) shopWindow();
      setCast(m.lobby);
      noteHeard();
      skew = m.serverNow - Date.now();
      err = '';
      void usePack(m.pack).then(() => {
        render();
        present();
        lobbyCall();
      });
    }
    if (m.t === 'error') {
      err = m.message;
      render();
    }
    if (m.t === 'redeemed') {
      if (m.expansion) {
        saveCode(m.code);
        shopNote = '';
        shopOpen = null;
      } else shopNote = m.error ?? 'That code did not work.';
      shopWindow();
    }
  },
  (up) => {
    offline = !up;
    notices();
  },
);

/** Warnings pinned to the top of the TV: no connection to the game, or the browser is holding the sound back. */
function notices(): void {
  let el = document.getElementById('notice');
  const text = offline ? 'Reconnecting to the game... (is it still running on the computer?)' : audioBlocked() && !isMuted() ? 'Sound is off. Click anywhere on this screen to turn it on.' : '';
  if (!text) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.id = 'notice';
    el.className = 'notice';
    document.body.appendChild(el);
  }
  el.textContent = text;
}
// Any click on the page lets the browser play sound again.
document.addEventListener('click', (e) => {
  unlockAudio();
  keepAwake(true);
  // The first click in the lobby, wherever it lands, starts the narrator's welcome.
  if (st && !st.game && pack && !welcomed && !(e.target as HTMLElement | null)?.closest?.('[data-do="start"],[data-do="mute"]')) {
    welcomed = true;
    void speak(nl('intro'), nl('howToJoin'));
  }
  if (audioBlocked()) {
    audioAllowed();
    notices();
    if (st && pack) render();
  }
});
onAudioBlocked(notices);

/** Counts the cinematics that have closed, so the screen underneath makes its entrance as each one lifts. */
let unveiled = 0;
onCinematicClosed(() => {
  unveiled++;
  if (st && pack) render();
});

/** Switches the whole screen (words, colours, art, voice, music) to the room's theme pack. */
async function usePack(id: string): Promise<void> {
  if (pack?.id === id) return;
  const p = await loadPack(id);
  if (st?.pack !== id) return;
  pack = p;
  roles = p.roles;
  narr = p.narr;
  applyPack(p);
  setAudioPack(p.id);
  // The pictures the next scenes need are fetched now, so the intro and the first night never wait for them.
  preloadAll([p.art.title, ...(p.intro?.shots ?? []).map((x) => x.art), ...[p.art.night, p.art.morning, p.art.day].flat()].map((a) => artUrl(a, p)));
  if (announce && !st.game) {
    announce = false;
    welcomed = true;
    void speak(nl('intro'), nl('howToJoin'));
  }
}

function joinUrl(): string {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  return local && lanJoinUrl ? lanJoinUrl : `${location.origin}/play`;
}

/** A scannable code that opens the join page with this room's code already filled in. */
function joinQr(): string {
  const qr = qrcode(0, 'M');
  qr.addData(`${joinUrl()}?code=${st!.code}`);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

const nameOf = (g: PublicView, id: string | null | undefined) => (id ? g.players.find((p) => p.id === id)?.name ?? '?' : '');
const idx = (id: string) => st!.lobby.findIndex((p) => p.id === id);
/** A player's two names as a tag: the name they typed, and under it the character the narrator calls them by. */
const tag = (g: PublicView, id: string) => nameTag(nameOf(g, id), idx(id));
/** Both names in one line, character first: "Big Sal (Kris)". Already escaped. */
const full = (g: PublicView, id: string | null | undefined) => (id ? esc(fullName(nameOf(g, id), idx(id))) : '');

/**
 * A line the narrator says about one player, using their character's name: "Big Sal... got whacked."
 * `kind` is a key of the pack's `cast` lines; each was recorded once per character.
 */
function castSay(kind: string, g: PublicView, id: string): Say {
  const name = nameOf(g, id);
  const face = faceOf(name, idx(id));
  const text = clean((narr.cast?.[kind] ?? '{name}.').replaceAll('{name}', characterOf(name, idx(id)) || name));
  return { text, clip: face ? `cast-${kind}-${face}` : undefined };
}

/** What the narrator says when an eliminated player's role or side is revealed; null when nothing is revealed. */
function revealSay(role: Role | null | undefined, faction: string | null | undefined): Say | null {
  if (role && narr.reveal?.[role]) return { text: clean(narr.reveal[role]), clip: `reveal-${role}` };
  if (faction) return nl(faction === 'spies' ? 'sideSpies' : faction === 'employees' ? 'sideEmployees' : 'sideNeutral');
  return null;
}

function header(): string {
  const left = secondsLeft(st, skew);
  return `<header>
    <div class="brand"><span class="mf">MANDATORY FUN</span><span class="ch">${esc(pack!.name.toUpperCase())}</span>${st!.game && gameLabel() ? `<span class="game-no">${esc(gameLabel().toUpperCase())}</span>` : ''}${playtestMark()}</div>
    <div class="code"><span class="muted">Join at ${esc(joinUrl())}</span><b>${esc(st!.code)}</b>
    ${st!.game && st!.game.phase !== 'ended' && left !== null ? `<div class="timer ${isUrgent(left) ? 'urgent' : ''}" style="animation-delay:${-(Date.now() % 1000)}ms">${fmt(left)}</div>` : ''}</div>
  </header>`;
}

/** The last seconds of a phase the table acts in: the clock turns red and beats. Night is left calm. */
const isUrgent = (left: number | null) => left !== null && left <= 10 && st?.game?.phase !== 'night';

/**
 * The playtest mark: shown while any role is fixed from the playtest desk (/admin), in the lobby and in a
 * game dealt that way, so everyone at the table knows the deal was not fully random. It never says who got what.
 */
function playtestMark(): string {
  const p = st!.playtest;
  if (!p) return '';
  const g = st!.game;
  if (g && g.phase !== 'ended') return p.thisGame ? ' <span class="tag playtest">Playtest deal</span>' : '';
  return p.set ? ` <span class="tag playtest">Playtest: ${p.set} ${p.set === 1 ? 'role' : 'roles'} fixed</span>` : '';
}

/** Roster layout class: the grid never needs more than three rows, so it always fits the TV. */
const density = (n: number) => (n > 9 ? 'dense d4' : n > 6 ? 'dense' : '');

function roster(g: PublicView): string {
  // A ballot that has just come in and a player who has just gone out are marked once, as they happen.
  const game = `${st!.code}:${st!.gameNo}`;
  const voting = g.phase === 'vote' || g.phase === 'tiebreak';
  const voted = newcomers('voted', `${game}:${g.phase}:${g.day}:${g.tiebreakIds.join(',')}`, voting ? g.players.filter((p) => p.hasVoted).map((p) => p.id) : [], 600);
  const gone = newcomers('gone', game, g.players.filter((p) => !p.alive).map((p) => p.id), 1400);
  return `<div class="grid ${density(g.players.length)}">${g.players
    .map((p) => {
      const tags = [
        p.sworn ? `<span class="tag sworn">${esc(ui('swornTag', { role: roles[p.sworn].name }))}</span>` : '',
        g.silenced === p.id && p.alive ? `<span class="tag nda" title="${esc(ui('silencedTag'))}">${esc(ui('silencedTag').split(':')[0])}</span>` : '',
        p.revealedFaction && g.phase !== 'ended' ? `<span class="tag ${p.revealedFaction}">${esc(p.revealedRole ? roles[p.revealedRole].name : factionLabel(p.revealedFaction))}</span>` : '',
        !p.alive && !p.revealedFaction ? '<span class="tag">Ghost</span>' : '',
        g.phase === 'ended' && p.role ? `<span class="tag ${roles[p.role].faction}">${esc(roles[p.role].name)}</span>` : '',
        g.phase === 'ended' ? winsTag(p.id) : '',
        voting && p.hasVoted ? `<span class="tag voted ${voted.has(p.id) ? 'enter' : ''}" style="${enterStyle(voted.get(p.id) ?? null)}">Voted</span>` : '',
      ].join(' ');
      return `<div class="card ${p.alive ? '' : 'dead'} ${gone.has(p.id) ? 'enter' : ''}" style="${enterStyle(gone.get(p.id) ?? null)}">${avatar(p.name, idx(p.id))}<div><div class="nm">${nameTag(p.name, idx(p.id))}</div>${tags}</div></div>`;
    })
    .join('')}</div>`;
}

/** A seat's tally in tonight's standings, shown once the lobby has played more than one game. */
function winsTag(id: string): string {
  const s = st!.lobby.find((p) => p.id === id);
  if (!s || !st!.lobby.some((p) => p.games > 1)) return '';
  return `<span class="tag wins">${esc(ui('winsTag', { wins: s.wins, games: s.games }))}</span>`;
}

/** Notes under the end-screen verdict: which game of the run this was, who is away, and the replay cap. */
function replayNotes(): string {
  const r = st!.replay;
  const out: string[] = [];
  const capped = r.max > 0 && r.streak >= r.max;
  if (capped) out.push(`<p class="replay-note"><b>${esc(ui('replayCapNote', { n: r.streak + 1 }))}</b></p>`);
  const g = st!.game;
  const fresh = g ? st!.lobby.filter((p) => !g.players.some((x) => x.id === p.id)).map((p) => p.name) : [];
  if (fresh.length && !capped) out.push(`<p class="replay-note"><b>Joining the next game: ${esc(fresh.join(', '))}</b></p>`);
  const away = st!.lobby.filter((p) => !p.connected).map((p) => p.name);
  if (away.length && !capped) out.push(`<p class="replay-note muted">${esc(ui('awayNote', { names: away.join(', ') }))}</p>`);
  return out.join('');
}

/** "Game 2 of 4" while a lobby is on a run of replays; empty for a first game. */
function gameLabel(): string {
  const r = st!.replay;
  if (!r.streak) return '';
  return r.max ? ui('gameOf', { n: r.streak + 1, max: r.max + 1 }) : ui('gameNumber', { n: r.streak + 1 });
}

function hostBar(): string {
  const g = st!.game;
  const parts: string[] = [];
  if (!g || g.phase === 'ended') {
    parts.push(`<label class="muted">On elimination, reveal <select id="reveal">
      <option value="faction" ${st!.reveal === 'faction' ? 'selected' : ''}>side only</option>
      <option value="role" ${st!.reveal === 'role' ? 'selected' : ''}>full role</option>
      <option value="none" ${st!.reveal === 'none' ? 'selected' : ''}>nothing</option></select></label>`);
  }
  if (!g) {
    // The owner's switch between everything and what a new player gets. Nobody else is sent `admin`.
    if (st!.store?.admin) parts.push(`<button class="ghost" data-do="freeView" title="Admin only: players never see this button">${st!.store.freeView ? 'Admin: free player view' : 'Admin: full access'}</button>`);
    parts.push(`<button class="ghost" data-do="bots">Add test bot</button>`);
    parts.push(`<button class="primary" data-do="start" ${st!.lobby.length < st!.minPlayers ? 'disabled' : ''}>Start game (${st!.lobby.length}/${st!.minPlayers}+)</button>`);
  } else if (g.phase === 'ended') {
    // Play again deals new roles to the same lobby. Once the replay cap is reached, only the lobby is offered.
    const r = st!.replay;
    const capped = r.max > 0 && r.streak >= r.max;
    if (!capped) parts.push(`<button class="primary" data-do="again">${esc(ui('playAgain'))}${r.max ? ` <small>${esc(ui('gameOf', { n: r.streak + 2, max: r.max + 1 }))}</small>` : ''}</button>`);
    parts.push(`<button class="${capped ? 'primary' : 'ghost'}" data-do="rematch">${esc(ui('toLobby'))}</button>`);
    parts.push(`<button data-do="recap">${esc(ui('recapButton'))}</button>`);
    if (st!.credits?.answers.length) parts.push(`<button class="ghost" data-do="credits">${esc(creditsWords(pack!.credits).again)}</button>`);
  } else {
    parts.push(`<button class="ghost" data-do="skip">${g.phase === 'discussion' ? 'Skip to vote' : 'Skip phase'}</button>`);
    parts.push(`<button class="ghost" data-do="end">${endArmed ? 'Press again to end this game for everyone' : 'End game'}</button>`);
  }
  parts.push(`<button class="ghost" data-do="mute">${isMuted() ? 'Narrator: off' : 'Narrator: on'}</button>`);
  return `<div class="host-bar">${parts.join('')}${err ? `<span class="tag nda">${esc(err)}</span>` : ''}</div>`;
}

function lobby(): string {
  // A player who has just sat down pops into the table; everyone already there stays still.
  const fresh = newcomers('seats', st!.code, st!.lobby.map((p) => p.id), 700);
  return `${header()}
  <div class="stage">
    <div class="panel hero"><img class="keyart" src="${artUrl(pack!.art.title)}" alt=""${pack!.art.titleFocus ? ` style="object-position:${esc(pack!.art.titleFocus)}"` : ''} onerror="this.remove()"><h2>${esc(ui('lobbyTitle'))}</h2>
      <p class="narr">${esc(nl('intro').text)}</p>
      ${packPicker()}
      <div class="joinrow"><div class="qr">${joinQr()}</div>
      <p class="muted"><b>${esc(ui('qrHelp'))}</b><br>Or open <b>${esc(joinUrl())}</b> and enter code <b>${esc(st!.code)}</b>. ${st!.minPlayers} to ${st!.maxPlayers} players. Playing remotely? Share this screen on your call.</p></div>
    </div>
    <div class="panel"><h3>${esc(ui('lobbyCount', { n: st!.lobby.length, max: st!.maxPlayers }))}</h3>
      <div class="grid ${density(st!.lobby.length)}">${st!.lobby.map((p, i) => `<div class="card ${fresh.has(p.id) ? 'enter' : ''}" style="${enterStyle(fresh.get(p.id) ?? null)}">${avatar(p.name, i)}<div class="nm">${nameTag(p.name, i)}${p.bot ? ' <span class="tag">bot</span>' : ''}${!p.connected ? ' <span class="tag">away</span>' : ''} ${winsTag(p.id)}</div><button class="kick" data-kick="${esc(p.id)}" title="Remove ${esc(p.name)} from the room">✕</button></div>`).join('')}</div>
    </div>
  </div>${hostBar()}`;
}

/** The expansion a pack is sold in, when this room has not unlocked it. */
function lockedIn(id: string): Expansion | undefined {
  if (!st?.store?.locked.includes(id)) return undefined;
  return shop.expansions.find((x) => x.packs.includes(id));
}

/**
 * Lobby control: which story tonight's game tells. Same rules in every pack. Every pack is shown;
 * one this host has not unlocked wears a padlock and its price, and opens the unlock window.
 */
function packPicker(): string {
  if (packs.length < 2) return '';
  return `<div class="packs">${packs
    .map((p) => {
      const x = lockedIn(p.id);
      const badge = x ? `<em class="lock">${PADLOCK} Expansion · ${esc(x.price)}</em>` : p.id === pack!.id ? '<i>Playing</i>' : '<i>Switch</i>';
      return `<button class="pack ${p.id === pack!.id ? 'picked' : ''} ${x ? 'locked' : ''}" data-pack="${esc(p.id)}" ${x ? `data-locked="${esc(x.id)}" title="Part of the ${esc(x.name)}"` : `title="${esc(p.tagline)}"`} style="background-image:linear-gradient(180deg, rgba(0,0,0,.08) 25%, rgba(0,0,0,.88) 88%), url(${artUrl(p.art.title, p)})">
        <b>${esc(p.name)}</b><span>${esc(p.tagline)}</span>${badge}</button>`;
    })
    .join('')}</div>`;
}

const PADLOCK = '<svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true"><path fill="currentColor" d="M17 9V7A5 5 0 0 0 7 7v2H5v13h14V9zm-8 0V7a3 3 0 0 1 6 0v2z"/></svg>';

/**
 * The unlock window: what the expansion holds, where to buy it, and the box for the code. It lives
 * outside the page that is redrawn on every server message, so a half-typed code is never wiped.
 */
function shopWindow(): void {
  document.getElementById('shop')?.remove();
  const x = shop.expansions.find((e) => e.id === shopOpen);
  // Closed, bought meanwhile, or a game has started.
  if (!x || !st || st.game || !x.packs.some((id) => st!.store?.locked.includes(id))) {
    shopOpen = null;
    return;
  }
  const el = document.createElement('div');
  el.id = 'shop';
  el.className = 'shop';
  const tiles = x.packs
    .map((id) => packs.find((p) => p.id === id))
    .filter((p): p is Pack => !!p)
    .map((p) => `<div class="shop-pack" style="background-image:linear-gradient(180deg, rgba(0,0,0,.05) 30%, rgba(0,0,0,.88)), url(${artUrl(p.art.title, p)})"><b>${esc(p.name)}</b><span>${esc(p.tagline)}</span></div>`)
    .join('');
  let buy = '<p class="muted">On sale soon. Already have an unlock code? Enter it below.</p>';
  if (shop.buyUrl) {
    const qr = qrcode(0, 'M');
    qr.addData(shop.buyUrl);
    qr.make();
    buy = `<div class="shop-buy"><div class="qr">${qr.createSvgTag({ cellSize: 3, margin: 2, scalable: true })}</div>
      <p><b>Scan to buy on your phone</b>, or open<br><b>${esc(shop.buyUrl.replace(/^https?:\/\//, ''))}</b><br><span class="muted">Your unlock code arrives by email. Type it in below.</span></p></div>`;
  }
  const form = st.store?.codes
    ? `<form class="shop-code"><input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="MF-XXXX-XXXX-XXXX-XXXX-XXXX" aria-label="Unlock code"><button class="primary" type="submit">Unlock</button></form>`
    : '';
  el.innerHTML = `<div class="shop-card panel" role="dialog" aria-label="${esc(x.name)}">
    <button class="shop-close ghost" data-close aria-label="Close">✕</button>
    <div class="kicker">EXPANSION</div>
    <h2>${esc(x.name)} <span class="price">${esc(x.price)}</span></h2>
    <p class="narr">${esc(x.blurb)}</p>
    <div class="shop-packs">${tiles}</div>
    ${buy}
    ${form}
    ${shopNote ? `<p class="tag nda">${esc(shopNote)}</p>` : ''}
  </div>`;
  el.onclick = (e) => {
    if (e.target === el || (e.target as HTMLElement).closest('[data-close]')) ((shopOpen = null), (shopNote = ''), shopWindow());
  };
  const f = el.querySelector<HTMLFormElement>('form');
  if (f)
    f.onsubmit = (e) => {
      e.preventDefault();
      const code = String(new FormData(f).get('code') ?? '').trim();
      if (code) send({ t: 'redeem', code });
    };
  document.body.appendChild(el);
  el.querySelector<HTMLInputElement>('input')?.focus();
}

/** Sentence saying what an eliminated player was, per the room's reveal setting. */
function wasText(role: Role | null | undefined, faction: string | null | undefined): string {
  if (role) return uiHtml('wasRole', { role: esc(roles[role].name) });
  if (faction) return uiHtml('wasSide', { side: esc(factionLabel(faction)) });
  return '';
}

function phaseBody(g: PublicView): string {
  switch (g.phase) {
    case 'night':
      return `<div class="panel"><div class="big">Night ${g.day}</div>
        <p class="narr">${esc(nl(g.day === 1 ? 'orientation' : 'night').text)}</p>
        <p class="muted">${esc(ui('nightHelp'))}</p>
        ${progressBar(g)}
        <p class="kpi">${esc(ui('nightProgress', { done: g.progress.done, total: g.progress.total }))}</p></div>`;
    case 'morning':
      return `<div class="panel ${g.morning?.offboarded ? 'death' : ''}"><div class="big">Morning, day ${g.day}</div>${morningText(g)}</div>`;
    case 'discussion':
      return `<div class="panel"><h2>${esc(ui('discussionTitle'))}</h2>
        <p class="narr">${esc(nl('discussion').text)}</p>
        ${morningText(g)}
        <p class="muted">${esc(ui('discussionHelp'))}</p></div>`;
    case 'vote':
      return `<div class="panel"><h2>${esc(ui('voteTitle'))}</h2><p class="narr">${esc(nl('vote').text)}</p>
        ${progressBar(g)}
        <p class="kpi">${g.progress.done} of ${g.progress.total} ballots in. No live tally: results after the vote.</p></div>`;
    case 'tiebreak':
      return `<div class="panel"><h2>${esc(ui('tiebreakTitle'))}</h2><p class="narr">${esc(nl('tie').text)}</p>
        <div id="standoff">${standoffHtml(g)}</div>
        <p class="muted">${esc(ui('tiebreakHelp'))}</p></div>`;
    case 'results':
      return results(g);
    case 'ended':
      return ended(g);
  }
}

/** How many have acted this phase, as a bar that glides from where it last stood to where it stands now. */
function progressBar(g: PublicView): string {
  const pct = Math.round((100 * g.progress.done) / Math.max(1, g.progress.total));
  const was = previous('progress', `${salt()}:${g.phase}:${g.day}`, pct);
  return `<div class="bar"><i style="width:${was}%" data-to="${pct}"></i></div>`;
}

/**
 * Whose turn it is to speak in a standoff, and the seconds left in that turn. `speaker` is -1 while the
 * narrator is still introducing the standoff, and null once it is time to revote.
 */
function standoffTurn(g: PublicView): { speaker: number | null; left: number } {
  const so = st!.standoff;
  const intro = so.intro ?? 0;
  const total = intro + so.speech * g.tiebreakIds.length + so.vote;
  const left = secondsLeft(st, skew) ?? 0;
  const elapsed = Math.max(0, total - left);
  if (elapsed < intro) return { speaker: -1, left: Math.ceil(intro - elapsed) };
  const i = Math.floor((elapsed - intro) / so.speech);
  if (i >= g.tiebreakIds.length) return { speaker: null, left };
  return { speaker: i, left: Math.max(0, intro + so.speech * (i + 1) - elapsed) };
}

/** The standoff as a turn-by-turn display: who has the floor, their own countdown, who is next. */
function standoffHtml(g: PublicView): string {
  const turn = standoffTurn(g);
  const cards = g.tiebreakIds
    .map((id, i) => `<div class="speaker ${turn.speaker === i ? 'on' : turn.speaker === null || (turn.speaker >= 0 && i < turn.speaker) ? 'done' : ''}">${avatar(nameOf(g, id), idx(id))}<div class="nm">${tag(g, id)}</div></div>`)
    .join('<div class="vs">vs</div>');
  const next = turn.speaker !== null && turn.speaker >= 0 && turn.speaker + 1 < g.tiebreakIds.length ? `<span class="muted">${esc(ui('tieNext', { name: fullName(nameOf(g, g.tiebreakIds[turn.speaker + 1]), idx(g.tiebreakIds[turn.speaker + 1])) }))}</span>` : '';
  const head = turn.speaker === null
    ? `<div class="floor vote"><b>${esc(ui('tieVoteNow'))}</b><span class="clock" id="turnclock">${fmt(turn.left)}</span></div>`
    : turn.speaker < 0
      ? `<div class="floor"><b>${uiHtml('tieGetReady', { name: full(g, g.tiebreakIds[0]) })}</b><span class="clock" id="turnclock">${fmt(turn.left)}</span></div>`
      : `<div class="floor"><b>${uiHtml('tieSpeaking', { name: full(g, g.tiebreakIds[turn.speaker]) })}</b><span class="clock" id="turnclock">${fmt(turn.left)}</span>${next}</div>`;
  return `<div class="speakers">${cards}</div>${head}`;
}

/** Night one can never hurt anyone, so its morning gets a story opener instead of a "quiet night" report. */
const isFirstMorning = (g: PublicView) => g.day === 1 && !g.morning?.offboarded && !g.morning?.protectedSave;

/** The art behind a death: the victim's own character scene when the pack has one, else a general scene. */
function deathArt(g: PublicView, id: string): string {
  const a = pack!.art;
  const face = faceOf(nameOf(g, id), idx(id));
  if (face && a.characterDeaths?.includes(face)) return `death-${face}`;
  return a.deaths[variant('deaths', a.deaths.length, salt(), g.day - 1)];
}

function morningText(g: PublicView): string {
  const m = g.morning;
  if (!m) return '';
  const out: string[] = [];
  if (m.offboarded) {
    const p = g.players.find((x) => x.id === m.offboarded)!;
    out.push(`<p class="narr">${uiHtml('killedLine', { name: full(g, p.id) })} ${esc(nl('offboarded').text)}</p>`);
    if (p.revealedFaction) out.push(`<p>${wasText(p.revealedRole, p.revealedFaction)}</p>`);
  } else if (m.protectedSave) out.push(`<p class="narr">${esc(nl('saved').text)}</p>`);
  else out.push(`<p class="narr">${esc(nl(isFirstMorning(g) ? 'firstMorning' : 'quiet').text)}</p>`);
  if (m.outage) out.push(`<p class="narr">${esc(nl('outage').text)}</p>`);
  // The narrator's line first (it follows on from the morning's news), then who it is.
  if (m.silenced) out.push(`<p class="narr">${esc(nl('silenced').text)} ${uiHtml('silencedLine', { name: full(g, m.silenced) })}</p>`);
  if (m.revived && narr.revived) out.push(`<p class="narr">${uiHtml('revivedNote', { name: full(g, m.revived) })} ${esc(nl('revived').text)}</p>`);
  return out.join('');
}

/** Most rows the vote count shows on a cinematic card; the smallest counts beyond that are folded into one row. */
const TALLY_CARD_ROWS = 5;

/**
 * The vote count as bars, longest first, with the bar of whoever went out marked. `limit` keeps the
 * list short enough for a cinematic card: the rows beyond it are added up into one "Others" row.
 */
function tallyBars(g: PublicView, tot: Record<string, number>, abstains: number, outId: string | null, limit = 0): string {
  const top = Math.max(1, abstains, ...Object.values(tot));
  const line = (name: string, n: number, cls: string, i: number) =>
    `<div class="tally-row ${cls}" style="--i:${i}"><span class="tally-name">${name}</span><span class="tally-track"><i style="width:${Math.round((100 * n) / top)}%"></i></span><b>${n}</b></div>`;
  const sorted = Object.entries(tot).sort((a, b) => b[1] - a[1]);
  const shown = limit && sorted.length > limit ? sorted.slice(0, limit - 1) : sorted;
  const rows = shown.map(([id, n], i) => line(esc(nameOf(g, id)), n, id === outId ? 'out' : '', i));
  const rest = sorted.slice(shown.length).reduce((sum, [, n]) => sum + n, 0);
  if (rest) rows.push(line('Others', rest, 'abstain', rows.length));
  if (abstains) rows.push(line('Abstain', abstains, 'abstain', rows.length));
  return `<div class="tally">${rows.join('')}</div>`;
}

function results(g: PublicView): string {
  const v = g.lastVote;
  if (!v) return '';
  const out = v.eliminated ? g.players.find((p) => p.id === v.eliminated)! : null;
  let head = '';
  if (out && v.seekerWin) head = nl('seeker').text;
  else if (out) head = nl('fired').text;
  else head = nl(v.noElimination === 'second_tie' ? 'secondTie' : 'tooFew').text;
  const row = (tot: Record<string, number>, abstains: number, final: boolean) => tallyBars(g, tot, abstains, final ? v.eliminated : null);
  const tallies = v.firstRound
    ? `<div class="tally-rounds"><div><p class="muted">${esc(ui('firstVoteLabel'))}</p>${row(v.firstRound.totals, v.firstRound.abstains, false)}</div><div><p class="muted">${esc(ui('revoteLabel'))}</p>${row(v.totals, v.abstains, true)}</div></div>`
    : row(v.totals, v.abstains, true);
  const reveal = out && v.revealed ? `<p>${wasText(v.revealed.role, v.revealed.faction)}</p>` : '';
  const leaks = v.leaks
    .map((b) => `<div class="leak"><b>${esc(ui('leakLabel'))}:</b> ${uiHtml('leakVoted', { voter: full(g, b.voter), target: b.target ? full(g, b.target) : esc(ui('abstained')) })}. <span class="muted">${esc(nl('leak').text)}</span></div>`)
    .join('');
  return `<div class="panel ${out ? 'death' : ''}"><h2>${esc(ui('resultsTitle'))}</h2><p class="narr">${out ? `${uiHtml('votedOutLine', { name: full(g, out.id) })} ` : ''}${esc(head)}</p>${reveal}
    ${tallies}${leaks}</div>`;
}

function ended(g: PublicView): string {
  const spyWin = g.winner === 'spies';
  return `<div class="panel death"><div class="big" style="color:${spyWin ? 'var(--spy)' : 'var(--emp)'}">${esc(ui(spyWin ? 'spiesWin' : 'employeesWin'))}</div>
    <p class="narr">${esc(nl(spyWin ? 'spyWin' : 'employeeWin').text)}</p>
    <h3>Awards</h3><div class="awards">${(g.awards ?? []).map((a) => `<div class="award"><b>${esc(a.title)}</b><span class="who">${esc(a.name)}</span><span class="muted">${esc(a.why)}</span></div>`).join('')}</div>${againCall()}${replayNotes()}</div>`;
}

/** The invitation to play again, in the middle of the end screen where nobody can miss it. */
function againCall(): string {
  const r = st!.replay;
  if (r.max > 0 && r.streak >= r.max) return '';
  return `<div class="again-call"><span>${esc(ui('againCall'))}</span><button class="primary" data-do="again">${esc(ui('playAgain'))}${r.max ? ` <small>${esc(ui('gameOf', { n: r.streak + 2, max: r.max + 1 }))}</small>` : ''}</button></div>`;
}

/** The whole game, day by day, as a full-screen page the host opens from the end screen. */
function recap(g: PublicView): string {
  const days = new Map<string, string[]>();
  // The first entry is the engine's "roles dealt" list. It is shown as a strip of name tags instead,
  // so the day columns keep room for large type.
  const cast = g.players.map((p) => (p.role ? `<span class="tag ${roles[p.role].faction}"><b>${esc(p.name)}</b> ${esc(roles[p.role].name)}</span>` : '')).join('');
  for (const l of (g.endLog ?? []).slice(cast ? 1 : 0)) {
    const m = /^Day (\d+): (.*)$/.exec(l);
    const day = m ? m[1] : '';
    if (!days.has(day)) days.set(day, []);
    days.get(day)!.push(m ? m[2] : l);
  }
  const cols = [...days.entries()].map(([day, items]) => `<div class="day"><h3>Day ${esc(day)}</h3><ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>`).join('');
  const opening = entering('recap', recapKey, 500);
  return `<div class="recap ${opening !== null ? 'enter' : ''}" style="${enterStyle(opening)}"><div class="recap-head"><h2>${esc(ui('recapTitle'))}</h2><button class="primary" data-do="recap">${esc(ui('recapClose'))}</button></div><div class="recap-cast">${cast}</div><div class="recap-days" id="recapdays">${cols}</div></div>`;
}

/** Shrinks a panel's text until everything in it fits: a TV cannot scroll. */
function fit(): void {
  app.querySelectorAll<HTMLElement>('.stage > .panel').forEach((el) => {
    let scale = 1;
    el.style.fontSize = '';
    while (el.scrollHeight > el.clientHeight + 1 && scale > 0.5) {
      scale -= 0.04;
      el.style.fontSize = `${scale}em`;
    }
  });
}
window.addEventListener('resize', fit);

/** Shrinks the story text until every day fits on the screen. */
function fitRecap(): void {
  const el = document.getElementById('recapdays');
  if (!el) return;
  let scale = 1.5;
  el.style.fontSize = `${scale}em`;
  while ((el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) && scale > 0.45) {
    scale -= 0.05;
    el.style.fontSize = `${scale}em`;
  }
}

function render(): void {
  if (!st || !pack) return;
  const g = st.game;
  document.body.classList.toggle('night', g?.phase === 'night');
  const a = pack!.art;
  const scene = !g ? 'lobby' : g.phase === 'ended' ? `ended-${g.winner}` : g.phase === 'night' || g.phase === 'morning' ? g.phase : 'day';
  document.body.dataset.scene = scene;
  const backdrop = scene === 'lobby' ? a.lobby : scene === 'night' ? sceneArt('night') : scene === 'morning' ? sceneArt('morning') : scene === 'day' ? sceneArt('day') : g!.winner === 'spies' ? a.spiesWin : a.employeesWin;
  setBackdrop(artUrl(backdrop));
  // The panels make an entrance when the scene changes, and stay still on every redraw in between.
  markEntering(app, 'tv-stage', `${st.code}:${st.gameNo}:${pack.id}:${scene}:${g?.phase ?? ''}:${g?.day ?? ''}:${unveiled}`, 900);
  const m = pack!.music;
  // The story intro plays over the pack's main theme, before the night music takes over.
  if (st.intro) music(m.intro ?? m.lobby);
  // Once the credits have rolled, the end screen keeps their music instead of restarting the victory sting.
  else if (scene.startsWith('ended') && creditsGame === salt()) music(m.credits ?? m.lobby);
  else if (scene.startsWith('ended')) music(g!.winner === 'spies' ? m.spiesWin : m.employeesWin, false);
  else music(scene === 'lobby' ? m.lobby : scene === 'night' ? m.night : m.day);
  if (!g) {
    app.innerHTML = lobby();
  } else {
    if (g.phase !== 'ended') recapOpen = false;
    app.innerHTML = `${header()}<div class="stage">${phaseBody(g)}<div class="panel">${kpis(g)}${roster(g)}</div></div>${hostBar()}${recapOpen ? recap(g) : ''}`;
  }
  app.querySelectorAll<HTMLButtonElement>('[data-do]').forEach((b) => {
    b.onclick = () => {
      unlockAudio();
      const what = b.dataset.do!;
      if (!st!.game && !welcomed && what !== 'start' && what !== 'mute') {
        welcomed = true;
        void speak(nl('intro'), nl('howToJoin'));
      }
      // The host moving the game along cuts the narrator off; otherwise a sentence always finishes.
      if (what === 'start' || what === 'skip' || what === 'again' || what === 'rematch') hush();
      if (what === 'again' || what === 'rematch') (closeCinematic(), closeCredits());
      if (what === 'end') {
        // Ending a game is a two-press button, so a slip of the mouse cannot throw a game away.
        if (endTimer) clearTimeout(endTimer);
        if (!endArmed) {
          endArmed = true;
          endTimer = setTimeout(() => ((endArmed = false), render()), 4000);
          render();
          return;
        }
        endArmed = false;
        hush();
        closeCinematic();
        closeCredits();
        send({ t: 'rematch' });
        return;
      }
      if (what === 'recap') ((recapOpen = !recapOpen), (recapKey = `${Date.now()}`), render());
      else if (what === 'credits') (hush(), closeCinematic(), void rollCredits(st!.game!));
      else if (what === 'bots') send({ t: 'bots', count: 1 });
      else if (what === 'mute') (setMuted(!isMuted()), render());
      else if (what === 'freeView') send({ t: 'freeView', on: !st!.store?.freeView });
      else send({ t: what });
    };
  });
  app.querySelectorAll<HTMLButtonElement>('[data-kick]').forEach((b) => (b.onclick = () => send({ t: 'remove', id: b.dataset.kick })));
  app.querySelectorAll<HTMLButtonElement>('[data-pack]').forEach((b) => {
    b.onclick = () => {
      unlockAudio();
      if (b.dataset.locked) {
        shopOpen = b.dataset.locked;
        shopNote = '';
        shopWindow();
        return;
      }
      if (b.dataset.pack === pack!.id) return;
      announce = true;
      send({ t: 'pack', pack: b.dataset.pack });
    };
  });
  fit();
  fitRecap();
  glideBars(app);
  const sel = app.querySelector<HTMLSelectElement>('#reveal');
  if (sel) sel.onchange = () => send({ t: 'reveal', reveal: sel.value });
}

loadPackList().then((list) => {
  packs = list.packs;
  render();
});
loadStore().then((s) => {
  shop = s;
  render();
});

// Re-render each second so the timer ticks.
setInterval(() => {
  const t = app.querySelector('.timer');
  const left = secondsLeft(st, skew);
  if (t) {
    t.textContent = fmt(left);
    t.classList.toggle('urgent', isUrgent(left));
  }
  // Standoff: hand the floor to the next speaker when their time comes.
  const g = st?.game;
  const box = document.getElementById('standoff');
  if (g?.phase === 'tiebreak' && box) {
    const turn = standoffTurn(g);
    const key = String(turn.speaker);
    if (box.dataset.turn !== key) {
      if (box.dataset.turn !== undefined) {
        sting(turn.speaker === null ? 'alarm' : 'chime');
        // The narrator hands the floor to each speaker by character name, then calls the revote.
        if (turn.speaker === null) void speak(nl('tieRevote'));
        else if (turn.speaker >= 0) void speak(castSay('name', g, g.tiebreakIds[turn.speaker]), nl('floorGo'));
      }
      box.dataset.turn = key;
      box.innerHTML = standoffHtml(g);
      fit();
    } else {
      const c = document.getElementById('turnclock');
      if (c) c.textContent = fmt(turn.left);
    }
  }
  reminders();
}, 250);

/** Spoken reminders that depend on the clock; each is said once per phase. */
let reminded = '';
function reminders(): void {
  const g = st?.game;
  const left = secondsLeft(st, skew);
  if (!g || st?.intro || left === null || reminded === lastBeat) return;
  if (g.phase === 'night' && left <= 15 && left > 4 && g.progress.done < g.progress.total) {
    reminded = lastBeat;
    void speak(nl('nightNudge'));
  } else if (g.phase === 'discussion' && left <= 30 && left > 22 && g.discussionSeconds > 60) {
    reminded = lastBeat;
    void speak(nl('discussWarn'));
  }
}

/** Cosmetic dashboard tiles. Public facts only: never anything secret. */
function kpis(g: PublicView): string {
  const alive = g.players.filter((p) => p.alive).length;
  const trust = Math.max(3, 100 - g.day * 17 - (Math.abs(hash(st!.code + g.day)) % 9));
  const meetings = 3 + g.day * 4 + (Math.abs(hash(st!.code)) % 5);
  return `<div class="kpis">
    <div class="kpi-tile"><span>${esc(ui('kpiAlive'))}</span><b>${alive} / ${g.players.length}</b></div>
    <div class="kpi-tile down"><span>${esc(ui('kpiTrust'))}</span><b>${trust}%</b></div>
    <div class="kpi-tile"><span>${esc(ui('kpiCount'))}</span><b>${meetings}</b></div></div>`;
}

let lastBeat = '';
/** The welcome line plays once, on the host's first click (browsers block sound before a click). */
let welcomed = false;

/** Changes every game, so each game shuffles the narrator's lines and scenes differently. */
const salt = () => `${st?.code}:${st?.gameNo}`;

/** This game's pick of a narration line for today, plus the id of its recorded clip. */
function nl(key: string): Say {
  const list = narr[key] ?? [''];
  // The server deals each beat so nothing repeats across replays; the local shuffle is only a fallback.
  const dealt = st?.picks?.[key];
  const i = dealt !== undefined && dealt < list.length ? dealt : variant(key, list.length, salt(), (st?.game?.day ?? 1) - 1);
  return { text: clean(list[i] ?? ''), clip: `${key}-${i}` };
}

/** The art for a scene slot. A slot with several versions shows the one the server dealt for today. */
function sceneArt(slot: 'night' | 'morning' | 'day' | 'votedOut'): string {
  const v = pack!.art[slot];
  if (!Array.isArray(v)) return v;
  return v[(st?.picks?.[`art:${slot}`] ?? 0) % v.length];
}

/** True when the game on screen is a replay: the same lobby went straight into another game. */
const isReplay = () => (st?.replay?.streak ?? 0) > 0;
/** True when the replay cap is reached, so this game is the last before the room returns to the lobby. */
const isLastRound = () => !!st?.replay?.max && st.replay.streak >= st.replay.max;

const HEARD_KEY = 'mf-heard';
const HEARD_LIMIT = 40;
const noted = new Set<string>();
/**
 * Remembers on this TV which version of each beat was played, so the next room it opens can start
 * with lines and scenes it has not used lately. Sent to the server when a new room is created.
 */
function noteHeard(): void {
  if (!st) return;
  let heard: Record<string, number[]> | null = null;
  for (const [beat, v] of Object.entries(st.picks ?? {})) {
    const once = `${st.code}:${st.gameNo}:${st.game?.day ?? 0}:${st.pack}/${beat}`;
    if (noted.has(once)) continue;
    noted.add(once);
    heard ??= heardSoFar();
    const list = (heard[`${st.pack}/${beat}`] ??= []);
    if (list[list.length - 1] !== v) list.push(v);
    if (list.length > HEARD_LIMIT) list.splice(0, list.length - HEARD_LIMIT);
  }
  if (heard) {
    try {
      localStorage.setItem(HEARD_KEY, JSON.stringify(heard));
    } catch {
      /* Private browsing: variety still works inside the room, just not across rooms. */
    }
  }
}

function heardSoFar(): Record<string, number[]> {
  try {
    return JSON.parse(localStorage.getItem(HEARD_KEY) ?? '{}') as Record<string, number[]>;
  } catch {
    return {};
  }
}


const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Time to read a line on screen when the narrator is switched off. */
const readMs = (text: string) => Math.min(9000, 1500 + text.length * 45);

/**
 * Has the narrator say `lines` for the current story beat. With the narrator switched off, each line
 * still gets its moment on screen (its onStart runs and it is given time to be read).
 * Resolves true when the beat was told to the end and is still the current one.
 */
async function perform(lines: Say[]): Promise<boolean> {
  const at = lastBeat;
  // With the sound held back by the browser the lines are read on screen, like with the narrator off.
  if (!isMuted() && !audioBlocked()) {
    const told = await speak(...lines);
    if (told) return lastBeat === at;
    // Cut short: by a newer line (not finished), or because the host switched the narrator off.
    if (!isMuted()) return false;
    await sleep(1500);
    return lastBeat === at;
  }
  for (const l of lines) {
    if (lastBeat !== at) return false;
    l.onStart?.();
    await sleep(readMs(l.text));
  }
  return lastBeat === at;
}

/**
 * Tells a scene nobody acts in (the morning, the vote results), then closes its cinematic and tells
 * the server the scene is over so the game moves on without dead air.
 */
async function tell(g: PublicView, lines: Say[]): Promise<void> {
  const t0 = Date.now();
  const done = await perform(lines);
  if (!done) return;
  // Leave the last picture up for a moment, and never flash a scene past in under a few seconds.
  await sleep(Math.max(900, 5000 - (Date.now() - t0)));
  if (st?.game?.phase !== g.phase || st.game.day !== g.day) return;
  closeCinematic();
  send({ t: 'narrated', phase: g.phase, day: g.day });
}

/** Longest a cinematic stays up if nothing closes it sooner. */
const CINE_MAX = 60000;

/** True in the first game a room plays: the narrator explains each step in full. Later games get the short version. */
const firstGame = () => (st?.gameNo ?? 1) <= 1;

/** True when exactly one player is out: the moment to explain what ghosts can do. */
const firstGhost = (g: PublicView) => g.players.filter((p) => !p.alive).length === 1;

/** In the lobby: once there are enough players, the narrator tells the host to start. */
let readyCalled = false;
function lobbyCall(): void {
  if (!st || st.game) {
    readyCalled = false;
    return;
  }
  if (st.lobby.length < st.minPlayers) readyCalled = false;
  else if (!readyCalled && welcomed) {
    readyCalled = true;
    void speak(nl('lobbyReady'));
  }
}

/** Tells the server the intro of this game is over (told to the end, or skipped by the host). */
const introDone = (skipped: boolean) => send(skipped ? { t: 'skip' } : { t: 'narrated', phase: 'intro', day: st?.gameNo ?? 0 });

/**
 * Plays the animated story intro for a freshly dealt game: establishing shots while the narrator tells
 * this game's chapter, then the roll call of tonight's players, then the title card. Each narrator
 * line cues the next picture, so the film keeps time with the voice (or with reading speed when the
 * narrator is off). The server ends the intro when told, on Skip, or on its own clock at the latest.
 */
function presentIntro(): void {
  const cue = st!.story;
  const story = cue ? narr.stories?.[cue.story] : undefined;
  const chapter = story?.chapters[cue!.chapter];
  if (!cue || !story || !chapter?.lines.length) {
    introDone(false);
    return;
  }
  hush();
  closeCinematic();
  const shots = pack!.intro?.shots ?? [];
  const many = st!.lobby.some((p) => p.games > 0);
  const stage = openIntro({
    art: (name) => artUrl(name),
    shots,
    titleArt: pack!.art.title,
    kicker: ui('introKicker'),
    storyTitle: story.title,
    chapterLabel: ui('introChapter', { n: cue.chapter + 1 }),
    chapterTitle: chapter.title,
    gameLabel: gameLabel(),
    castTitle: ui('introCastTitle'),
    cast: (st!.game?.players ?? []).map((p) => {
      const seat = st!.lobby.find((s) => s.id === p.id);
      return { avatar: avatar(p.name, idx(p.id)), name: nameTag(p.name, idx(p.id)), tally: many && seat ? esc(ui('winsTag', { wins: seat.wins, games: seat.games })) : '' };
    }),
    brand: pack!.name,
    skipLabel: ui('introSkip'),
    onSkip: () => {
      hush();
      closeIntro();
      introDone(true);
    },
  });
  sting('night');
  const spoken: Say[] = chapter.lines.map((text, i) => ({ text: clean(text), clip: `story-${story.id}-${cue.chapter}-${i}` }));
  const n = spoken.length;
  // The last line lands on the title card and the one before it on the roll call; the rest play over
  // the establishing shots. Later chapters start on a different shot, so replays do not open alike.
  const lines: Say[] = spoken.map((l, i) => {
    const on = i === n - 1 ? () => (stage.title(), sting('stamp')) : i === n - 2 && n > 2 ? () => stage.cast() : () => stage.shot(cue.chapter + i);
    return { ...l, pause: i === n - 1 ? 900 : 380, onStart: () => (on(), stage.caption(l.text)) };
  });
  // From the second chapter on, the narrator first looks back at who won the last game, over the roll call and its standings.
  if (cue.after && cue.chapter > 0) {
    const back = nl(cue.after === 'spies' ? 'storyAfterSpies' : 'storyAfterEmployees');
    if (back.text) lines.splice(1, 0, { ...back, onStart: () => (stage.cast(), stage.caption(back.text)) });
  }
  stage.shot(cue.chapter);
  const at = lastBeat;
  // A breath on the opening shot and the story's title before the narrator starts.
  void sleep(1400)
    .then(() => (lastBeat === at ? perform(lines) : false))
    .then((done) => {
      if (done) introDone(false);
    });
}

/**
 * Rolls the end-of-game credits over the end screen: how the players with no night power answered
 * their joke questions, then the cast and the small print. The credits only decorate: Play again and
 * Back to the lobby are on them as buttons, Skip and Esc leave them, they end on their own clock, and
 * anything that moves the room on takes them down. Resolves true when they rolled to the end or were
 * skipped while this end screen is still up. Design: design/credits.md.
 */
function rollCredits(g: PublicView): Promise<boolean> {
  const cue = st?.credits;
  if (!cue?.answers.length || !pack || g.phase !== 'ended') return Promise.resolve(true);
  const at = lastBeat;
  const w = creditsWords(pack.credits);
  const r = st!.replay;
  const capped = r.max > 0 && r.streak >= r.max;
  const cards = g.players
    .map((p) => ({
      avatar: avatar(p.name, idx(p.id)),
      name: nameTag(p.name, idx(p.id)),
      role: p.role ? roles[p.role].name : '',
      faction: p.role ? roles[p.role].faction : '',
      answers: cue.answers.filter((a) => a.id === p.id).map((a) => ({ day: a.day, question: a.q !== null ? narr.survey?.[a.q] ?? '' : '', answer: a.answer })),
    }))
    .filter((c) => c.answers.length);
  closeCinematic();
  creditsGame = salt();
  return new Promise<boolean>((resolve) => {
    openCredits({
      art: artUrl(w.art || pack!.art.title),
      words: w,
      brand: pack!.name,
      cards,
      cast: g.players.map((p) => ({ name: esc(fullName(p.name, idx(p.id))), role: p.role ? roles[p.role].name : '', faction: p.role ? roles[p.role].faction : '' })),
      maxSeconds: cue.maxSeconds,
      actions: [
        capped
          ? { label: ui('toLobby'), primary: true, run: () => (hush(), send({ t: 'rematch' })) }
          : { label: ui('playAgain'), primary: true, run: () => (hush(), send({ t: 'again' })) },
      ],
      onDone: () => {
        render();
        resolve(lastBeat === at);
      },
    });
    // The music changes to the credits theme, and the narrator introduces them over the title card.
    render();
    const line = nl('credits');
    if (line.text) void speak(line);
  });
}

/** Plays the cinematic and narration for each new story beat. */
function present(): void {
  const g = st?.game;
  // The server says when the intro is over; whatever happened on this screen, it comes down then.
  if (!st?.intro && introOpen()) closeIntro();
  // The credits belong to the end screen; a new game or the lobby takes them down.
  if (g?.phase !== 'ended' && creditsOpen()) closeCredits();
  if (!g || !pack) return;
  const a = pack.art;
  const beat = st!.intro ? `${st!.code}:${st!.gameNo}:intro` : `${st!.code}:${st!.gameNo}:${g.phase}:${g.day}:${g.tiebreakIds.join(',')}`;
  if (beat === lastBeat) return;
  lastBeat = beat;
  welcomed = true;
  if (st!.intro) {
    presentIntro();
    return;
  }
  /** Closes the cinematic when the narrator moves from the story line to the instructions. */
  const thenClose = (l: Say): Say => ({ ...l, onStart: () => closeCinematic() });
  switch (g.phase) {
    case 'night': {
      const l = nl(g.day === 1 ? 'orientation' : 'night');
      // A replay opens with the narrator acknowledging it, then the usual first-night line.
      // A game that opened with a story chapter has already been told so there.
      const again = g.day === 1 && isReplay() && !st!.story ? nl(isLastRound() ? 'lastRound' : 'replay') : null;
      const kicker = again ? `${ui(isLastRound() ? 'lastRoundKicker' : 'replayKicker')} · ${gameLabel().toUpperCase()}` : ui('nightKicker', { day: g.day });
      cinematic(`<div class="spot"></div><div class="slide"><div class="kicker"><span class="printer"></span>${esc(kicker)}</div><div class="title">Night ${g.day}</div>${again ? `<p class="sub">${esc(again.text)}</p>` : ''}<p class="sub">${esc(l.text)}</p></div>`, CINE_MAX, 'night', sceneArt('night'));
      sting('night');
      // The morning and the day are next: fetch their pictures while the table is busy with the night.
      preloadAll([sceneArt('morning'), sceneArt('day'), sceneArt('votedOut')].map(cineArtUrl));
      // Story first, then what to do. The first night of a room's first game explains it in full.
      const how: Say[] = g.day === 1 && firstGame() ? [nl('roles'), nl('nightHow')] : [nl('nightGo')];
      how[0] = thenClose(how[0]);
      void perform([...(again ? [again] : []), l, ...how]).then((done) => done && closeCinematic());
      break;
    }
    case 'morning': {
      const m = g.morning;
      const kicker = esc(ui('morningKicker', { day: g.day }));
      const lines: Say[] = [];
      const notes: string[] = [];
      const extra: Say[] = [];
      if (m?.outage) {
        extra.push(nl('outage'));
        notes.push(esc(extra[extra.length - 1].text));
      }
      if (m?.silenced) {
        extra.push(nl('silenced'), castSay('name', g, m.silenced));
        notes.push(uiHtml('silencedNote', { name: full(g, m.silenced) }));
      }
      // Pack rule: somebody was brought back in the night (only packs with a `revived` line use it).
      if (m?.revived && narr.revived) {
        extra.push(nl('revived'), castSay('name', g, m.revived));
        notes.push(uiHtml('revivedNote', { name: full(g, m.revived) }));
      }
      const notesHtml = notes.length ? `<p class="sub reveal">${notes.join('<br>')}</p>` : '';
      if (m?.offboarded) {
        const p = g.players.find((x) => x.id === m.offboarded)!;
        const say = nl('offboarded');
        const rev = wasText(p.revealedRole, p.revealedFaction);
        // The victim's own scene loads while the narrator builds the suspense.
        void preload(cineArtUrl(deathArt(g, p.id)));
        // The story line builds suspense over the morning scene; the name line reveals the victim.
        cinematic(`<div class="slide suspense"><div class="kicker">${kicker}</div><div class="title">${esc(ui('suspenseKilled'))}</div><p class="sub">${esc(say.text)}</p></div>`, CINE_MAX, 'morning', sceneArt('morning'));
        const named = castSay('killed', g, p.id);
        named.onStart = () => {
          cinematic(`<div class="kicker">${kicker}</div><div class="victim">${avatar(p.name, idx(p.id))}<div class="nm">${tag(g, p.id)}</div><div class="stamp red">${esc(ui('stampKilled'))}</div></div>
          <p class="sub reveal" style="animation-delay:.6s">${esc(named.text)}<br>${rev}</p>${notesHtml}`, CINE_MAX, 'morning death', deathArt(g, p.id));
          setTimeout(() => sting('stamp'), 500);
        };
        lines.push({ ...say, pause: 500 }, named);
        const r = revealSay(p.revealedRole, p.revealedFaction);
        if (r) lines.push(r);
        if (firstGhost(g)) lines.push(nl('ghostHow'));
      } else {
        const saved = !!m?.protectedSave;
        const first = isFirstMorning(g);
        const say = nl(saved ? 'saved' : first ? 'firstMorning' : 'quiet');
        const title = ui(saved ? 'savedTitle' : first ? 'firstMorningTitle' : 'quietTitle');
        const stamp = saved ? `<div class="stamp green below">${esc(ui('stampSaved'))}</div>` : `<div class="stamp amber below">${esc(ui(first ? 'stampFirstMorning' : 'stampQuiet'))}</div>`;
        cinematic(`<div class="kicker">${kicker}</div><div class="victim"><div class="nm">${esc(title)}</div>${stamp}</div><p class="sub reveal">${esc(say.text)}</p>${notesHtml}`, CINE_MAX, 'morning', sceneArt('morning'));
        setTimeout(() => sting(saved ? 'stamp' : 'chime'), 1400);
        lines.push(say);
      }
      void tell(g, [...lines, ...extra]);
      break;
    }
    case 'discussion': {
      sting('whoosh');
      closeCinematic();
      void perform([nl('discussion'), nl(g.day === 1 && firstGame() ? 'discussHow' : 'discussGo')]);
      break;
    }
    case 'vote': {
      sting('alarm');
      preloadAll([sceneArt('votedOut'), a.spiesWin, a.employeesWin].map(cineArtUrl));
      const l = nl('vote');
      cinematic(`<div class="slide"><div class="kicker">${esc(ui('voteKicker'))}</div><div class="title">${esc(ui('voteCineTitle'))}</div><p class="sub">${esc(l.text)}</p></div>`, 9000, '', sceneArt('day'));
      const lines = g.day === 1 && firstGame() ? [l, thenClose(nl('voteHow'))] : [l];
      void perform(lines).then((done) => done && closeCinematic());
      break;
    }
    case 'tiebreak': {
      const l = nl('tie');
      cinematic(`<div class="slide"><div class="kicker">${esc(ui('tieKicker'))}</div><div class="title ${g.tiebreakIds.length > 3 ? 'crowd' : g.tiebreakIds.length > 2 ? 'many' : ''}">${g.tiebreakIds.map((id) => full(g, id)).join(' vs ')}</div><p class="sub">${esc(l.text)}</p></div>`, (st!.standoff.intro || 6) * 1000, '', sceneArt('day'));
      sting('alarm');
      void perform([l]);
      break;
    }
    case 'results': {
      const v = g.lastVote;
      if (!v) break;
      const out = v.eliminated ? g.players.find((p) => p.id === v.eliminated)! : null;
      const leak = v.leaks[0];
      const kicker = `<div class="kicker">${esc(ui('resultsKicker'))}</div>`;
      // The count goes on the verdict card itself: the results panel underneath is only on screen for a moment.
      const count = `<div class="cine-tally">${tallyBars(g, v.totals, v.abstains, v.eliminated, TALLY_CARD_ROWS)}</div>`;
      const lines: Say[] = [];
      if (out) {
        const head = nl(v.seekerWin ? 'seeker' : 'fired');
        const rev = v.revealed ? wasText(v.revealed.role, v.revealed.faction) : '';
        const named = castSay('out', g, out.id);
        const card = () => {
          cinematic(`${kicker}<div class="victim">${avatar(out.name, idx(out.id))}<div class="nm">${tag(g, out.id)}</div><div class="stamp ${v.seekerWin ? 'amber' : 'red'}">${esc(ui(v.seekerWin ? 'stampSeeker' : 'stampVotedOut'))}</div></div><p class="sub reveal" style="animation-delay:.6s">${esc(v.seekerWin ? head.text : named.text)}<br>${rev}</p>${count}`, CINE_MAX, '', sceneArt('votedOut'));
          setTimeout(() => sting('stamp'), 500);
        };
        named.onStart = card;
        if (v.seekerWin) {
          // The wildcard's line only makes sense once everyone knows who was voted out: name first.
          lines.push(named, head);
        } else {
          cinematic(`<div class="slide suspense">${kicker}<div class="title">${esc(ui('suspenseVote'))}</div><p class="sub">${esc(head.text)}</p></div>`, CINE_MAX, '', sceneArt('day'));
          lines.push({ ...head, pause: 500 }, named);
          const r = v.revealed ? revealSay(v.revealed.role, v.revealed.faction) : null;
          if (r) lines.push(r);
          if (firstGhost(g)) lines.push(nl('ghostHow'));
        }
      } else {
        const head = nl(v.noElimination === 'second_tie' ? 'secondTie' : 'tooFew');
        cinematic(`${kicker}<div class="victim"><div class="nm">${esc(ui('nobodyOutTitle'))}</div><div class="stamp amber below">${esc(ui('stampNobodyOut'))}</div></div><p class="sub reveal">${esc(head.text)}</p>${count}`, CINE_MAX, '', sceneArt('day'));
        setTimeout(() => sting('stamp'), 1400);
        lines.push(head);
      }
      if (leak) {
        // The leaked ballot gets its own card: first the tease, then who voted, then for whom.
        const l = nl('leak');
        const label = `<div class="kicker">${esc(ui('leakLabel'))}</div>`;
        const from = castSay('leakFrom', g, leak.voter);
        const target = leak.target ? castSay('name', g, leak.target) : nl('leakAbstain');
        const ballot = (shown: boolean) =>
          cinematic(`${label}<div class="ballot">${shown ? uiHtml('leakVoted', { voter: full(g, leak.voter), target: leak.target ? full(g, leak.target) : esc(ui('abstained')) }) : `${full(g, leak.voter)}...`}<div class="stamp amber" style="font-size:.9em">${esc(ui('stampLeaked'))}</div></div><p class="sub reveal" style="animation-delay:.3s">${esc(l.text)}</p>`, CINE_MAX, '', sceneArt('day'));
        lines.push(
          { ...l, onStart: () => cinematic(`<div class="slide suspense">${label}<p class="sub">${esc(l.text)}</p></div>`, CINE_MAX, '', sceneArt('day')) },
          { ...from, pause: 700, onStart: () => ballot(false) },
          { ...target, onStart: () => (ballot(true), setTimeout(() => sting('stamp'), 300)) },
        );
      }
      void tell(g, lines);
      break;
    }
    case 'ended': {
      const spy = g.winner === 'spies';
      const l = nl(spy ? 'spyWin' : 'employeeWin');
      cinematic(`<div class="kicker">${esc(ui(spy ? 'spiesWinKicker' : 'employeesWinKicker'))}</div><div class="title">${esc(ui(spy ? 'spiesWinTitle' : 'employeesWinTitle'))}</div><p class="sub">${esc(l.text)}</p>`, 16000, spy ? 'spywin' : 'empwin', spy ? a.spiesWin : a.employeesWin);
      // A pack with its own victory music skips the synth stinger.
      if (spy && !pack.music.spiesWin) sting('glitch');
      if (!spy && !pack.music.employeesWin) sting('fanfare');
      if (!spy) confetti();
      // After the ending, the narrator points at the Play again button (or sends everyone to the lobby).
      const r = st!.replay;
      const capped = r.max > 0 && r.streak >= r.max;
      const at = lastBeat;
      const call = nl(capped ? 'capReached' : 'again');
      if (!st!.credits?.answers.length) {
        void perform([l, thenClose(call)]).then((done) => done && closeCinematic());
        break;
      }
      // The verdict, then the credits, then the narrator points at Play again on the end screen underneath.
      void perform([{ ...l, pause: 1200 }])
        .then((done) => (done ? rollCredits(g) : false))
        .then((rolled) => {
          if (rolled && lastBeat === at) void speak(call);
        });
      break;
    }
  }
}
