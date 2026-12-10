/** Phone screen: private role, night tasks, Sworn Statements and votes. No sound, no vibration. */
import { avatar, connect, esc, FACTION_LABEL, hash, line, loadData, type Narration, type RoleInfo, type ServerState } from './common.ts';
import type { Role, SpyAction } from '../engine/types.ts';

const app = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
let st: ServerState | null = null;
let roles: Record<Role, RoleInfo>;
let narr: Narration;
let err = '';
let showRole = false;
let spyAction: SpyAction | null = null;
let swearOpen = false;
let joining: { code: string; name: string } | null = null;
let ws: ((m: object) => void) | null = null;

const stored = () => JSON.parse(localStorage.getItem('mf-seat') ?? 'null') as { code: string; token: string; name: string } | null;

const send = connect(
  (s) => {
    ws = s;
    const seat = stored();
    if (joining) s({ t: 'join', code: joining.code, name: joining.name });
    else if (seat && (!params.get('code') || params.get('code')!.toUpperCase() === seat.code)) s({ t: 'join', code: seat.code, name: seat.name, token: seat.token });
  },
  (m) => {
    if (m.t === 'joined') {
      localStorage.setItem('mf-seat', JSON.stringify({ code: m.code, token: m.token, name: joining?.name ?? stored()?.name ?? '' }));
      joining = null;
    }
    if (m.t === 'state') {
      if (st?.game?.phase !== m.game?.phase) {
        spyAction = null;
        swearOpen = false;
      }
      st = m;
      err = '';
    }
    if (m.t === 'error') {
      err = m.message;
      if (!st) localStorage.removeItem('mf-seat');
    }
    render();
  },
);

const act = (intent: object) => send({ t: 'act', intent });
const nameOf = (id: string | null | undefined) => (id ? st?.game?.players.find((p) => p.id === id)?.name ?? '?' : '');
const idx = (id: string) => st!.lobby.findIndex((p) => p.id === id);

function joinForm(): string {
  const seat = stored();
  return `<div class="brand center" style="font-size:2em"><span class="mf">MANDATORY FUN</span><span class="ch">CORPORATE HELL</span></div>
  <div class="panel"><h3>Check in to the retreat</h3>
    <p><input id="code" placeholder="Room code" maxlength="4" autocapitalize="characters" value="${esc(params.get('code') ?? seat?.code ?? '')}"></p>
    <p><input id="name" placeholder="Your name" maxlength="18" value="${esc(seat?.name ?? '')}"></p>
    <button class="primary" id="join" style="width:100%">Join</button></div>`;
}

function roleCard(): string {
  const me = st!.me!;
  const r = roles[me.you.role];
  const mates = me.teammates.length ? `<p>Fellow Spies: <b>${me.teammates.map((t) => esc(t.name) + (t.alive ? '' : ' (gone)')).join(', ')}</b></p>` : '';
  return `<div class="rolecard ${r.faction}" id="rolecard">
    <div class="row"><span class="muted grow">Your secret role ${showRole ? '(tap to hide)' : '(tap to show)'}</span>${me.you.alive ? '' : '<span class="tag">Ghost</span>'}</div>
    <div class="${showRole ? '' : 'hidden-role'}">
      <h2>${esc(r.name)}</h2><p><span class="tag ${r.faction}">${FACTION_LABEL[r.faction]}</span></p>
      <p>${esc(r.ability)}</p><p><b>Goal:</b> ${esc(r.goal)}</p><p class="muted"><i>${esc(r.flavor)}</i></p>${mates}
    </div></div>`;
}

function targets(kind: string, filter: (id: string) => boolean): string {
  const g = st!.game!;
  return `<div class="targets">${g.players
    .filter((p) => p.alive && filter(p.id))
    .map((p) => `<button data-target="${p.id}" data-kind="${kind}">${avatar(p.name, idx(p.id))}<span>${esc(p.name)}</span></button>`)
    .join('')}</div>`;
}

