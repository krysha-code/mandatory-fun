/** Phone screen: private role, night tasks, Sworn Statements and votes. No sound, no vibration. */
import { applyPack, artUrl, avatar, characterOf, connect, esc, nameTag, onEnter, factionLabel, loadPack, loadPackList, setCast, ui, variant, type Narration, type Pack, type RoleInfo, type ServerState } from './common.ts';
import type { Role, SpyAction } from '../engine/types.ts';
import { entering, enterStyle, keepAwake, markEntering } from './motion.ts';

const app = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
let st: ServerState | null = null;
let pack: Pack | null = null;
let roles: Record<Role, RoleInfo>;
let narr: Narration;
let err = '';
let showRole = false;
/** The player has opened their role card at least once this game. */
let seenRole = false;
/** Counts the taps on the role card, so the card animates once per tap and not on other redraws. */
let roleTurns = 0;
let seenGame = '';
let spyAction: SpyAction | null = null;
let swearOpen = false;
/** The role a player has picked to swear to, waiting for them to confirm. */
let swearPick: Role | null = null;
let joining: { code: string; name: string } | null = null;
let ws: ((m: object) => void) | null = null;
/** The connection to the game has been down for more than a moment. */
let offline = false;
let offlineTimer: ReturnType<typeof setTimeout> | null = null;
/** This seat was opened on another screen, so this one has stopped. */
let replaced = false;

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
        swearPick = null;
      }
      st = m;
      setCast(m.lobby);
      err = '';
      // A new game deals a new role: hide the card again so the reminder to read it comes back.
      const gameKey = `${m.code}:${m.gameNo}`;
      if (gameKey !== seenGame) {
        seenGame = gameKey;
        seenRole = false;
        showRole = false;
        roleTurns = 0;
      }
      if (pack?.id !== m.pack) {
        void loadPack(m.pack).then((p) => {
          if (st?.pack !== p.id) return;
          pack = p;
          roles = p.roles;
          narr = p.narr;
          applyPack(p);
          render();
        });
        return;
      }
    }
    if (m.t === 'replaced') {
      // This seat was opened on another screen. Stop here, or the two screens would fight over it.
      replaced = true;
      send.stop();
    }
    if (m.t === 'error') {
      err = m.message;
      // Not seated: the Join button comes back, ready for another try.
      if (!st) joining = null;
      if (!st) localStorage.removeItem('mf-seat');
    }
    render();
  },
  (up) => {
    if (offlineTimer) clearTimeout(offlineTimer);
    offlineTimer = null;
    if (up) {
      if (offline) ((offline = false), render());
      return;
    }
    // A blip of under a second is not worth a warning.
    offlineTimer = setTimeout(() => ((offline = true), render()), 1200);
  },
);

const act = (intent: object) => send({ t: 'act', intent });
const nameOf = (id: string | null | undefined) => (id ? st?.game?.players.find((p) => p.id === id)?.name ?? '?' : '');
const idx = (id: string) => st!.lobby.findIndex((p) => p.id === id);

/** The current pack's name for a Spy team action. */
const actionName = (a: string | null) => ui(a === 'offboard' ? 'actionOffboard' : a === 'frame' ? 'actionFrame' : 'actionOutage');

/** Shown while the phone has no connection to the game, so taps are not lost without a word. */
const OFFLINE = `<div class="offline"><b>Reconnecting...</b> Check you are on the Wi-Fi. Your seat is safe.</div>`;

/** Three dots that take turns: something is on its way, nothing is stuck. */
const DOTS = '<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>';
/** A tick that draws itself: the tap was received. */
const TICK = '<svg class="tick" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="23"/><path d="M15 27l8 8 15-17"/></svg>';

/** The panel a player sees once tonight's job is done. The tick draws itself once, when the panel first appears. */
function donePanel(): string {
  const g = st!.game!;
  const drawn = entering('done', `${st!.code}:${st!.gameNo}:${g.day}`, 900);
  return `<div class="panel center done ${drawn !== null ? 'enter' : ''}" style="${enterStyle(drawn)}">${TICK}<h3>Done</h3><p class="muted">Put your phone face down and look natural.</p></div>`;
}

