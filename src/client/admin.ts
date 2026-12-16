/**
 * Playtest desk (/admin). The host's private page for choosing which role a player is dealt, so a
 * playtest with few people and many bots can put the people on the roles being tested. It attaches to
 * the TV's room as a second host screen. Nothing on the TV or the phones links here.
 * Design: design/playtest-roles.md.
 */
import qrcode from 'qrcode-generator';
import { adminKey, applyPack, avatar, connect, esc, loadPack, nameTag, setCast, type Pack, type ServerState } from './common.ts';
import { ALL_ROLES, ROLE_FACTION, type Faction, type Role } from '../engine/types.ts';

const app = document.getElementById('app')!;
const HOST_KEY = 'mf-host';
let st: ServerState | null = null;
let pack: Pack | null = null;
let err = '';
let offline = false;
/** The desk on the TV's own address, for opening on a phone. */
let phoneUrl: string | null = null;
/** Whether the running game's roles are shown. Off until asked for: they spoil the game for whoever is looking. */
let showDealt = false;

/** The room this desk belongs to: from the link (a phone), else the room the TV in this browser is hosting. */
function roomKey(): { code: string; hostToken: string } | null {
  const q = new URLSearchParams(location.search);
  if (q.get('code') && q.get('key')) {
    const k = { code: q.get('code')!, hostToken: q.get('key')! };
    try {
      sessionStorage.setItem(HOST_KEY, JSON.stringify(k));
    } catch {
      /* private browsing */
    }
    history.replaceState(null, '', location.pathname);
    return k;
  }
  try {
    return JSON.parse(sessionStorage.getItem(HOST_KEY) ?? localStorage.getItem(HOST_KEY) ?? 'null');
  } catch {
    return null;
  }
}
const key = roomKey();
const boss = adminKey();

const send = connect(
  (s) => s({ t: 'host', desk: true, code: key?.code, hostToken: key?.hostToken, adminKey: boss }),
  (m) => {
    if (m.t === 'hosted') {
      phoneUrl = m.lanJoinUrl ? `${String(m.lanJoinUrl).replace(/\/play$/, '/admin')}?code=${m.code}&key=${m.hostToken}` : null;
    }
    if (m.t === 'state') {
      st = m;
      setCast(m.lobby);
      void loadPack(m.pack).then((p) => {
        if (st?.pack !== p.id) return;
        if (pack?.id !== p.id) applyPack(p);
        pack = p;
        document.title = 'Mandatory Fun: Playtest desk';
        render();
      });
    }
    if (m.t === 'error') {
      err = m.message;
      render();
    }
  },
  (up) => {
    offline = !up;
    render();
  },
);

const FACTIONS: Faction[] = ['spies', 'employees', 'neutral'];

/** The role picker for one seat: Random first, then the pack's roles grouped by side. */
function picker(id: string, fixed: Role | undefined): string {
  const groups = FACTIONS.map((f) => {
    const opts = ALL_ROLES.filter((r) => ROLE_FACTION[r] === f)
      .map((r) => `<option value="${r}" ${fixed === r ? 'selected' : ''}>${esc(pack!.roles[r].name)}</option>`)
      .join('');
    return `<optgroup label="${esc(pack!.factions[f] ?? f)}">${opts}</optgroup>`;
  }).join('');
  return `<select data-seat="${esc(id)}" class="${fixed ? 'set' : ''}" aria-label="Role"><option value="">Random</option>${groups}</select>`;
}

/** "1 Consigliere, 1 Detective, 3 Paesani": what this game size normally deals. */
function deckLine(): string {
  const p = st!.desk?.preset;
  if (!p) return `The game needs ${st!.minPlayers} to ${st!.maxPlayers} players before it can be dealt.`;
  const parts = ALL_ROLES.filter((r) => p[r] > 0).map((r) => `${p[r]} × ${pack!.roles[r].name}`);
  return `With ${st!.lobby.length} players the game normally deals: ${parts.join(', ')}.`;
}

