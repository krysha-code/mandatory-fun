/** TV / host screen. Shows only public information. Share this tab on a call for remote play. */
import { avatar, connect, esc, fmt, FACTION_LABEL, hash, line, loadData, secondsLeft, type Narration, type RoleInfo, type ServerState } from './common.ts';
import type { PublicView } from '../engine/views.ts';
import type { Role } from '../engine/types.ts';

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

function roster(g: PublicView): string {
  return `<div class="grid">${g.players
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
  return `<div class="host-bar">${parts.join('')}${err ? `<span class="tag nda">${esc(err)}</span>` : ''}</div>`;
}

function lobby(): string {
  return `${header()}
  <div class="stage">
    <div class="panel"><h2>Attendance is mandatory</h2>
      <p class="narr">${esc(line(narr, 'intro', hash(st!.code)))}</p>
      <p class="muted">On your phone, open <b>${esc(joinUrl())}</b> and enter code <b>${esc(st!.code)}</b>. ${st!.minPlayers} to ${st!.maxPlayers} players. Playing remotely? Share this screen on your call.</p>
    </div>
    <div class="panel"><h3>${st!.lobby.length} / ${st!.maxPlayers} employees checked in</h3>
      <div class="grid">${st!.lobby.map((p, i) => `<div class="card">${avatar(p.name, i)}<div class="nm">${esc(p.name)}${p.bot ? ' <span class="tag">bot</span>' : ''}${!p.connected ? ' <span class="tag">away</span>' : ''}</div></div>`).join('')}</div>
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
    out.push(`<p class="narr">${esc(line(narr, 'offboarded', seed, { name: p.name }))}</p>`);
    if (p.revealedFaction) out.push(`<p>They were ${p.revealedRole ? `the <b>${esc(roles[p.revealedRole].name)}</b>` : `<b>${FACTION_LABEL[p.revealedFaction]}</b> side`}.</p>`);
  } else if (m.protectedSave) out.push(`<p class="narr">${esc(line(narr, 'saved', seed))}</p>`);
  else out.push(`<p class="narr">${esc(line(narr, 'quiet', seed))}</p>`);
  if (m.outage) out.push(`<p class="narr">${esc(line(narr, 'outage', seed))}</p>`);
  if (m.silenced) out.push(`<p class="narr">${esc(line(narr, 'silenced', seed, { name: nameOf(g, m.silenced) }))}</p>`);
  return out.join('');
}

function results(g: PublicView, seed: number): string {
  const v = g.lastVote;
  if (!v) return '';
  const totals = Object.entries(v.totals).sort((a, b) => b[1] - a[1]);
  const out = v.eliminated ? g.players.find((p) => p.id === v.eliminated)! : null;
  let head = '';
  if (out && v.seekerWin) head = line(narr, 'seeker', seed, { name: out.name });
  else if (out) head = `${out.name} has been let go.`;
  else head = line(narr, v.noElimination === 'second_tie' ? 'secondTie' : 'tooFew', seed);
  const reveal = out && v.revealed ? `<p>They were ${v.revealed.role ? `the <b>${esc(roles[v.revealed.role].name)}</b>` : `on the <b>${FACTION_LABEL[v.revealed.faction!]}</b> side`}.</p>` : '';
  const leaks = v.leaks
    .map((b) => `<div class="leak">${esc(line(narr, 'leak', seed, { voter: nameOf(g, b.voter), target: b.target ? nameOf(g, b.target) : 'Abstain' }))}</div>`)
    .join('');
  return `<div class="panel ${out ? 'death' : ''}"><h2>Results</h2><p class="narr">${esc(head)}</p>${reveal}
    <p>${totals.map(([id, n]) => `${esc(nameOf(g, id))}: <b>${n}</b>`).join(' &nbsp; ')} ${v.abstains ? `&nbsp; Abstain: ${v.abstains}` : ''}</p>${leaks}</div>`;
}

function ended(g: PublicView, seed: number): string {
  const spyWin = g.winner === 'spies';
  return `<div class="panel death"><div class="big" style="color:${spyWin ? 'var(--red)' : 'var(--blue)'}">${spyWin ? 'Spies win' : 'Employees win'}</div>
    <p class="narr">${esc(line(narr, spyWin ? 'spyWin' : 'employeeWin', seed))}</p>
    <h3>Awards</h3>${(g.awards ?? []).map((a) => `<p><b>${esc(a.title)}:</b> ${esc(a.name)} <span class="muted">${esc(a.why)}</span></p>`).join('')}
    <details><summary class="muted">What really happened</summary><p class="muted" style="font-size:.6em">${(g.endLog ?? []).map(esc).join('<br>')}</p></details></div>`;
}

function render(): void {
  if (!st || !roles) return;
  const g = st.game;
  document.body.classList.toggle('night', g?.phase === 'night');
  if (!g) {
    app.innerHTML = lobby();
  } else {
    app.innerHTML = `${header()}<div class="stage">${phaseBody(g)}<div class="panel"><h3>${g.players.filter((p) => p.alive).length} still employed</h3>${roster(g)}</div></div>${hostBar()}`;
  }
  app.querySelectorAll<HTMLButtonElement>('[data-do]').forEach((b) => {
    b.onclick = () => {
      const what = b.dataset.do!;
      if (what === 'bots') send({ t: 'bots', count: 1 });
      else send({ t: what });
    };
  });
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
  if (t) t.textContent = fmt(secondsLeft(st, skew));
}, 250);