function joinForm(): string {
  const seat = stored();
  return `<div class="brand center" style="font-size:2em"><span class="mf">MANDATORY FUN</span><span class="ch">JOIN THE GAME</span></div>
  <div class="panel"><h3>${esc(pack ? ui('joinTitle') : 'Join the game')}</h3><p class="muted">Enter the code on the TV.</p>
    <p><input id="code" class="code-in" placeholder="Room code" aria-label="Room code" maxlength="4" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="next" value="${esc(params.get('code') ?? seat?.code ?? '')}"></p>
    <p><input id="name" placeholder="Your name" aria-label="Your name" maxlength="18" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="go" value="${esc(seat?.name ?? '')}"></p>
    <button class="primary" id="join" style="width:100%" ${joining ? 'disabled' : ''}>${joining ? `Joining${DOTS}` : 'Join'}</button></div>`;
}

function roleCard(): string {
  const me = st!.me!;
  const r = roles[me.you.role];
  const mates = me.teammates.length ? `<p>${esc(ui('teammates'))} <b>${me.teammates.map((t) => esc(t.name) + (t.alive ? '' : ' (gone)')).join(', ')}</b></p>` : '';
  // Closed, the card is one line, so the buttons for tonight's task or the vote are on screen without scrolling.
  const turned = entering('role', `${st!.code}:${st!.gameNo}:${roleTurns}`, 450);
  return `<div class="rolecard ${showRole ? r.faction : 'closed'} ${turned !== null && roleTurns ? 'enter' : ''}" style="${enterStyle(turned)}" id="rolecard" role="button" aria-expanded="${showRole}">
    <div class="row"><span class="muted grow">Your secret role ${showRole ? '(tap to hide)' : '(tap to show)'}</span>${me.you.alive ? '' : '<span class="tag">Ghost</span>'}<span class="chev" aria-hidden="true"></span></div>
    ${showRole ? `<div>
      <h2>${esc(r.name)}</h2><p><span class="tag ${r.faction}">${esc(factionLabel(r.faction))}</span></p>
      <p>${esc(r.ability)}</p><p><b>Goal:</b> ${esc(r.goal)}</p><p class="muted"><i>${esc(r.flavor)}</i></p>${mates}
    </div>` : ''}</div>`;
}

/** Pack rule: the protector's one revival, offered under the usual protection choice when someone can be brought back. */
function reviveChoice(ids: string[]): string {
  if (!ids.length) return '';
  const g = st!.game!;
  const buttons = g.players
    .filter((p) => ids.includes(p.id))
    .map((p) => `<button data-target="${p.id}" data-kind="revive">${avatar(p.name, idx(p.id))}${nameTag(p.name, idx(p.id))}</button>`)
    .join('');
  return `<h3 style="margin-top:1.2em">${esc(ui('reviveTitle'))}</h3><p class="muted">${esc(ui('reviveHelp'))}</p><div class="targets">${buttons}</div>`;
}

function targets(kind: string, filter: (id: string) => boolean, picked: string | null = null): string {
  const g = st!.game!;
  return `<div class="targets">${g.players
    .filter((p) => p.alive && filter(p.id))
    .map((p) => `<button data-target="${p.id}" data-kind="${kind}" class="${p.id === picked ? 'picked' : ''}">${avatar(p.name, idx(p.id))}${nameTag(p.name, idx(p.id))}</button>`)
    .join('')}</div>`;
}

/**
 * The hidden team's night panel. Every teammate's pick is listed as soon as it is tapped; a pick stays
 * open, and can be changed, until every living teammate has locked in. Then the panel shows the decision.
 */
