/** TV / host screen. Shows only public information. Share this tab on a call for remote play. */
import { avatar, connect, esc, fmt, FACTION_LABEL, hash, line, loadData, secondsLeft, type Narration, type RoleInfo, type ServerState } from './common.ts';
import type { PublicView } from '../engine/views.ts';
import type { Role } from '../engine/types.ts';
import { cinematic, confetti, isMuted, setMuted, speak, sting, unlockAudio, type Say } from './fx.ts';

const app = document.getElementById('app')!;
let st: ServerState | null = null;
let skew = 0;
let lanJoinUrl: string | null = null;
let roles: Record<Role, RoleInfo>;
let narr: Narration;
let err = '';

const saved = JSON.parse(sessionStorage.getItem('mf-host') ?? 'null') as { code: string; hostToken: string } | null;

const send = connect(
  (s) => s({ t: 'host', code: saved?.code, hostToken: saved?.hostToken }),
  (m) => {
    if (m.t === 'hosted') {
      sessionStorage.setItem('mf-host', JSON.stringify({ code: m.code, hostToken: m.hostToken }));
      lanJoinUrl = m.lanJoinUrl;
    }
    if (m.t === 'state') {
      st = m;
      skew = m.serverNow - Date.now();
      err = '';
      render();
      present();
    }
    if (m.t === 'error') {
      err = m.message;
      render();
    }
  },
);

function joinUrl(): string {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  return local && lanJoinUrl ? lanJoinUrl : `${location.origin}/play`;
}

const nameOf = (g: PublicView, id: string | null | undefined) => (id ? g.players.find((p) => p.id === id)?.name ?? '?' : '');
const idx = (id: string) => st!.lobby.findIndex((p) => p.id === id);

function header(): string {
  const left = secondsLeft(st, skew);
  return `<header>
    <div class="brand"><span class="mf">MANDATORY FUN</span><span class="ch">CORPORATE HELL</span></div>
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
        p.sworn ? `<span class="tag sworn">Sworn: ${esc(roles[p.sworn].name)}</span>` : '',
        g.silenced === p.id && p.alive ? '<span class="tag nda">NDA: buzzwords only</span>' : '',
        p.revealedFaction && g.phase !== 'ended' ? `<span class="tag ${p.revealedFaction}">${esc(p.revealedRole ? roles[p.revealedRole].name : FACTION_LABEL[p.revealedFaction])}</span>` : '',
        !p.alive && !p.revealedFaction ? '<span class="tag">Ghost</span>' : '',
        g.phase === 'ended' && p.role ? `<span class="tag ${roles[p.role].faction}">${esc(roles[p.role].name)}</span>` : '',
        (g.phase === 'vote' || g.phase === 'tiebreak') && p.hasVoted ? '<span class="tag">Voted</span>' : '',
      ].join(' ');
      return `<div class="card ${p.alive ? '' : 'dead'}">${avatar(p.name, idx(p.id))}<div><div class="nm">${esc(p.name)}</div>${tags}</div></div>`;
    })
    .join('')}</div>`;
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
    parts.push(`<button class="primary" data-do="rematch">Rematch</button>`);
  } else {
    parts.push(`<button class="ghost" data-do="skip">${g.phase === 'discussion' ? 'Skip to vote' : 'Skip phase'}</button>`);
  }
  parts.push(`<button class="ghost" data-do="mute">${isMuted() ? 'Narrator: off' : 'Narrator: on'}</button>`);
  return `<div class="host-bar">${parts.join('')}${err ? `<span class="tag nda">${esc(err)}</span>` : ''}</div>`;
}

