/**
 * The animated story intro the TV plays when a game starts: a short film-style opening over the pack's
 * art, with weather drawn on top, a roll call of tonight's players and the title card.
 *
 * This module only draws. src/client/tv.ts decides what the narrator says and moves the stage from one
 * shot to the next in time with the voice; the server decides when the intro is over. The animation is
 * the same every time for a pack, the story told over it is not. Design: design/intro.md.
 */
import type { IntroShot } from './common.ts';

/** One player in the roll call. All strings are ready-made HTML (already escaped). */
export interface IntroCastCard {
  avatar: string;
  name: string;
  /** Tonight's standings for this seat ("2 wins"), or '' in a first game. */
  tally: string;
}

/** Everything the intro shows. Text fields are plain text and are escaped here. */
export interface IntroOptions {
  /** URL of a piece of the pack's art, by name. */
  art: (name: string) => string;
  shots: IntroShot[];
  /** The art behind the title card. */
  titleArt: string;
  /** Small line above the story title: "A NEIGHBORHOOD STORY". */
  kicker: string;
  storyTitle: string;
  /** "CHAPTER 2" and the chapter's own title. */
  chapterLabel: string;
  chapterTitle: string;
  /** "Game 2 of 4" on a replay, else ''. */
  gameLabel: string;
  castTitle: string;
  cast: IntroCastCard[];
  /** The pack's name, under MANDATORY FUN on the title card. */
  brand: string;
  skipLabel: string;
  /** The host asked to skip the intro. */
  onSkip: () => void;
}

/** The controls tv.ts uses to move the intro along. */
export interface IntroStage {
  /** Cuts to establishing shot `i` (wraps around the pack's shots). */
  shot(i: number): void;
  /** Brings on the roll call of tonight's players. */
  cast(): void;
  /** Brings on the title card. */
  title(): void;
  /** Shows a line of the narrator's story as a caption. */
  caption(text: string): void;
}

const escText = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

let stopFx: (() => void) | null = null;
let closeTimer: ReturnType<typeof setTimeout> | null = null;
let keyHandler: ((e: KeyboardEvent) => void) | null = null;

/** True while the intro is on screen. */
export function introOpen(): boolean {
  return !!document.getElementById('intro')?.classList.contains('show');
}

/** Builds the intro over the whole screen and shows its first frame: black, with the letterbox bars closing in. */
export function openIntro(o: IntroOptions): IntroStage {
  closeIntro(true);
  const el = document.createElement('div');
  el.id = 'intro';
  el.className = 'intro show';
  const shots = o.shots.length ? o.shots : [{ art: o.titleArt, fx: 'dust', move: 'push' } as IntroShot];
  el.innerHTML = `
    <div class="intro-shots">
      ${shots.map((s, i) => `<div class="intro-shot ${s.move ?? 'push'}" data-i="${i}" style="background-image:url(${o.art(s.art)})"></div>`).join('')}
      <div class="intro-shot pull" data-i="title" style="background-image:url(${o.art(o.titleArt)})"></div>
    </div>
    <canvas class="intro-fx"></canvas>
    <div class="intro-fog"><i></i><i></i></div>
    <div class="intro-scan"><i></i><b>REC</b></div>
    <div class="intro-flash"></div>
    <div class="intro-vignette"></div>
    <div class="intro-head">
      <div class="k">${escText(o.kicker)}${o.gameLabel ? ` · ${escText(o.gameLabel.toUpperCase())}` : ''}</div>
      <div class="t">${escText(o.storyTitle)}</div>
      <div class="c"><span>${escText(o.chapterLabel)}</span>${escText(o.chapterTitle)}</div>
    </div>
    <div class="intro-cast n${o.cast.length > 12 ? 16 : o.cast.length > 8 ? 12 : o.cast.length > 6 ? 8 : 6}">
      <h3>${escText(o.castTitle)}</h3>
      <div class="cards">${o.cast.map((c, i) => `<div class="c" style="--i:${i};--tilt:${((i * 37) % 7) - 3}deg">${c.avatar}<div class="nm">${c.name}</div>${c.tally ? `<div class="tally">${c.tally}</div>` : ''}</div>`).join('')}</div>
    </div>
    <div class="intro-logo">
      <div class="mf">MANDATORY FUN</div>
      <div class="pk">${escText(o.brand)}</div>
      <div class="ch"><span>${escText(o.chapterLabel)}</span>${escText(o.chapterTitle)}</div>
    </div>
    <div class="intro-bar top"></div><div class="intro-bar bottom"><p class="intro-caption"></p></div>
    <button class="intro-skip" type="button">${escText(o.skipLabel)} <span>Esc</span></button>`;
  document.body.appendChild(el);

  const skip = () => o.onSkip();
  el.querySelector<HTMLButtonElement>('.intro-skip')!.onclick = (e) => {
    e.stopPropagation();
    skip();
  };
  keyHandler = (e) => {
    if (e.key === 'Escape') skip();
  };
  document.addEventListener('keydown', keyHandler);

  const canvas = el.querySelector<HTMLCanvasElement>('.intro-fx')!;
  let fx: IntroShot['fx'] | 'none' = 'none';
  stopFx = runFx(canvas, () => fx);

  const scene = (name: string) => {
    el.dataset.scene = name;
  };
  const show = (key: string) => el.querySelectorAll<HTMLElement>('.intro-shot').forEach((s) => s.classList.toggle('on', s.dataset.i === key));
  const caption = el.querySelector<HTMLElement>('.intro-caption')!;

  let opening = -1;
  return {
    shot(i) {
      const n = ((i % shots.length) + shots.length) % shots.length;
      // The story's title sits over the opening shot only; later shots are left clear.
      if (opening < 0) opening = n;
      el.dataset.head = n === opening ? 'on' : 'off';
      if (el.dataset.scene === 'shot' && el.querySelector(`.intro-shot.on[data-i="${n}"]`)) return;
      fx = shots[n].fx ?? 'none';
      el.dataset.fx = fx;
      show(String(n));
      scene('shot');
      // The story opens with a flash, like lightning over the first frame.
      flash(el);
    },
    cast() {
      scene('cast');
    },
    title() {
      fx = 'dust';
      el.dataset.fx = 'dust';
      show('title');
      scene('title');
      flash(el);
    },
    caption(text) {
      caption.classList.remove('in');
      // Restart the fade for each new line.
      void caption.offsetWidth;
      caption.textContent = text;
      caption.classList.add('in');
    },
  };
}