function teamPanel(): string {
  const me = st!.me!;
  const self = me.you.id;
  const ballots = me.spyBallots ?? [];
  const mine = ballots.find((b) => b.voter === self);
  const say = (b: { action: string; target: string | null }) => `${actionName(b.action)}${b.target ? ` ${nameOf(b.target)}` : ''}`;
  const team = [{ id: self, name: 'You' }, ...me.teammates.filter((t) => t.alive).map((t) => ({ id: t.id, name: t.name }))];
  const rows = team
    .map((t) => {
      const b = ballots.find((x) => x.voter === t.id);
      const state = !b ? '<span class="muted">still choosing</span>' : `<b>${esc(say(b))}</b> <span class="tag ${b.locked ? 'locked' : ''}">${b.locked ? 'locked in' : 'not locked'}</span>`;
      return `<li>${esc(t.name)}: ${state}</li>`;
    })
    .join('');
  const lead = me.spyLead ? `<p class="muted">${esc(ui('spyLead'))} <b>${esc(me.spyLead === self ? 'You' : nameOf(me.spyLead))}</b></p>` : '';
  const picks = `<ul class="teampicks">${rows}</ul>`;
  const head = `<h3>${esc(ui('spyPanel'))}</h3>`;
  if (me.spyDecided && me.spyStanding) {
    return `<div class="panel">${head}${picks}<p class="decided">Locked in for tonight: <b>${esc(say(me.spyStanding))}</b></p></div>`;
  }
  const solo = team.length === 1;
  const split = new Set(ballots.map((b) => `${b.action}|${b.target ?? ''}`)).size > 1;
  const standing = !solo && me.spyStanding ? `<p class="muted">As it stands: <b>${esc(say(me.spyStanding))}</b>${split ? '. Your picks differ, so the tie-breaker decides.' : ''}</p>` : '';
  const action = spyAction ?? mine?.action ?? null;
  const on = (a: string) => (action === a ? 'picked' : '');
  const choose = `<div class="actions">
    <button data-spy="offboard" ${me.offboardAllowed ? '' : 'disabled'} class="${on('offboard')}">${esc(ui('actionOffboard'))}</button>
    <button data-spy="frame" class="${on('frame')}">${esc(ui('actionFrame'))}</button>
    <button data-spy="outage" class="${on('outage')}">${esc(ui('actionOutage'))}</button></div>
    <p class="muted">${esc(ui('spyHelp'))}${me.offboardAllowed ? '' : ` ${esc(ui('noKillFirstNight'))}`}</p>`;
  const teamSet = new Set(me.teammates.map((t) => t.id));
  const pickTarget =
    action && action !== 'outage'
      ? `<h3>${esc(actionName(action))}: who?</h3>${targets('spy', (id) => id !== self && (action === 'frame' || !teamSet.has(id)), mine && mine.action === action ? mine.target : null)}`
      : '';
  let foot: string;
  if (!mine) foot = `<p class="muted">${solo ? 'Pick, then lock it in.' : 'Your pick shows on your team\'s phones right away. You can change it until everyone has locked in.'}</p>`;
  else if (!mine.locked) foot = `<button class="primary lock" data-spy-lock>Lock in: ${esc(say(mine))}</button><p class="muted">${solo ? 'Not final yet. Change it below first if you like.' : 'Not final yet. Change it below, or lock in when the team agrees.'}</p>`;
  else foot = `<p class="decided">You are locked in: <b>${esc(say(mine))}</b></p><p class="muted">Waiting for your team. You can still change your pick below.</p>`;
  return `<div class="panel">${head}${lead}${picks}${standing}${foot}${choose}${pickTarget}</div>`;
}