function lobby(): string {
  return `${header()}
  <div class="stage">
    <div class="panel hero"><img class="keyart" src="/art/splash-title.webp" alt="" onerror="this.remove()"><h2>Attendance is mandatory</h2>
      <p class="narr">${esc(line(narr, 'intro', hash(st!.code)))}</p>
      <p class="muted">On your phone, open <b>${esc(joinUrl())}</b> and enter code <b>${esc(st!.code)}</b>. ${st!.minPlayers} to ${st!.maxPlayers} players. Playing remotely? Share this screen on your call.</p>
    </div>
    <div class="panel"><h3>${st!.lobby.length} / ${st!.maxPlayers} employees checked in</h3>
      <div class="grid ${density(st!.lobby.length)}">${st!.lobby.map((p, i) => `<div class="card">${avatar(p.name, i)}<div class="nm">${esc(p.name)}${p.bot ? ' <span class="tag">bot</span>' : ''}${!p.connected ? ' <span class="tag">away</span>' : ''}</div></div>`).join('')}</div>
    </div>
  </div>${hostBar()}`;
}

function phaseBody(g: PublicView): string {
  const seed = g.day * 7 + hash(st!.code);
  switch (g.phase) {
    case 'night':
      return `<div class="panel"><div class="big">Night ${g.day}</div>
        <p class="narr">${esc(line(narr, g.day === 1 ? 'orientation' : 'night', seed))}</p>
        <p class="muted">Everyone: look at your phone and do your task. Every phone has one, so nobody can tell who has a power.</p>
        <div class="bar"><i style="width:${(100 * g.progress.done) / Math.max(1, g.progress.total)}%"></i></div>
        <p class="kpi">Engagement: ${g.progress.done} of ${g.progress.total} phones submitted</p></div>`;
    case 'morning':
      return `<div class="panel ${g.morning?.offboarded ? 'death' : ''}"><div class="big">Morning, day ${g.day}</div>${morningText(g, seed)}</div>`;
    case 'discussion':
      return `<div class="panel"><h2>Discussion</h2>
        <p class="narr">${esc(line(narr, 'discussion', seed))}</p>
        ${morningText(g, seed)}
        <p class="muted">Talk it out. File a Sworn Statement from your phone to make a claim on the record. Ghosts may talk and keep one Severance Vote.</p></div>`;
    case 'vote':
      return `<div class="panel"><h2>Vote</h2><p class="narr">${esc(line(narr, 'vote', seed))}</p>
        <div class="bar"><i style="width:${(100 * g.progress.done) / Math.max(1, g.progress.total)}%"></i></div>
        <p class="kpi">${g.progress.done} of ${g.progress.total} ballots in. No live tally: results after the vote.</p></div>`;
    case 'tiebreak':
      return `<div class="panel"><h2>Tiebreak</h2><p class="narr">${esc(line(narr, 'tie', seed))}</p>
        <p class="big">${g.tiebreakIds.map((id) => esc(nameOf(g, id))).join(' vs ')}</p>
        <p class="muted">Each gets 20 seconds to defend themselves, then vote again on your phone. Another tie means no one is fired.</p></div>`;
    case 'results':
      return results(g, seed);
    case 'ended':
      return ended(g, seed);
  }
}

function morningText(g: PublicView, seed: number): string {
  const m = g.morning;
  if (!m) return '';
  const out: string[] = [];
  if (m.offboarded) {
    const p = g.players.find((x) => x.id === m.offboarded)!;
    out.push(`<p class="narr"><b>${esc(p.name)}</b> has been offboarded. ${esc(line(narr, 'offboarded', seed))}</p>`);
    if (p.revealedFaction) out.push(`<p>They were ${p.revealedRole ? `the <b>${esc(roles[p.revealedRole].name)}</b>` : `<b>${FACTION_LABEL[p.revealedFaction]}</b> side`}.</p>`);
  } else if (m.protectedSave) out.push(`<p class="narr">${esc(line(narr, 'saved', seed))}</p>`);
  else out.push(`<p class="narr">${esc(line(narr, 'quiet', seed))}</p>`);
  if (m.outage) out.push(`<p class="narr">${esc(line(narr, 'outage', seed))}</p>`);
  if (m.silenced) out.push(`<p class="narr"><b>${esc(nameOf(g, m.silenced))}</b> is under NDA. ${esc(line(narr, 'silenced', seed))}</p>`);
  return out.join('');
}