function phoneQr(): string {
  if (!phoneUrl) return '';
  const qr = qrcode(0, 'L');
  qr.addData(phoneUrl);
  qr.make();
  return `<div class="panel desk-phone"><div class="qr">${qr.createSvgTag({ cellSize: 3, margin: 2, scalable: true })}</div>
    <p class="muted"><b>Other people can see this screen?</b><br>Scan this with your own phone to use the desk there instead. Do not let players scan it: it controls the room.</p></div>`;
}

function render(): void {
  if (!st || !pack) {
    app.innerHTML = `<div class="panel"><h2>Playtest desk</h2><p>${esc(err || (offline ? 'Connecting to the game...' : 'Loading...'))}</p></div>`;
    return;
  }
  const d = st.desk ?? { fixed: {}, problem: null, dealt: null, preset: null };
  const g = st.game;
  const running = !!g && g.phase !== 'ended';
  const set = Object.keys(d.fixed).length;
  const rows = st.lobby
    .map((p, i) => {
      const dealt = showDealt && d.dealt?.[p.id] ? `<span class="tag ${ROLE_FACTION[d.dealt[p.id]]}">${esc(pack!.roles[d.dealt[p.id]].name)}</span>` : '';
      return `<div class="desk-row">${avatar(p.name, i)}<div class="nm grow">${nameTag(p.name, i)}${p.bot ? ' <span class="tag">bot</span>' : ''}${!p.connected ? ' <span class="tag">away</span>' : ''} ${dealt}</div>${picker(p.id, d.fixed[p.id])}</div>`;
    })
    .join('');
  app.innerHTML = `
  <header><div class="brand"><span class="mf">MANDATORY FUN</span><span class="ch">PLAYTEST DESK</span></div>
    <div class="muted">Room <b>${esc(st.code)}</b> · ${esc(pack.name)}</div></header>
  ${offline ? '<p class="tag nda">Reconnecting to the game...</p>' : ''}
  <div class="panel">
    <h3>Who gets which role</h3>
    <p class="muted">Pick a role for anyone, people or bots. Everyone left on <b>Random</b> is dealt from the remaining roles as usual.
    ${running ? 'A game is running: changes apply from the <b>next</b> game.' : 'Applies when the game starts.'} Choices stay for Play again until you clear them.</p>
    ${d.problem ? `<p class="desk-problem">${esc(d.problem)}</p>` : ''}
    ${err ? `<p class="desk-problem">${esc(err)}</p>` : ''}
    ${rows || '<p class="muted">Nobody has joined yet. Players join from the TV; add test bots there too.</p>'}
    <p class="muted small">${esc(deckLine())} The two sides keep their sizes: a role this game size does not normally deal takes the place of a plain role on the same side.</p>
    <div class="desk-actions">
      <button class="ghost" data-do="clear" ${set ? '' : 'disabled'}>Back to all random</button>
      ${d.dealt ? `<button class="ghost" data-do="dealt">${showDealt ? 'Hide this game’s roles' : 'Show this game’s roles (spoilers)'}</button>` : ''}
    </div>
  </div>
  <p class="muted small">The TV shows a small “playtest” mark while any role is fixed, so everyone knows the deal was not fully random. It never shows who got what.</p>
  ${phoneQr()}`;
  app.querySelectorAll<HTMLSelectElement>('select[data-seat]').forEach((sel) => {
    sel.onchange = () => {
      err = '';
      send({ t: 'fixRole', id: sel.dataset.seat, role: sel.value || null });
    };
  });
  app.querySelectorAll<HTMLButtonElement>('[data-do]').forEach((b) => {
    b.onclick = () => {
      if (b.dataset.do === 'clear') send({ t: 'fixClear' });
      else ((showDealt = !showDealt), render());
    };
  });
}
render();
