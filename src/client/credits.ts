/**
 * The end-of-game credits the TV rolls once a game is won: a film-style crawl that finally shows how
 * the players with no night power answered the joke questions on their phones, then the cast with
 * their roles, some small print and a closing card.
 *
 * This module only draws and keeps time. src/client/tv.ts decides when the credits roll and what the
 * narrator says over them. The credits are pure decoration on top of the end screen: they never hold
 * the game up, the host can leave them at any moment, and they always take themselves off the page.
 * Design: design/credits.md.
 */
import type { PackCredits } from './common.ts';

/** The words used when a pack does not bring its own. */
export const CREDITS_DEFAULTS: PackCredits = {
  art: '',
  kicker: 'AND NOW, THE CREDITS',
  title: 'What They Did All Night',
  sub: 'Some players had no power at night. They were given questions instead. These are their answers.',
  asked: 'Night {day}',
  castTitle: 'Tonight’s cast',
  fine: ['No answers were checked for accuracy.', 'All of it was entirely off the record. Until now.'],
  end: 'The End',
  skip: 'Skip credits',
  again: 'Roll the credits',
};

/** A pack's credits words, with the defaults filled in for anything it leaves out. */
export function creditsWords(pack: Partial<PackCredits> | undefined): PackCredits {
  const w = { ...CREDITS_DEFAULTS, ...(pack ?? {}) };
  if (!Array.isArray(w.fine)) w.fine = CREDITS_DEFAULTS.fine;
  return w;
}

/** One player's card in the crawl. `avatar` and `name` are ready-made HTML (already escaped); the rest is plain text. */
export interface CreditsCard {
  avatar: string;
  name: string;
  role: string;
  /** The role's side, as a CSS class (`employees`, `spies`, `neutral`). */
  faction: string;
  answers: { day: number; question: string; answer: string }[];
}

/** One line of the cast list. `name` is ready-made HTML. */
export interface CreditsCastLine {
  name: string;
  role: string;
  faction: string;
}

/** A button on the credits, so the host never has to wait for them to end. */
export interface CreditsAction {
  label: string;
  primary?: boolean;
  run: () => void;
}

export interface CreditsOptions {
  /** URL of the picture behind the crawl. */
  art: string;
  words: PackCredits;
  /** The pack's name, on the closing card. */
  brand: string;
  cards: CreditsCard[];
  cast: CreditsCastLine[];
  /** Longest the whole thing may run, in seconds. */
  maxSeconds: number;
  /** Extra buttons next to Skip, e.g. Play again. */
  actions: CreditsAction[];
  /** Called once when the credits are over: true if they rolled to the end, false if they were left early. */
  onDone: (finished: boolean) => void;
}

/** Seconds the title card holds before the crawl starts, and the closing card holds after it. */
const TITLE_SECONDS = 4.5;
const END_SECONDS = 3.6;
/** Crawl speed, in screen heights per second, when nothing forces it to hurry. */
const SPEED = 0.095;
/** The crawl is never squeezed into less than this, however low the limit is set. */
const MIN_ROLL_SECONDS = 6;

const escText = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

let timers: ReturnType<typeof setTimeout>[] = [];
let keyHandler: ((e: KeyboardEvent) => void) | null = null;
let done: ((finished: boolean) => void) | null = null;

/** True while the credits are on screen. */
export function creditsOpen(): boolean {
  return !!document.getElementById('credits');
}

/** How long the crawl takes: its natural pace, hurried up if the whole film would pass `maxSeconds`. */
export function rollSeconds(travelScreens: number, maxSeconds: number): number {
  const natural = travelScreens / SPEED;
  const room = maxSeconds - TITLE_SECONDS - END_SECONDS;
  return Math.max(MIN_ROLL_SECONDS, Math.min(natural, room));
}