function flash(el: HTMLElement): void {
  const f = el.querySelector<HTMLElement>('.intro-flash');
  if (!f) return;
  f.classList.remove('go');
  void f.offsetWidth;
  f.classList.add('go');
}

/**
 * Takes the intro off the screen. It fades out unless `now` is set. Safe to call when no intro is open,
 * and it always ends with the overlay removed from the page, so it can never cover the game.
 */
export function closeIntro(now = false): void {
  if (keyHandler) document.removeEventListener('keydown', keyHandler);
  keyHandler = null;
  if (closeTimer) clearTimeout(closeTimer);
  closeTimer = null;
  const el = document.getElementById('intro');
  if (!el) {
    stopFx?.();
    stopFx = null;
    return;
  }
  const remove = () => {
    stopFx?.();
    stopFx = null;
    el.remove();
  };
  if (now) return remove();
  // The id is dropped at once so a new intro can open while this one is still fading.
  el.removeAttribute('id');
  el.classList.remove('show');
  el.classList.add('hide');
  const stop = stopFx;
  stopFx = null;
  closeTimer = setTimeout(() => {
    stop?.();
    el.remove();
  }, 900);
}

interface Mote {
  x: number;
  y: number;
  v: number;
  s: number;
  p: number;
}

/**
 * Draws the weather over a shot on a canvas: rain streaks, floating dust in lamplight, or drifting
 * embers in fog. Purely decorative, so it uses plain chance. Returns a function that stops it.
 */
function runFx(canvas: HTMLCanvasElement, kind: () => IntroShot['fx'] | 'none'): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  let raf = 0;
  let stopped = false;
  let last = performance.now();
  const motes: Mote[] = Array.from({ length: 150 }, () => ({ x: Math.random(), y: Math.random(), v: 0.5 + Math.random(), s: 0.4 + Math.random(), p: Math.random() * 6.28 }));
  const size = () => {
    canvas.width = canvas.clientWidth;
    canvas.height = canvas.clientHeight;
  };
  size();
  window.addEventListener('resize', size);
  const frame = (now: number) => {
    if (stopped) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const w = canvas.width;
    const h = canvas.height;
    const k = kind();
    ctx.clearRect(0, 0, w, h);
    if (k === 'rain') {
      ctx.strokeStyle = 'rgba(205,220,255,.34)';
      ctx.lineWidth = Math.max(1, h / 700);
      ctx.beginPath();
      for (const m of motes) {
        m.y += dt * (1.5 + m.v * 0.9);
        m.x -= dt * 0.16;
        if (m.y > 1.05) ((m.y = -0.05), (m.x = Math.random() * 1.2));
        const len = h * (0.035 + m.s * 0.035);
        ctx.moveTo(m.x * w, m.y * h);
        ctx.lineTo(m.x * w + len * 0.11, m.y * h - len);
      }
      ctx.stroke();
    } else if (k === 'dust' || k === 'fog') {
      const ember = k === 'fog';
      const count = ember ? 46 : 90;
      for (let i = 0; i < count; i++) {
        const m = motes[i];
        m.p += dt * (0.6 + m.v);
        m.y -= dt * 0.012 * m.v * (ember ? 2.2 : 1);
        m.x += dt * 0.01 * Math.sin(m.p) + (ember ? dt * 0.012 : 0);
        if (m.y < -0.03) m.y = 1.03;
        if (m.x > 1.03) m.x = -0.03;
        const a = (0.16 + 0.34 * (0.5 + 0.5 * Math.sin(m.p * 1.7))) * (ember ? 0.9 : 1);
        ctx.fillStyle = ember ? `rgba(255,96,72,${a})` : `rgba(255,224,160,${a})`;
        ctx.beginPath();
        ctx.arc(m.x * w, m.y * h, (h / 520) * (0.6 + m.s * 1.6), 0, 6.283);
        ctx.fill();
      }
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', size);
  };
}