function results(g: PublicView, seed: number): string {
  const v = g.lastVote;
  if (!v) return '';
  const totals = Object.entries(v.totals).sort((a, b) => b[1] - a[1]);
  const out = v.eliminated ? g.players.find((p) => p.id === v.eliminated)! : null;
  let head = '';
  if (out && v.seekerWin) head = line(narr, 'seeker', seed);
  else if (out) head = line(narr, 'fired', seed);
  else head = line(narr, v.noElimination === 'second_tie' ? 'secondTie' : 'tooFew', seed);
  const reveal = out && v.revealed ? `<p>They were ${v.revealed.role ? `the <b>${esc(roles[v.revealed.role].name)}</b>` : `on the <b>${FACTION_LABEL[v.revealed.faction!]}</b> side`}.</p>` : '';
  const leaks = v.leaks
    .map((b) => `<div class="leak"><b>SURVEY LEAK:</b> ${esc(nameOf(g, b.voter))} voted for ${esc(b.target ? nameOf(g, b.target) : 'Abstain')}. <span class="muted">${esc(line(narr, 'leak', seed))}</span></div>`)
    .join('');
  return `<div class="panel ${out ? 'death' : ''}"><h2>Results</h2><p class="narr">${out ? `<b>${esc(out.name)}</b> has been let go. ` : ''}${esc(head)}</p>${reveal}
    <p>${totals.map(([id, n]) => `${esc(nameOf(g, id))}: <b>${n}</b>`).join(' &nbsp; ')} ${v.abstains ? `&nbsp; Abstain: ${v.abstains}` : ''}</p>${leaks}</div>`;
}