function night(): string {
  const me = st!.me!;
  const g = st!.game!;
  if (!me.you.alive) return `<div class="panel"><h3>You are a ghost</h3><p class="muted">Rest in peace. You still win or lose with your side, and you keep one Severance Vote for a later day.</p></div>`;
  if (me.tasks.length === 0) return `<div class="panel center"><h3>Done</h3><p class="muted">Put your phone face down and look natural.</p></div>`;
  const task = me.tasks[0];
  const self = me.you.id;
  const notSelf = (id: string) => id !== self;
  switch (task) {
    case 'spy': {
      const ballots = (me.spyBallots ?? []).map((b) => `<li>${esc(nameOf(b.voter))}: ${b.action}${b.target ? ` ${esc(nameOf(b.target))}` : ''}</li>`).join('');
      const lead = me.spyLead ? `<p class="muted">Spy Lead tonight (breaks ties): <b>${esc(nameOf(me.spyLead))}</b></p>` : '';
      const choose = `<div class="actions">
        <button data-spy="offboard" ${me.offboardAllowed ? '' : 'disabled'} class="${spyAction === 'offboard' ? 'picked' : ''}">Offboard</button>
        <button data-spy="frame" class="${spyAction === 'frame' ? 'picked' : ''}">Frame</button>
        <button data-spy="outage">Calendar Outage</button></div>
        <p class="muted">Offboard removes a player. Frame makes them read as a Spy to the Auditor and adds a hidden vote against them tomorrow. Outage cuts tomorrow's talk to 60 seconds.${me.offboardAllowed ? '' : ' No Offboarding on orientation night.'}</p>`;
      const teamSet = new Set(me.teammates.map((t) => t.id));
      const pickTarget = spyAction && spyAction !== 'outage' ? `<h3>${spyAction === 'offboard' ? 'Offboard' : 'Frame'} who?</h3>${targets('spy', (id) => notSelf(id) && (spyAction === 'frame' || !teamSet.has(id)))}` : '';
      return `<div class="panel"><h3>Spy team action</h3>${lead}${ballots ? `<p class="muted">Team picks so far:</p><ul>${ballots}</ul>` : ''}${choose}${pickTarget}</div>`;
    }
    case 'silence':
      return `<div class="panel"><h3>Blackmail</h3><p class="muted">Who goes under NDA tomorrow? They may only speak in corporate buzzwords.</p>${targets('silence', notSelf)}</div>`;
    case 'audit':
      return `<div class="panel"><h3>Audit</h3><p class="muted">Who do you audit tonight?</p>${targets('audit', notSelf)}</div>`;
    case 'protect':
      return `<div class="panel"><h3>Protect</h3><p class="muted">Who does HR protect tonight?${me.hrLastTarget ? ` Not ${esc(nameOf(me.hrLastTarget))} again.` : ''}${me.hrSelfUsed ? ' You already protected yourself once.' : ''}</p>${targets('protect', (id) => id !== me.hrLastTarget && (id !== self || !me.hrSelfUsed))}</div>`;
    case 'logs':
      return `<div class="panel"><h3>Pull logs</h3><p class="muted">Whose activity do you check tonight?</p>${targets('logs', notSelf)}</div>`;
    case 'survey': {
      const n = Math.abs(hash(self) + g.day) % narr.survey.length;
      return `<div class="panel"><h3>Mandatory survey</h3><p>${esc(narr.survey[n])}</p><div class="actions">${narr.surveyAnswers[n].map((a) => `<button data-survey="${esc(a)}">${esc(a)}</button>`).join('')}</div></div>`;
    }
  }
  return '';
}

function notes(): string {
  const me = st!.me!;
  const list = me.notes.slice().reverse();
  if (!list.length) return '';
  return `<div class="panel"><h3>Private notes</h3>${list.map((n) => `<div class="note"><span class="muted">Night ${n.day}:</span> ${esc(n.text)}</div>`).join('')}</div>`;
}

function day(): string {
  const me = st!.me!;
  const g = st!.game!;
  const parts: string[] = [];
  if (g.silenced === me.you.id && me.you.alive) {
    parts.push(`<div class="panel" style="border-color:var(--magenta)"><h3>You are under NDA</h3><p>Today you may only speak in corporate buzzwords:</p><p><b>${narr.buzzwords.map(esc).join(', ')}</b></p></div>`);
  }
  if (me.you.alive) {
    if (me.you.sworn) parts.push(`<div class="panel"><p>Your Sworn Statement: <b>${esc(roles[me.you.sworn].name)}</b>. It is on the record.</p></div>`);
    else if (swearOpen) {
      const options = (Object.keys(roles) as Role[]).map((r) => `<button data-swear="${r}">${esc(roles[r].name)}</button>`).join('');
      parts.push(`<div class="panel"><h3>File a Sworn Statement</h3><p class="muted">Once per game, shown on the TV. Lying is allowed, but if the Auditor checks you, a lie reads as Perjury.</p><div class="actions">${options}</div><p><button class="ghost" data-do="cancel">Cancel</button></p></div>`);
    } else parts.push(`<div class="panel"><button data-do="swear" style="width:100%">File a Sworn Statement</button></div>`);
  }
  return parts.join('');
}