/** Builds the credits over the whole screen and starts them: title card, crawl, closing card, gone. */
export function openCredits(o: CreditsOptions): void {
  closeCredits(true);
  const w = o.words;
  const el = document.createElement('div');
  el.id = 'credits';
  el.className = 'credits show';
  el.dataset.stage = 'title';
  const card = (c: CreditsCard, i: number) => `
    <section class="credits-card ${i % 2 ? 'right' : 'left'}">
      <div class="face">${c.avatar}<div class="nm">${c.name}</div><div class="role ${escText(c.faction)}">${escText(c.role)}</div></div>
      <div class="qa">${c.answers
        .map((a) => `<div class="item"><div class="q"><span>${escText(w.asked.replaceAll('{day}', String(a.day)))}</span>${escText(a.question)}</div><div class="a">${escText(a.answer)}</div></div>`)
        .join('')}</div>
    </section>`;
  el.innerHTML = `
    <div class="credits-art" style="background-image:url(${o.art})"></div>
    <div class="credits-shade"></div>
    <div class="credits-grain"></div>
    <div class="credits-title">
      <div class="k">${escText(w.kicker)}</div>
      <div class="t">${escText(w.title)}</div>
      <p class="s">${escText(w.sub)}</p>
    </div>
    <div class="credits-window"><div class="credits-roll">
      ${o.cards.map(card).join('')}
      ${o.cast.length ? `<section class="credits-cast"><h3>${escText(w.castTitle)}</h3>${o.cast.map((c) => `<div class="row"><span class="n">${c.name}</span><i></i><span class="r ${escText(c.faction)}">${escText(c.role)}</span></div>`).join('')}</section>` : ''}
      <section class="credits-fine">${w.fine.map((f) => `<p>${escText(f)}</p>`).join('')}</section>
    </div></div>
    <div class="credits-end"><div class="e">${escText(w.end)}</div><div class="mf">MANDATORY FUN</div><div class="pk">${escText(o.brand)}</div></div>
    <div class="credits-bar top"></div><div class="credits-bar bottom"></div>
    <div class="credits-actions">${o.actions.map((a, i) => `<button type="button" class="${a.primary ? 'primary' : 'ghost'}" data-credit="${i}">${escText(a.label)}</button>`).join('')}<button type="button" class="ghost" data-credit="skip">${escText(w.skip)} <span>Esc</span></button></div>`;
  document.body.appendChild(el);
  done = o.onDone;

  const leave = () => closeCredits();
  el.querySelectorAll<HTMLButtonElement>('[data-credit]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      const a = o.actions[Number(b.dataset.credit)];
      leave();
      a?.run();
    };
  });
  keyHandler = (e) => {
    if (e.key === 'Escape') leave();
  };
  document.addEventListener('keydown', keyHandler);

  const roll = el.querySelector<HTMLElement>('.credits-roll')!;
  const win = el.querySelector<HTMLElement>('.credits-window')!;
  const screen = Math.max(1, window.innerHeight);
  // The crawl enters from under the window and leaves over its top.
  const travel = win.clientHeight + roll.scrollHeight;
  const secs = rollSeconds(travel / screen, o.maxSeconds);
  roll.style.transform = `translateY(${win.clientHeight}px)`;
  const after = (s: number, fn: () => void) => timers.push(setTimeout(fn, s * 1000));
  after(TITLE_SECONDS, () => {
    el.dataset.stage = 'roll';
    roll.animate([{ transform: `translateY(${win.clientHeight}px)` }, { transform: `translateY(${-roll.scrollHeight}px)` }], { duration: secs * 1000, easing: 'linear', fill: 'forwards' });
  });
  after(TITLE_SECONDS + secs, () => (el.dataset.stage = 'end'));
  // The clock, not the animation, ends the credits: a tab in the background still gets its end screen back.
  after(TITLE_SECONDS + secs + END_SECONDS, () => finish(true));
}

function finish(finished: boolean): void {
  const cb = done;
  done = null;
  closeCredits();
  cb?.(finished);
}

/**
 * Takes the credits off the screen: with a fade, or at once when `now` is set. Safe to call when none
 * are open. The overlay is always removed from the page, so it can never cover the end screen, and
 * whoever opened the credits is told they were left early.
 */
export function closeCredits(now = false): void {
  for (const t of timers) clearTimeout(t);
  timers = [];
  if (keyHandler) document.removeEventListener('keydown', keyHandler);
  keyHandler = null;
  const cb = done;
  done = null;
  const el = document.getElementById('credits');
  if (el) {
    if (now) el.remove();
    else {
      // The id is dropped at once, so the page counts the credits as gone while they fade.
      el.removeAttribute('id');
      el.classList.remove('show');
      el.classList.add('hide');
      setTimeout(() => el.remove(), 800);
    }
  }
  cb?.(false);
}
