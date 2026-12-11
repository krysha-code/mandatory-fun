/** TV / host screen. Shows only public information. Share this tab on a call for remote play. */
import qrcode from 'qrcode-generator';
import { applyPack, artUrl, avatar, clean, connect, esc, faceOf, factionLabel, fmt, hash, loadPack, loadPackList, secondsLeft, ui, uiHtml, variant, type Narration, type Pack, type RoleInfo, type ServerState } from './common.ts';
import type { PublicView } from '../engine/views.ts';
import type { Role } from '../engine/types.ts';
import { cinematic, confetti, isMuted, music, setAudioPack, setMuted, speak, sting, unlockAudio, type Say } from './fx.ts';

const app = document.getElementById('app')!;
let st: ServerState | null = null;
let skew = 0;
let lanJoinUrl: string | null = null;
let pack: Pack | null = null;
let packs: Pack[] = [];
let roles: Record<Role, RoleInfo>;
let narr: Narration;
let err = '';
/** Set when the host picks a pack, so its narrator introduces it once it has loaded. */
let announce = false;
/** The end-of-game story overlay is open. */
let recapOpen = false;

const saved = JSON.parse(sessionStorage.getItem('mf-host') ?? 'null') as { code: string; hostToken: string } | null;

const send = connect(
  (s) => s({ t: 'host', code: saved?.code, hostToken: saved?.hostToken, recent: heardSoFar() }),
  (m) => {
    if (m.t === 'hosted') {
      sessionStorage.setItem('mf-host', JSON.stringify({ code: m.code, hostToken: m.hostToken }));
      lanJoinUrl = m.lanJoinUrl;
    }
    if (m.t === 'state') {
      st = m;
      noteHeard();
      skew = m.serverNow - Date.now();
      err = '';
      void usePack(m.pack).then(() => {
        render();
        present();
      });
    }
    if (m.t === 'error') {
      err = m.message;
      render();
    }
  },
);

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
  if (announce && !st.game) {
    announce = false;
    welcomed = true;
    void speak(nl('intro'));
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

function header(): string {
  const left = secondsLeft(st, skew);
  return `<header>
    <div class="brand"><span class="mf">MANDATORY FUN</span><span class="ch">${esc(pack!.name.toUpperCase())}</span>${st!.game && gameLabel() ? `<span class="game-no">${esc(gameLabel().toUpperCase())}</span>` : ''}</div>
    <div class="code"><span class="muted">Join at ${esc(joinUrl())}</span><b>${esc(st!.code)}</b>
    ${st!.game && st!.game.phase !== 'ended' && left !== null ? `<div class="timer">${fmt(left)}</div>` : ''}</div>
  </header>`;
}

/** Roster layout class: the grid never needs more than three rows, so it always fits the TV. */
const density = (n: number) => (n > 9 ? 'dense d4' : n > 6 ? 'dense' : '');

function roster(g: PublicView): string {
  return `<div class="grid ${density(g.players.length)}">${g.players
    .map((p) => {
      const tags = [
        p.sworn ? `<span class="tag sworn">${esc(ui('swornTag', { role: roles[p.sworn].name }))}</span>` : '',
        g.silenced === p.id && p.alive ? `<span class="tag nda">${esc(ui('silencedTag'))}</span>` : '',
        p.revealedFaction && g.phase !== 'ended' ? `<span class="tag ${p.revealedFaction}">${esc(p.revealedRole ? roles[p.revealedRole].name : factionLabel(p.revealedFaction))}</span>` : '',
        !p.alive && !p.revealedFaction ? '<span class="tag">Ghost</span>' : '',
        g.phase === 'ended' && p.role ? `<span class="tag ${roles[p.role].faction}">${esc(roles[p.role].name)}</span>` : '',
        g.phase === 'ended' ? winsTag(p.id) : '',
        (g.phase === 'vote' || g.phase === 'tiebreak') && p.hasVoted ? '<span class="tag">Voted</span>' : '',
      ].join(' ');
      return `<div class="card ${p.alive ? '' : 'dead'}">${avatar(p.name, idx(p.id))}<div><div class="nm">${esc(p.name)}</div>${tags}</div></div>`;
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
    parts.push(`<button class="ghost" data-do="bots">Add test bot</button>`);
    parts.push(`<button class="primary" data-do="start" ${st!.lobby.length < st!.minPlayers ? 'disabled' : ''}>Start game (${st!.lobby.length}/${st!.minPlayers}+)</button>`);
  } else if (g.phase === 'ended') {
    // Play again deals new roles to the same lobby. Once the replay cap is reached, only the lobby is offered.
    const r = st!.replay;
    const capped = r.max > 0 && r.streak >= r.max;
    if (!capped) parts.push(`<button class="primary" data-do="again">${esc(ui('playAgain'))}${r.max ? ` <small>${esc(ui('gameOf', { n: r.streak + 2, max: r.max + 1 }))}</small>` : ''}</button>`);
    parts.push(`<button class="${capped ? 'primary' : 'ghost'}" data-do="rematch">${esc(ui('toLobby'))}</button>`);
    parts.push(`<button data-do="recap">${esc(ui('recapButton'))}</button>`);
  } else {
    parts.push(`<button class="ghost" data-do="skip">${g.phase === 'discussion' ? 'Skip to vote' : 'Skip phase'}</button>`);
  }
  parts.push(`<button class="ghost" data-do="mute">${isMuted() ? 'Narrator: off' : 'Narrator: on'}</button>`);
  return `<div class="host-bar">${parts.join('')}${err ? `<span class="tag nda">${esc(err)}</span>` : ''}</div>`;
}

function lobby(): string {
  return `${header()}
  <div class="stage">
    <div class="panel hero"><img class="keyart" src="${artUrl(pack!.art.title)}" alt="" onerror="this.remove()"><h2>${esc(ui('lobbyTitle'))}</h2>
      <p class="narr">${esc(nl('intro').text)}</p>
      ${packPicker()}
      <div class="joinrow"><div class="qr">${joinQr()}</div>
      <p class="muted"><b>${esc(ui('qrHelp'))}</b><br>Or open <b>${esc(joinUrl())}</b> and enter code <b>${esc(st!.code)}</b>. ${st!.minPlayers} to ${st!.maxPlayers} players. Playing remotely? Share this screen on your call.</p></div>
    </div>
    <div class="panel"><h3>${esc(ui('lobbyCount', { n: st!.lobby.length, max: st!.maxPlayers }))}</h3>
      <div class="grid ${density(st!.lobby.length)}">${st!.lobby.map((p, i) => `<div class="card">${avatar(p.name, i)}<div class="nm">${esc(p.name)}${p.bot ? ' <span class="tag">bot</span>' : ''}${!p.connected ? ' <span class="tag">away</span>' : ''} ${winsTag(p.id)}</div></div>`).join('')}</div>
    </div>
  </div>${hostBar()}`;
}

/** Lobby control: which story tonight's game tells. Same rules in every pack. */
function packPicker(): string {
  if (packs.length < 2) return '';
  return `<div class="packs">${packs
    .map(
      (p) => `<button class="pack ${p.id === pack!.id ? 'picked' : ''}" data-pack="${esc(p.id)}" style="background-image:linear-gradient(90deg, rgba(0,0,0,.82) 35%, rgba(0,0,0,.35)), url(${artUrl(p.art.title, p)})">
        <b>${esc(p.name)}</b><span>${esc(p.tagline)}</span>${p.id === pack!.id ? '<i>Playing</i>' : '<i>Switch</i>'}</button>`,
    )
    .join('')}</div>`;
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
        <p class="muted">Everyone: look at your phone and do your task. Every phone has one, so nobody can tell who has a power.</p>
        <div class="bar"><i style="width:${(100 * g.progress.done) / Math.max(1, g.progress.total)}%"></i></div>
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
        <div class="bar"><i style="width:${(100 * g.progress.done) / Math.max(1, g.progress.total)}%"></i></div>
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

/** Whose turn it is to speak in a standoff (null once it is time to revote), and the seconds left in that turn. */
function standoffTurn(g: PublicView): { speaker: number | null; left: number } {
  const total = st!.standoff.speech * g.tiebreakIds.length + st!.standoff.vote;
  const left = secondsLeft(st, skew) ?? 0;
  const elapsed = Math.max(0, total - left);
  const i = Math.floor(elapsed / st!.standoff.speech);
  if (i >= g.tiebreakIds.length) return { speaker: null, left };
  return { speaker: i, left: Math.max(0, st!.standoff.speech * (i + 1) - elapsed) };
}

/** The standoff as a turn-by-turn display: who has the floor, their own countdown, who is next. */
function standoffHtml(g: PublicView): string {
  const turn = standoffTurn(g);
  const cards = g.tiebreakIds
    .map((id, i) => `<div class="speaker ${turn.speaker === i ? 'on' : turn.speaker === null || i < turn.speaker ? 'done' : ''}">${avatar(nameOf(g, id), idx(id))}<div class="nm">${esc(nameOf(g, id))}</div></div>`)
    .join('<div class="vs">vs</div>');
  const next = turn.speaker !== null && turn.speaker + 1 < g.tiebreakIds.length ? `<span class="muted">${esc(ui('tieNext', { name: nameOf(g, g.tiebreakIds[turn.speaker + 1]) }))}</span>` : '';
  const head = turn.speaker === null
    ? `<div class="floor vote"><b>${esc(ui('tieVoteNow'))}</b><span class="clock" id="turnclock">${fmt(turn.left)}</span></div>`
    : `<div class="floor"><b>${uiHtml('tieSpeaking', { name: esc(nameOf(g, g.tiebreakIds[turn.speaker])) })}</b><span class="clock" id="turnclock">${fmt(turn.left)}</span>${next}</div>`;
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
    out.push(`<p class="narr">${uiHtml('killedLine', { name: esc(p.name) })} ${esc(nl('offboarded').text)}</p>`);
    if (p.revealedFaction) out.push(`<p>${wasText(p.revealedRole, p.revealedFaction)}</p>`);
  } else if (m.protectedSave) out.push(`<p class="narr">${esc(nl('saved').text)}</p>`);
  else out.push(`<p class="narr">${esc(nl(isFirstMorning(g) ? 'firstMorning' : 'quiet').text)}</p>`);
  if (m.outage) out.push(`<p class="narr">${esc(nl('outage').text)}</p>`);
  if (m.silenced) out.push(`<p class="narr">${uiHtml('silencedLine', { name: esc(nameOf(g, m.silenced)) })} ${esc(nl('silenced').text)}</p>`);
  return out.join('');
}

function results(g: PublicView): string {
  const v = g.lastVote;
  if (!v) return '';
  const out = v.eliminated ? g.players.find((p) => p.id === v.eliminated)! : null;
  let head = '';
  if (out && v.seekerWin) head = nl('seeker').text;
  else if (out) head = nl('fired').text;
  else head = nl(v.noElimination === 'second_tie' ? 'secondTie' : 'tooFew').text;
  const row = (tot: Record<string, number>, abstains: number) =>
    `${Object.entries(tot).sort((a, b) => b[1] - a[1]).map(([id, n]) => `${esc(nameOf(g, id))}: <b>${n}</b>`).join(' &nbsp; ')}${abstains ? ` &nbsp; Abstain: ${abstains}` : ''}`;
  const tallies = v.firstRound
    ? `<p><span class="muted">${esc(ui('firstVoteLabel'))}:</span> ${row(v.firstRound.totals, v.firstRound.abstains)}</p><p><span class="muted">${esc(ui('revoteLabel'))}:</span> ${row(v.totals, v.abstains)}</p>`
    : `<p>${row(v.totals, v.abstains)}</p>`;
  const reveal = out && v.revealed ? `<p>${wasText(v.revealed.role, v.revealed.faction)}</p>` : '';
  const leaks = v.leaks
    .map((b) => `<div class="leak"><b>${esc(ui('leakLabel'))}:</b> ${esc(nameOf(g, b.voter))} voted for ${esc(b.target ? nameOf(g, b.target) : 'Abstain')}. <span class="muted">${esc(nl('leak').text)}</span></div>`)
    .join('');
  return `<div class="panel ${out ? 'death' : ''}"><h2>${esc(ui('resultsTitle'))}</h2><p class="narr">${out ? `${uiHtml('votedOutLine', { name: esc(out.name) })} ` : ''}${esc(head)}</p>${reveal}
    ${tallies}${leaks}</div>`;
}

function ended(g: PublicView): string {
  const spyWin = g.winner === 'spies';
  return `<div class="panel death"><div class="big" style="color:${spyWin ? 'var(--red)' : 'var(--blue)'}">${esc(ui(spyWin ? 'spiesWin' : 'employeesWin'))}</div>
    <p class="narr">${esc(nl(spyWin ? 'spyWin' : 'employeeWin').text)}</p>
    <h3>Awards</h3><div class="awards">${(g.awards ?? []).map((a) => `<div class="award"><b>${esc(a.title)}</b><span class="who">${esc(a.name)}</span><span class="muted">${esc(a.why)}</span></div>`).join('')}</div>${replayNotes()}</div>`;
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
  return `<div class="recap"><div class="recap-head"><h2>${esc(ui('recapTitle'))}</h2><button class="primary" data-do="recap">${esc(ui('recapClose'))}</button></div><div class="recap-cast">${cast}</div><div class="recap-days" id="recapdays">${cols}</div></div>`;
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
  document.body.style.setProperty('--scene', `url(${artUrl(backdrop)})`);
  const m = pack!.music;
  if (scene.startsWith('ended')) music(g!.winner === 'spies' ? m.spiesWin : m.employeesWin, false);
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
        void speak(nl('intro'));
      }
      if (what === 'recap') ((recapOpen = !recapOpen), render());
      else if (what === 'bots') send({ t: 'bots', count: 1 });
      else if (what === 'mute') (setMuted(!isMuted()), render());
      else send({ t: what });
    };
  });
  app.querySelectorAll<HTMLButtonElement>('[data-pack]').forEach((b) => {
    b.onclick = () => {
      unlockAudio();
      if (b.dataset.pack === pack!.id) return;
      announce = true;
      send({ t: 'pack', pack: b.dataset.pack });
    };
  });
  fit();
  fitRecap();
  const sel = app.querySelector<HTMLSelectElement>('#reveal');
  if (sel) sel.onchange = () => send({ t: 'reveal', reveal: sel.value });
}

loadPackList().then((list) => {
  packs = list.packs;
  render();
});

// Re-render each second so the timer ticks.
setInterval(() => {
  const t = app.querySelector('.timer');
  const left = secondsLeft(st, skew);
  if (t) {
    t.textContent = fmt(left);
    t.classList.toggle('urgent', left !== null && left <= 10 && st?.game?.phase !== 'night');
  }
  // Standoff: hand the floor to the next speaker when their time comes.
  const g = st?.game;
  const box = document.getElementById('standoff');
  if (g?.phase === 'tiebreak' && box) {
    const turn = standoffTurn(g);
    const key = String(turn.speaker);
    if (box.dataset.turn !== key) {
      if (box.dataset.turn !== undefined) sting(turn.speaker === null ? 'alarm' : 'chime');
      box.dataset.turn = key;
      box.innerHTML = standoffHtml(g);
    } else {
      const c = document.getElementById('turnclock');
      if (c) c.textContent = fmt(turn.left);
    }
  }
}, 250);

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


/** Plays the cinematic and narration for each new story beat. */
function present(): void {
  const g = st?.game;
  if (!g || !pack) return;
  const a = pack.art;
  const beat = `${st!.code}:${g.phase}:${g.day}:${g.tiebreakIds.join(',')}`;
  if (beat === lastBeat) return;
  lastBeat = beat;
  const name = (id: string | null | undefined) => esc(nameOf(g, id));
  switch (g.phase) {
    case 'night': {
      const l = nl(g.day === 1 ? 'orientation' : 'night');
      // A replay opens with the narrator acknowledging it, then the usual first-night line.
      const again = g.day === 1 && isReplay() ? nl(isLastRound() ? 'lastRound' : 'replay') : null;
      const kicker = again ? `${ui(isLastRound() ? 'lastRoundKicker' : 'replayKicker')} · ${gameLabel().toUpperCase()}` : ui('nightKicker', { day: g.day });
      cinematic(`<div class="spot"></div><div class="slide"><div class="kicker"><span class="printer"></span>${esc(kicker)}</div><div class="title">Night ${g.day}</div>${again ? `<p class="sub">${esc(again.text)}</p>` : ''}<p class="sub">${esc(l.text)}</p></div>`, again ? 17000 : 8000, 'night', sceneArt('night'));
      sting('night');
      if (again) void speak(again, l);
      else void speak(l);
      break;
    }
    case 'morning': {
      const m = g.morning;
      let html = '';
      let art = sceneArt('morning');
      let say: Say;
      const kicker = esc(ui('morningKicker', { day: g.day }));
      if (m?.offboarded) {
        const p = g.players.find((x) => x.id === m.offboarded)!;
        say = nl('offboarded');
        art = deathArt(g, p.id);
        const rev = wasText(p.revealedRole, p.revealedFaction);
        html = `<div class="kicker">${kicker}</div><div class="victim">${avatar(p.name, idx(p.id))}<div class="nm">${esc(p.name)}</div><div class="stamp red">${esc(ui('stampKilled'))}</div></div>
          <p class="sub reveal">${esc(say.text)}<br>${rev}</p>`;
        setTimeout(() => sting('stamp'), 1400);
      } else if (m?.protectedSave) {
        say = nl('saved');
        html = `<div class="kicker">${kicker}</div><div class="victim"><div class="nm">${esc(ui('savedTitle'))}</div><div class="stamp green below">${esc(ui('stampSaved'))}</div></div><p class="sub reveal">${esc(say.text)}</p>`;
        setTimeout(() => sting('stamp'), 1400);
      } else {
        const first = isFirstMorning(g);
        say = nl(first ? 'firstMorning' : 'quiet');
        html = `<div class="kicker">${kicker}</div><div class="victim"><div class="nm">${esc(ui(first ? 'firstMorningTitle' : 'quietTitle'))}</div><div class="stamp amber below">${esc(ui(first ? 'stampFirstMorning' : 'stampQuiet'))}</div></div><p class="sub reveal">${esc(say.text)}</p>`;
        setTimeout(() => sting('chime'), 1400);
      }
      const extra: Say[] = [];
      const notes: string[] = [];
      if (m?.outage) {
        extra.push(nl('outage'));
        notes.push(esc(extra[extra.length - 1].text));
      }
      if (m?.silenced) {
        extra.push(nl('silenced'));
        notes.push(uiHtml('silencedNote', { name: name(m.silenced) }));
      }
      if (notes.length) html += `<p class="sub reveal">${notes.join('<br>')}</p>`;
      cinematic(html, extra.length ? 18000 : isFirstMorning(g) ? 15000 : 11000, m?.offboarded ? 'morning death' : 'morning', art);
      void speak(say, ...extra);
      break;
    }
    case 'discussion': {
      sting('whoosh');
      void speak(nl('discussion'));
      break;
    }
    case 'vote': {
      sting('alarm');
      const l = nl('vote');
      cinematic(`<div class="slide"><div class="kicker">${esc(ui('voteKicker'))}</div><div class="title">${esc(ui('voteCineTitle'))}</div><p class="sub">${esc(l.text)}</p></div>`, 5000, '', sceneArt('day'));
      void speak(l);
      break;
    }
    case 'tiebreak': {
      const l = nl('tie');
      cinematic(`<div class="slide"><div class="kicker">${esc(ui('tieKicker'))}</div><div class="title">${g.tiebreakIds.map((id) => name(id)).join(' vs ')}</div><p class="sub">${esc(l.text)}</p></div>`, 6000, '', sceneArt('day'));
      sting('alarm');
      void speak(l);
      break;
    }
    case 'results': {
      const v = g.lastVote;
      if (!v) break;
      const out = v.eliminated ? g.players.find((p) => p.id === v.eliminated)! : null;
      const leak = v.leaks[0];
      let head: Say;
      let card: string;
      if (out) {
        head = nl(v.seekerWin ? 'seeker' : 'fired');
        const rev = v.revealed ? wasText(v.revealed.role, v.revealed.faction) : '';
        card = `<div class="kicker">${esc(ui('resultsKicker'))}</div><div class="victim">${avatar(out.name, idx(out.id))}<div class="nm">${esc(out.name)}</div><div class="stamp ${v.seekerWin ? 'amber' : 'red'}">${esc(ui(v.seekerWin ? 'stampSeeker' : 'stampVotedOut'))}</div></div><p class="sub reveal">${esc(head.text)}<br>${rev}</p>`;
      } else {
        head = nl(v.noElimination === 'second_tie' ? 'secondTie' : 'tooFew');
        card = `<div class="kicker">${esc(ui('resultsKicker'))}</div><div class="victim"><div class="nm">${esc(ui('nobodyOutTitle'))}</div><div class="stamp amber below">${esc(ui('stampNobodyOut'))}</div></div><p class="sub reveal">${esc(head.text)}</p>`;
      }
      cinematic(card, leak ? 30000 : 8000, '', out ? sceneArt('votedOut') : sceneArt('day'));
      setTimeout(() => sting('stamp'), 1400);
      const at = lastBeat;
      // The leak reveal waits for the verdict line to finish, so the two never talk over each other.
      void speak(head).then(() => {
        if (!leak || lastBeat !== at) return;
        const l = nl('leak');
        cinematic(`<div class="kicker">${esc(ui('leakLabel'))}</div><div class="ballot">${name(leak.voter)} voted for ${leak.target ? name(leak.target) : 'Abstain'}<div class="stamp amber" style="font-size:.9em">${esc(ui('stampLeaked'))}</div></div><p class="sub reveal" style="animation-delay:1s">${esc(l.text)}</p>`, 8000, '', sceneArt('day'));
        setTimeout(() => sting('stamp'), 1400);
        void speak(l);
      });
      break;
    }
    case 'ended': {
      const spy = g.winner === 'spies';
      const l = nl(spy ? 'spyWin' : 'employeeWin');
      cinematic(`<div class="kicker">${esc(ui(spy ? 'spiesWinKicker' : 'employeesWinKicker'))}</div><div class="title">${esc(ui(spy ? 'spiesWinTitle' : 'employeesWinTitle'))}</div><p class="sub">${esc(l.text)}</p>`, 10000, spy ? 'spywin' : 'empwin', spy ? a.spiesWin : a.employeesWin);
      // A pack with its own victory music skips the synth stinger.
      if (spy && !pack.music.spiesWin) sting('glitch');
      if (!spy && !pack.music.employeesWin) sting('fanfare');
      if (!spy) confetti();
      void speak(l);
      break;
    }
  }
}