function vote(): string {
  const me = st!.me!;
  const g = st!.game!;
  if (!me.canVote) return `<div class="panel"><p class="muted">${me.you.alive ? '' : 'You spent your Severance Vote. Watch and haunt.'}</p></div>`;
  const ghostNote = !me.you.alive ? '<p><b>Severance Vote:</b> you can vote once for the rest of the game. Use it now or save it.</p>' : '';
  const pool = (id: string) => id !== me.you.id && (g.phase === 'vote' || g.tiebreakIds.includes(id));
  const current = me.myBallot === undefined ? '' : `<p class="muted">Your vote: <b>${me.myBallot ? esc(nameOf(me.myBallot)) : 'Abstain'}</b>. You can change it until voting closes.</p>`;
  return `<div class="panel"><h3>${g.phase === 'tiebreak' ? 'Tiebreak vote' : 'Who gets fired?'}</h3>${ghostNote}${current}
    ${targets('vote', pool)}<p><button class="ghost" data-vote-abstain="1" style="width:100%">Abstain</button></p></div>`;
}

function ended(): string {
  const me = st!.me!;
  const g = st!.game!;
  const faction = roles[me.you.role].faction;
  const won = (faction === 'spies' && g.winner === 'spies') || (faction === 'employees' && g.winner === 'employees') || (me.you.role === 'seeker' && g.seekerWinners.includes(me.you.id));
  return `<div class="panel center"><h2>${won ? 'You win' : 'You lose'}</h2><p>${g.winner === 'spies' ? 'The Spies took over.' : 'The Employees caught every Spy.'}</p><p class="muted">Look at the TV for awards. Rematch?</p></div>`;
}

function render(): void {
  if (!roles) return;
  if (!st || !st.me && !st.lobby.some((p) => p.id === st!.you)) {
    app.innerHTML = joinForm() + (err ? `<div class="err">${esc(err)}</div>` : '');
    const btn = app.querySelector<HTMLButtonElement>('#join')!;
    btn.onclick = () => {
      const code = (app.querySelector<HTMLInputElement>('#code')!.value || '').toUpperCase().trim();
      const name = app.querySelector<HTMLInputElement>('#name')!.value.trim();
      joining = { code, name };
      localStorage.removeItem('mf-seat');
      ws?.({ t: 'join', code, name });
    };
    return;
  }
  const g = st.game;
  document.body.classList.toggle('night', g?.phase === 'night');
  const top = `<div class="row"><span class="grow"><b>${esc(stored()?.name ?? '')}</b> <span class="muted">room ${esc(st.code)}</span></span>${g ? `<span class="tag">${g.phase === 'ended' ? 'Game over' : `Day ${g.day}: ${g.phase}`}</span>` : ''}</div>`;
  let body = '';
  if (!g || !st.me) {
    body = `<div class="panel center"><h3>You're checked in</h3><p class="muted">${st.lobby.length} of ${st.minPlayers}+ players here. Waiting for the host to start. Keep this page open.</p></div>`;
  } else {
    body = roleCard();
    if (g.phase === 'night') body += night();
    else if (g.phase === 'morning' || g.phase === 'discussion') body += day() + notes();
    else if (g.phase === 'vote' || g.phase === 'tiebreak') body += vote() + day();
    else if (g.phase === 'results') body += `<div class="panel"><p class="muted">Results are on the TV.</p></div>` + notes();
    else body += ended() + notes();
  }
  app.innerHTML = top + (err ? `<div class="err">${esc(err)}</div>` : '') + body;
  wire();
}

function wire(): void {
  const rc = app.querySelector('#rolecard');
  if (rc) (rc as HTMLElement).onclick = () => ((showRole = !showRole), render());
  app.querySelectorAll<HTMLButtonElement>('[data-spy]').forEach((b) => {
    b.onclick = () => {
      const a = b.dataset.spy as SpyAction;
      if (a === 'outage') act({ type: 'spy', action: 'outage', target: null });
      else ((spyAction = a), render());
    };
  });
  app.querySelectorAll<HTMLButtonElement>('[data-target]').forEach((b) => {
    b.onclick = () => {
      const target = b.dataset.target!;
      const kind = b.dataset.kind!;
      if (kind === 'spy') act({ type: 'spy', action: spyAction, target });
      else if (kind === 'vote') act({ type: 'vote', target });
      else act({ type: kind, target });
    };
  });
  app.querySelectorAll<HTMLButtonElement>('[data-survey]').forEach((b) => (b.onclick = () => act({ type: 'survey', answer: b.dataset.survey })));
  app.querySelectorAll<HTMLButtonElement>('[data-swear]').forEach((b) => {
    b.onclick = () => {
      if (confirm(`File a Sworn Statement that you are the ${roles[b.dataset.swear as Role].name}? This shows on the TV and cannot be undone.`)) act({ type: 'swear', role: b.dataset.swear });
    };
  });
  app.querySelector<HTMLButtonElement>('[data-vote-abstain]')?.addEventListener('click', () => act({ type: 'vote', target: null }));
  app.querySelectorAll<HTMLButtonElement>('[data-do]').forEach((b) => {
    b.onclick = () => {
      swearOpen = b.dataset.do === 'swear';
      render();
    };
  });
}

loadData().then((d) => {
  roles = d.roles;
  narr = d.narr;
  render();
});