function ended(g: PublicView, seed: number): string {
  const spyWin = g.winner === 'spies';
  return `<div class="panel death"><div class="big" style="color:${spyWin ? 'var(--red)' : 'var(--blue)'}">${spyWin ? 'Spies win' : 'Employees win'}</div>
    <p class="narr">${esc(line(narr, spyWin ? 'spyWin' : 'employeeWin', seed))}</p>
    <h3>Awards</h3>${(g.awards ?? []).map((a) => `<p><b>${esc(a.title)}:</b> ${esc(a.name)} <span class="muted">${esc(a.why)}</span></p>`).join('')}
    <details><summary class="muted">What really happened</summary><p class="muted" style="font-size:.6em">${(g.endLog ?? []).map(esc).join('<br>')}</p></details></div>`;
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

function render(): void {
  if (!st || !roles) return;
  const g = st.game;
  document.body.classList.toggle('night', g?.phase === 'night');
  document.body.dataset.scene = !g ? 'lobby' : g.phase === 'ended' ? `ended-${g.winner}` : g.phase === 'night' || g.phase === 'morning' ? g.phase : 'boardroom';
  if (!g) {
    app.innerHTML = lobby();
  } else {
    app.innerHTML = `${header()}<div class="stage">${phaseBody(g)}<div class="panel">${kpis(g)}${roster(g)}</div></div>${hostBar()}`;
  }
  app.querySelectorAll<HTMLButtonElement>('[data-do]').forEach((b) => {
    b.onclick = () => {
      unlockAudio();
      const what = b.dataset.do!;
      if (!st!.game && !welcomed && what !== 'start' && what !== 'mute') {
        welcomed = true;
        void speak(nl('intro', hash(st!.code)));
      }
      if (what === 'bots') send({ t: 'bots', count: 1 });
      else if (what === 'mute') (setMuted(!isMuted()), render());
      else send({ t: what });
    };
  });
  fit();
  const sel = app.querySelector<HTMLSelectElement>('#reveal');
  if (sel) sel.onchange = () => send({ t: 'reveal', reveal: sel.value });
}

loadData().then((d) => {
  roles = d.roles;
  narr = d.narr;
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
}, 250);

/** Cosmetic dashboard tiles. Public facts only: never anything secret. */
function kpis(g: PublicView): string {
  const alive = g.players.filter((p) => p.alive).length;
  const trust = Math.max(3, 100 - g.day * 17 - (Math.abs(hash(st!.code + g.day)) % 9));
  const meetings = 3 + g.day * 4 + (Math.abs(hash(st!.code)) % 5);
  return `<div class="kpis">
    <div class="kpi-tile"><span>Headcount</span><b>${alive} / ${g.players.length}</b></div>
    <div class="kpi-tile down"><span>Trust index</span><b>${trust}%</b></div>
    <div class="kpi-tile"><span>Pointless meetings</span><b>${meetings}</b></div></div>`;
}

let lastBeat = '';
/** The welcome line plays once, on the host's first click (browsers block sound before a click). */
let welcomed = false;

/** Index-stable narration line plus the id of its recorded clip. */
function nl(key: string, seed: number): Say {
  const list = narr[key] ?? [''];
  return { text: line(narr, key, seed), clip: `${key}-${Math.abs(seed) % list.length}` };
}

const DEATH_SCENES = 4;

/** Plays the cinematic and narration for each new story beat. */
function present(): void {
  const g = st?.game;
  if (!g || !narr) return;
  const beat = `${st!.code}:${g.phase}:${g.day}:${g.tiebreakIds.join(',')}`;
  if (beat === lastBeat) return;
  lastBeat = beat;
  const seed = g.day * 7 + hash(st!.code);
  const name = (id: string | null | undefined) => esc(nameOf(g, id));
  switch (g.phase) {
    case 'night': {
      const l = nl(g.day === 1 ? 'orientation' : 'night', seed);
      cinematic(`<div class="spot"></div><div class="slide"><div class="kicker"><span class="printer"></span>AGENDA ITEM ${g.day}</div><div class="title">Night ${g.day}</div><p class="sub">${esc(l.text)}</p></div>`, 8000, 'night', 'bg-night-corridor');
      sting('night');
      void speak(l);
      break;
    }
    case 'morning': {
      const m = g.morning;
      let html = '';
      let art = 'bg-morning-terrace';
      let say: Say;
      if (m?.offboarded) {
        const p = g.players.find((x) => x.id === m.offboarded)!;
        say = nl('offboarded', seed);
        art = `scene-offboarded-${(Math.abs(seed) % DEATH_SCENES) + 1}`;
        const rev = p.revealedFaction ? `They were ${p.revealedRole ? `the <b>${esc(roles[p.revealedRole].name)}</b>` : `on the <b>${FACTION_LABEL[p.revealedFaction]}</b> side`}.` : '';
        html = `<div class="kicker">INCIDENT REPORT, DAY ${g.day}</div><div class="victim">${avatar(p.name, idx(p.id))}<div class="nm">${esc(p.name)}</div><div class="stamp red">OFFBOARDED</div></div>
          <p class="sub reveal">${esc(say.text)}<br>${rev}</p>`;
        setTimeout(() => sting('stamp'), 1400);
      } else if (m?.protectedSave) {
        say = nl('saved', seed);
        html = `<div class="kicker">INCIDENT REPORT, DAY ${g.day}</div><div class="victim"><div class="nm">Attempted Offboarding</div><div class="stamp green below">CULTURE WIN</div></div><p class="sub reveal">${esc(say.text)}</p>`;
        setTimeout(() => sting('stamp'), 1400);
      } else {
        say = nl('quiet', seed);
        html = `<div class="kicker">INCIDENT REPORT, DAY ${g.day}</div><div class="victim"><div class="nm">No incidents</div><div class="stamp amber below">SUSPICIOUS</div></div><p class="sub reveal">${esc(say.text)}</p>`;
        setTimeout(() => sting('chime'), 1400);
      }
      const extra: Say[] = [];
      const notes: string[] = [];
      if (m?.outage) {
        extra.push(nl('outage', seed));
        notes.push(esc(extra[extra.length - 1].text));
      }
      if (m?.silenced) {
        extra.push(nl('silenced', seed));
        notes.push(`<b>${name(m.silenced)}</b> is under NDA: buzzwords only today.`);
      }
      if (notes.length) html += `<p class="sub reveal">${notes.join('<br>')}</p>`;
      cinematic(html, extra.length ? 16000 : 11000, 'morning', art);
      void speak(say, ...extra);
      break;
    }
    case 'discussion': {
      sting('whoosh');
      void speak(nl('discussion', seed));
      break;
    }
    case 'vote': {
      sting('alarm');
      const l = nl('vote', seed);
      cinematic(`<div class="slide"><div class="kicker">ANONYMOUS SURVEY</div><div class="title">Vote now</div><p class="sub">${esc(l.text)}</p></div>`, 5000, '', 'bg-boardroom');
      void speak(l);
      break;
    }
    case 'tiebreak': {
      const l = nl('tie', seed);
      cinematic(`<div class="slide"><div class="kicker">DEADLOCK</div><div class="title">${g.tiebreakIds.map((id) => name(id)).join(' vs ')}</div><p class="sub">${esc(l.text)}</p></div>`, 6000, '', 'bg-boardroom');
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
        head = nl(v.seekerWin ? 'seeker' : 'fired', seed);
        const rev = v.revealed ? `They were ${v.revealed.role ? `the <b>${esc(roles[v.revealed.role].name)}</b>` : `on the <b>${FACTION_LABEL[v.revealed.faction!]}</b> side`}.` : '';
        card = `<div class="kicker">PERFORMANCE REVIEW</div><div class="victim">${avatar(out.name, idx(out.id))}<div class="nm">${esc(out.name)}</div><div class="stamp ${v.seekerWin ? 'amber' : 'red'}">${v.seekerWin ? 'SEVERANCE PAID' : 'FIRED'}</div></div><p class="sub reveal">${esc(head.text)}<br>${rev}</p>`;
      } else {
        head = nl(v.noElimination === 'second_tie' ? 'secondTie' : 'tooFew', seed);
        card = `<div class="kicker">PERFORMANCE REVIEW</div><div class="victim"><div class="nm">Nobody fired</div><div class="stamp amber below">DEFERRED</div></div><p class="sub reveal">${esc(head.text)}</p>`;
      }
      cinematic(card, leak ? 30000 : 8000, '', out ? 'scene-fired' : 'bg-boardroom');
      setTimeout(() => sting('stamp'), 1400);
      const at = lastBeat;
      // The leak reveal waits for the verdict line to finish, so the two never talk over each other.
      void speak(head).then(() => {
        if (!leak || lastBeat !== at) return;
        const l = nl('leak', seed);
        cinematic(`<div class="kicker">SURVEY LEAK</div><div class="ballot">${name(leak.voter)} voted for ${leak.target ? name(leak.target) : 'Abstain'}<div class="stamp amber" style="font-size:.9em">LEAKED</div></div><p class="sub reveal" style="animation-delay:1s">${esc(l.text)}</p>`, 8000, '', 'bg-boardroom');
        setTimeout(() => sting('stamp'), 1400);
        void speak(l);
      });
      break;
    }
    case 'ended': {
      const spy = g.winner === 'spies';
      const l = nl(spy ? 'spyWin' : 'employeeWin', seed);
      cinematic(`<div class="kicker">${spy ? 'HOSTILE TAKEOVER COMPLETE' : 'INTERNAL INVESTIGATION CLOSED'}</div><div class="title">${spy ? 'Under new management' : 'Trust restored'}</div><p class="sub">${esc(l.text)}</p>`, 10000, spy ? 'spywin' : 'empwin', spy ? 'splash-spies-win' : 'splash-employees-win');
      if (spy) sting('glitch');
      else (sting('fanfare'), confetti());
      void speak(l);
      break;
    }
  }
}