function night(): string {
  const me = st!.me!;
  const g = st!.game!;
  if (!me.you.alive) return `<div class="panel"><h3>You are a ghost</h3><p class="muted">${esc(ui('ghostNight'))}</p></div>`;
  const self = me.you.id;
  const notSelf = (id: string) => id !== self;
  if (me.spyBallots) {
    // Hidden team: the team panel stays up all night, with the silencer's own pick underneath while it is open.
    const silence = me.tasks.includes('silence') ? `<div class="panel"><h3>${esc(ui('silenceTitle'))}</h3><p class="muted">${esc(ui('silenceHelp'))}</p>${targets('silence', notSelf)}</div>` : '';
    const done = me.tasks.length === 0 ? donePanel() : '';
    return teamPanel() + silence + done;
  }
  if (me.tasks.length === 0) return donePanel();
  const task = me.tasks[0];
  switch (task) {
    case 'silence':
      return `<div class="panel"><h3>${esc(ui('silenceTitle'))}</h3><p class="muted">${esc(ui('silenceHelp'))}</p>${targets('silence', notSelf)}</div>`;
    case 'audit':
      return `<div class="panel"><h3>${esc(ui('auditTitle'))}</h3><p class="muted">${esc(ui('auditHelp'))}</p>${targets('audit', notSelf)}</div>`;
    case 'protect':
      return `<div class="panel"><h3>${esc(ui('protectTitle'))}</h3><p class="muted">${esc(ui('protectHelp'))}${me.hrLastTarget ? ` Not ${esc(nameOf(me.hrLastTarget))} again.` : ''}${me.hrSelfUsed ? ' You already protected yourself once.' : ''}</p>${targets('protect', (id) => id !== me.hrLastTarget && (id !== self || !me.hrSelfUsed))}${reviveChoice(me.reviveTargets ?? [])}</div>`;
    case 'logs':
      return `<div class="panel"><h3>${esc(ui('logsTitle'))}</h3><p class="muted">${esc(ui('logsHelp'))}</p>${targets('logs', notSelf)}</div>`;
    case 'survey': {
      const n = variant('survey', narr.survey.length, `${st!.code}:${st!.gameNo}:${self}`, g.day - 1);
      return `<div class="panel"><h3>${esc(ui('surveyTitle'))}</h3><p>${esc(narr.survey[n])}</p><div class="actions">${narr.surveyAnswers[n].map((a) => `<button data-survey="${esc(a)}" data-q="${n}">${esc(a)}</button>`).join('')}</div></div>`;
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
    parts.push(`<div class="panel" style="border-color:var(--magenta)"><h3>${esc(ui('silencedPanelTitle'))}</h3><p>${esc(ui('silencedPanelHelp'))}</p><p><b>${narr.buzzwords.map(esc).join(', ')}</b></p></div>`);
  }
  if (me.you.alive) {
    if (me.you.sworn) parts.push(`<div class="panel"><p>${esc(ui('swornYours', { role: roles[me.you.sworn].name }))}</p></div>`);
    else if (swearPick) {
      parts.push(`<div class="panel confirm"><h3>${esc(ui('swearTitle'))}</h3><p>${esc(ui('swearConfirm', { role: roles[swearPick].name }))}</p>
        <div class="actions"><button class="primary" data-swear-yes="1">${esc(ui('swearYes'))}</button><button class="ghost" data-do="swear">${esc(ui('swearNo'))}</button></div></div>`);
    } else if (swearOpen) {
      const options = (Object.keys(roles) as Role[]).map((r) => `<button data-swear="${r}">${esc(roles[r].name)}</button>`).join('');
      parts.push(`<div class="panel"><h3>${esc(ui('swearTitle'))}</h3><p class="muted">${esc(ui('swearHelp'))}</p><div class="actions">${options}</div><p><button class="ghost" data-do="cancel">Cancel</button></p></div>`);
    } else parts.push(`<div class="panel"><button data-do="swear" style="width:100%">${esc(ui('swearTitle'))}</button></div>`);
  }
  return parts.join('');
}

function vote(): string {
  const me = st!.me!;
  const g = st!.game!;
  if (!me.canVote) return `<div class="panel"><p class="muted">${me.you.alive ? '' : esc(ui('ghostVoteSpent'))}</p></div>`;
  const ghostNote = !me.you.alive ? `<p><b>${esc(ui('ghostVote'))}</b> you can vote once for the rest of the game. Use it now or save it.</p>` : '';
  const pool = (id: string) => id !== me.you.id && (g.phase === 'vote' || g.tiebreakIds.includes(id));
  const current = me.myBallot === undefined ? '' : `<p class="muted">Your vote: <b>${me.myBallot ? esc(nameOf(me.myBallot)) : 'Abstain'}</b>. You can change it until voting closes.</p>`;
  return `<div class="panel"><h3>${esc(ui(g.phase === 'tiebreak' ? 'tiebreakVoteTitle' : 'votePrompt'))}</h3>${ghostNote}${current}
    ${targets('vote', pool, me.myBallot ?? null)}<p><button class="ghost ${me.myBallot === null ? 'picked' : ''}" data-vote-abstain="1" style="width:100%">Abstain</button></p></div>`;
}

/** This player's line in tonight's standings, once the lobby has played more than one game. */
function score(): string {
  const mine = st!.lobby.find((p) => p.id === st!.you);
  if (!mine || mine.games < 2) return `<p class="muted">${esc(ui('phoneEndHint'))}</p>`;
  return `<p><b>${esc(ui('phoneScore', { wins: mine.wins, games: mine.games }))}</b></p>`;
}

function ended(): string {
  const me = st!.me!;
  const g = st!.game!;
  const r = roles[me.you.role];
  const seekerWon = me.you.role === 'seeker' && g.seekerWinners.includes(me.you.id);
  const won = (r.faction === 'spies' && g.winner === 'spies') || (r.faction === 'employees' && g.winner === 'employees') || seekerWon;
  const art = artUrl(g.winner === 'spies' ? pack!.art.spiesWin : pack!.art.employeesWin);
  const mine = (g.awards ?? []).filter((a) => a.name === me.you.name);
  return `<div class="endcard ${won ? 'won' : 'lost'}" style="background-image:url(${art})"><div class="endcard-body">
      <div class="verdict">${esc(ui(seekerWon ? 'phoneSeekerWin' : won ? 'phoneWin' : 'phoneLose'))}</div>
      <p>${esc(ui(g.winner === 'spies' ? 'endSpies' : 'endEmployees'))}</p>
      <p><span class="tag ${r.faction}">${esc(ui('phoneEndRole', { role: r.name }))}</span></p>
      ${mine.map((a) => `<p class="award"><b>${esc(a.title)}</b><br><span class="muted">${esc(a.why)}</span></p>`).join('')}
    </div></div><div class="panel center">${score()}<p class="muted">${esc(ui('phoneAgainHint'))}</p></div>`;
}

/**
 * The lobby's character picker: the whole cast, with the player's own character marked and characters
 * other people hold shown as taken. A character a test bot holds can still be claimed.
 */
function castPicker(): string {
  const mine = st!.lobby.find((p) => p.id === st!.you);
  if (!mine || !pack?.portraits.length) return '';
  const cells = pack.portraits
    .map((face, i) => {
      const holder = st!.lobby.find((p) => p.face === i && !p.bot);
      const own = holder?.id === mine.id;
      const taken = !!holder && !own;
      const img = `<span class="avatar"><img src="${artUrl(`portrait-${face}`)}" alt="" onerror="this.remove()"></span>`;
      const note = own ? esc(ui('pickYou')) : taken ? esc(holder!.name) : '';
      return `<button data-face="${i}" class="${own ? 'picked' : ''}" ${taken ? 'disabled' : ''} aria-pressed="${own}">${img}<b>${esc(pack!.botNames[i] ?? '')}</b><i>${note}</i></button>`;
    })
    .join('');
  return `<div class="panel"><h3>${esc(ui('pickTitle'))}</h3><p class="muted">${esc(ui('pickHelp'))}</p><div class="cast-picker">${cells}</div></div>`;
}

function render(): void {
  if (!st || !pack || !st.me && !st.lobby.some((p) => p.id === st!.you)) {
    // The form is redrawn when the pack loads or the connection changes: keep what was typed so far.
    const typed = { code: app.querySelector<HTMLInputElement>('#code')?.value, name: app.querySelector<HTMLInputElement>('#name')?.value, focus: document.activeElement?.id };
    app.innerHTML = (offline ? OFFLINE : '') + joinForm() + (err ? `<div class="err">${esc(err)}</div>` : '');
    for (const id of ['code', 'name'] as const) {
      const el = app.querySelector<HTMLInputElement>(`#${id}`)!;
      if (typed[id] !== undefined) el.value = typed[id]!;
      if (typed.focus === id) el.focus();
    }
    const btn = app.querySelector<HTMLButtonElement>('#join')!;
    const codeIn = app.querySelector<HTMLInputElement>('#code')!;
    const nameIn = app.querySelector<HTMLInputElement>('#name')!;
    const join = () => {
      const code = (codeIn.value || '').toUpperCase().trim();
      const name = nameIn.value.trim();
      // An empty box gets the cursor instead of a trip to the server and an error.
      if (!code) return codeIn.focus();
      if (!name) return nameIn.focus();
      joining = { code, name };
      err = '';
      localStorage.removeItem('mf-seat');
      ws?.({ t: 'join', code, name });
      render();
    };
    btn.onclick = join;
    // The keyboard's own Next and Go keys work the form, so nobody has to hunt for the button.
    // Every other key must pass through untouched, or the boxes refuse typing: see onEnter.
    codeIn.onkeydown = onEnter(() => nameIn.focus());
    nameIn.onkeydown = onEnter(join);
    markEntering(app, 'phone', 'join', 500);
    keepAwake(false);
    return;
  }
  if (replaced) {
    app.innerHTML = `<div class="panel center"><h3>Your seat is open on another screen</h3><p class="muted">You can only play from one screen at a time.</p><button class="primary" id="takeback" style="width:100%">Play on this screen instead</button></div>`;
    app.querySelector<HTMLButtonElement>('#takeback')!.onclick = () => {
      replaced = false;
      send.restart();
      render();
    };
    markEntering(app, 'phone', 'replaced', 500);
    return;
  }
  const g = st.game;
  document.body.classList.toggle('night', g?.phase === 'night' && !st.intro);
  const phaseKey = g ? `ph${g.phase[0].toUpperCase()}${g.phase.slice(1)}` : '';
  const myName = st.lobby.find((p) => p.id === st!.you)?.name ?? stored()?.name ?? '';
  const myChar = characterOf(myName, idx(st.you ?? ''));
  const top = `<div class="row topbar"><span class="grow"><b>${esc(myName)}</b>${myChar && myChar !== myName ? ` <span class="tag">${esc(myChar)}</span>` : ''} <span class="muted">room ${esc(st.code)}</span></span>${g && !st.intro ? `<span class="tag phase" data-phase="${g.phase}">${esc(ui(phaseKey, { day: g.day }))}</span>` : ''}</div>`;
  let body = '';
  if (!g || !st.me) {
    body = `<div class="panel center"><h3>${esc(ui('waiting'))}</h3>${myChar ? `<div class="playing-as">${avatar(myName, idx(st.you ?? ''))}<b>${esc(ui('playingAs', { character: myChar }))}</b></div>` : ''}<p class="muted">${g && g.phase !== 'ended' ? 'A game is under way. You are in for the next one: watch the TV until then, and keep this page open.' : g ? 'You are in for the next game. Keep this page open.' : `${st.lobby.length} of ${st.minPlayers}+ players here. Waiting for the host to start. Keep this page open.`}</p>${DOTS}</div>${g ? '' : castPicker()}`;
  } else if (st.intro) {
    // The TV is telling the opening story. The role card waits, so every eye is on the big screen.
    body = `<div class="panel center intro-wait"><span class="tv-icon">📺</span><h3>${esc(ui('phoneIntroTitle'))}</h3><p class="muted">${esc(ui('phoneIntro'))}</p>${DOTS}</div>`;
  } else {
    body = roleCard();
    // Night one: the narrator tells everyone to read their role, so the phone points at the card too.
    if (g.phase === 'night' && g.day === 1 && !showRole && !seenRole) body = `<div class="panel center"><p><b>${esc(ui('roleHint'))}</b></p></div>` + body;
    if (g.phase === 'night') body += night();
    else if (g.phase === 'morning' || g.phase === 'discussion') body += day() + notes();
    else if (g.phase === 'vote' || g.phase === 'tiebreak') body += vote() + day();
    else if (g.phase === 'results') body += `<div class="panel center watch"><p class="muted">${esc(ui('resultsOnTv'))}</p>${DOTS}</div>` + notes();
    else body += ended() + notes();
  }
  // Keeps looping marks (the waiting dots) in step from one redraw to the next.
  app.style.setProperty('--now', `${-(Date.now() % 60000)}ms`);
  app.innerHTML = (offline ? OFFLINE : '') + top + (err ? `<div class="err">${esc(err)}</div>` : '') + body;
  // The screen makes an entrance when the game moves on to a new step, and stays still on every other redraw.
  markEntering(app, 'phone', !g || !st.me ? 'lobby' : st.intro ? `${st.gameNo}:intro` : `${st.gameNo}:${g.phase}:${g.day}:${st.me.you.alive}`, 500);
  // The phone stays awake while a game is being played, so nobody has to unlock it to vote.
  keepAwake(!!g && g.phase !== 'ended');
  wire();
}

/** Marks a button as tapped at once, before the server answers, so a tap never feels lost. */
function tapped(b: HTMLElement, group = '[data-target], [data-vote-abstain], [data-face], [data-survey]'): void {
  b.closest('.panel')?.querySelectorAll(group).forEach((x) => x.classList.remove('picked'));
  b.classList.add('picked', 'tapped');
}

function wire(): void {
  const rc = app.querySelector('#rolecard');
  if (rc) (rc as HTMLElement).onclick = () => ((showRole = !showRole), (seenRole = true), roleTurns++, render());
  app.querySelectorAll<HTMLButtonElement>('[data-face]').forEach((b) => (b.onclick = () => (tapped(b), send({ t: 'character', face: Number(b.dataset.face) }))));
  app.querySelectorAll<HTMLButtonElement>('[data-spy]').forEach((b) => {
    b.onclick = () => {
      const a = b.dataset.spy as SpyAction;
      spyAction = a;
      // Every hidden-team pick is sent open (tentative): the team sees it at once and it can still change.
      if (a === 'outage') act({ type: 'spy', action: 'outage', target: null, tentative: true });
      else render();
    };
  });
  app.querySelector<HTMLButtonElement>('[data-spy-lock]')?.addEventListener('click', () => {
    const mine = st?.me?.spyBallots?.find((b) => b.voter === st!.me!.you.id);
    if (mine) act({ type: 'spy', action: mine.action, target: mine.target });
  });
  app.querySelectorAll<HTMLButtonElement>('[data-target]').forEach((b) => {
    b.onclick = () => {
      const target = b.dataset.target!;
      const kind = b.dataset.kind!;
      tapped(b);
      if (kind === 'spy') act({ type: 'spy', action: spyAction ?? st!.me!.spyBallots?.find((x) => x.voter === st!.me!.you.id)?.action, target, tentative: true });
      else if (kind === 'vote') act({ type: 'vote', target });
      else act({ type: kind, target });
    };
  });
  app.querySelectorAll<HTMLButtonElement>('[data-survey]').forEach((b) => (b.onclick = () => (tapped(b), act({ type: 'survey', answer: b.dataset.survey, q: Number(b.dataset.q) }))));
  app.querySelectorAll<HTMLButtonElement>('[data-swear]').forEach((b) => {
    b.onclick = () => {
      swearPick = b.dataset.swear as Role;
      render();
    };
  });
  app.querySelector<HTMLButtonElement>('[data-swear-yes]')?.addEventListener('click', () => {
    if (swearPick) act({ type: 'swear', role: swearPick });
    swearPick = null;
  });
  app.querySelector<HTMLButtonElement>('[data-vote-abstain]')?.addEventListener('click', (e) => (tapped(e.currentTarget as HTMLElement), act({ type: 'vote', target: null })));
  app.querySelectorAll<HTMLButtonElement>('[data-do]').forEach((b) => {
    b.onclick = () => {
      swearOpen = b.dataset.do === 'swear';
      swearPick = null;
      render();
    };
  });
}

render();

// Before a room is joined, the join page wears the default pack's look.
void loadPackList().then(async ({ defaultId }) => {
  if (st || pack) return;
  const p = await loadPack(defaultId);
  if (st || pack) return;
  applyPack(p);
  pack = p;
  roles = p.roles;
  narr = p.narr;
  render();
});
