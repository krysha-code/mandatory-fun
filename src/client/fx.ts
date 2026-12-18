/**
 * TV presentation effects: cinematic overlays, narrator voice and placeholder sound.
 * Narration plays the current pack's recorded ElevenLabs clips in public/packs/<pack>/audio/
 * (see manifest.json there), and falls back to the browser's built-in speech voice for any line
 * without a clip. A pack with a soundtrack also gets looping music: one track at a time, dropped almost to silence
 * while the narrator talks.
 */

import { preload } from './motion.ts';

let audioCtx: AudioContext | null = null;
let muted = localStorage.getItem('mf-muted') === '1';
let voice: SpeechSynthesisVoice | null = null;

export function isMuted(): boolean {
  return muted;
}

export function setMuted(m: boolean): void {
  muted = m;
  localStorage.setItem('mf-muted', m ? '1' : '0');
  if (m) hush();
  for (const t of tracks) {
    if (m) t.el.pause();
    else if (t === tune) void t.el.play().catch(() => {});
    else kill(t);
  }
}

const MUSIC_VOLUME = 0.3;
/** Music level while the narrator talks: barely there, so every word is clear. */
const MUSIC_DUCKED = 0.035;
/** Seconds for the music to drop under the narrator, and to come back afterwards. */
const DUCK_DOWN = 0.25;
const DUCK_UP = 1.4;
const CROSSFADE = 1.2;

/** One music track. Every track fades on its own timer, so one fade can never cancel another. */
interface Track {
  el: HTMLAudioElement;
  name: string;
  timer: ReturnType<typeof setInterval> | null;
}
/** Every track that is still audible: the current one plus any that are fading out. */
const tracks = new Set<Track>();
let tune: Track | null = null;
let talking = 0;

/** Glides a track's volume to `to` over about `seconds`, then calls `then`. */
function fade(t: Track, to: number, seconds: number, then?: () => void): void {
  if (t.timer) clearInterval(t.timer);
  const from = t.el.volume;
  const steps = Math.max(1, Math.round((seconds * 1000) / 40));
  let n = 0;
  t.timer = setInterval(() => {
    n++;
    t.el.volume = Math.max(0, Math.min(1, from + ((to - from) * n) / steps));
    if (n >= steps) {
      if (t.timer) clearInterval(t.timer);
      t.timer = null;
      then?.();
    }
  }, 40);
}

/** Silences a track for good and frees it. */
function kill(t: Track): void {
  if (t.timer) clearInterval(t.timer);
  t.timer = null;
  t.el.pause();
  t.el.removeAttribute('src');
  t.el.load();
  tracks.delete(t);
}

/**
 * Plays a track of the current pack's soundtrack, cross-fading from the last one. Pass null for silence.
 * Only one track is ever the current one: every other track is faded out and stopped.
 * Asking for the track that is already playing does nothing, so it is safe to call on every render.
 */
export function music(name: string | null | undefined, loop = true): void {
  const want = name ? `${packId}/${name}` : null;
  if (want === (tune?.name ?? null)) {
    if (tune && tune.el.paused && !muted && !tune.el.ended) void tune.el.play().catch(() => {});
    return;
  }
  tune = null;
  for (const old of tracks) fade(old, 0, CROSSFADE, () => kill(old));
  if (!name || !want) return;
  const el = new Audio(audioUrl(name));
  el.loop = loop;
  el.volume = 0;
  const t: Track = { el, name: want, timer: null };
  tracks.add(t);
  tune = t;
  if (!muted) void el.play().catch((e: unknown) => (e as { name?: string })?.name === 'NotAllowedError' && blockedNow());
  fade(t, talking ? MUSIC_DUCKED : MUSIC_VOLUME, CROSSFADE);
}

/** Drops the music under the narrator while they talk, and brings it back when they stop. */
function duck(on: boolean): void {
  talking = Math.max(0, talking + (on ? 1 : -1));
  if (tune) fade(tune, talking ? MUSIC_DUCKED : MUSIC_VOLUME, talking ? DUCK_DOWN : DUCK_UP);
  // A track that is on its way out leaves quickly, so it is never heard under the narrator.
  if (talking) for (const t of tracks) if (t !== tune) fade(t, 0, DUCK_DOWN, () => kill(t));
}

/** How many music tracks are audible right now (two during a cross-fade). For tests and debugging. */
export function audibleTracks(): { name: string; volume: number; paused: boolean }[] {
  return [...tracks].map((t) => ({ name: t.name, volume: t.el.volume, paused: t.el.paused }));
}

/** Browsers only allow sound after a click; call this from any host click. */
export function unlockAudio(): void {
  if (!audioCtx) audioCtx = new AudioContext();
  if (audioCtx.state === 'suspended') void audioCtx.resume();
}

function pickVoice(): SpeechSynthesisVoice | null {
  if (voice || typeof speechSynthesis === 'undefined') return voice;
  const voices = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'));
  const prefer = ['Daniel', 'Samantha', 'Google UK English Male', 'Google US English', 'Alex', 'Karen'];
  voice = prefer.map((n) => voices.find((v) => v.name.includes(n))).find(Boolean) ?? voices[0] ?? null;
  return voice;
}

let packId = 'corporate-hell';
const manifests = new Map<string, Promise<Record<string, string>>>();
let playing: HTMLAudioElement | null = null;
let speakToken = 0;

const audioUrl = (name: string) => `/packs/${packId}/audio/${name}.mp3`;

/** Points the narrator, music and cinematic art at a theme pack. */
export function setAudioPack(id: string): void {
  if (id === packId) return;
  hush();
  music(null);
  packId = id;
}

/** Clips that were actually recorded for the current pack (manifest.json, written by tools/gen-voice.ts). */
function recorded(): Promise<Record<string, string>> {
  let m = manifests.get(packId);
  if (!m) {
    m = fetch(`/packs/${packId}/audio/manifest.json`)
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}));
    manifests.set(packId, m);
  }
  return m;
}

/** Stops whatever the narrator is saying, and anything they were about to say. */
export function hush(): void {
  speakToken++;
  playing?.pause();
  playing = null;
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
}

function playClip(url: string): Promise<void> {
  return new Promise((resolve) => {
    const a = new Audio(url);
    playing = a;
    // onpause: an interrupted clip must also finish, or the music would stay ducked.
    a.onended = a.onerror = a.onpause = () => {
      if (playing === a) playing = null;
      resolve();
    };
    a.play().catch((e: unknown) => {
      if ((e as { name?: string })?.name === 'NotAllowedError') blockedNow();
      resolve();
    });
  });
}

let blocked = false;
let onBlocked: () => void = () => {};

/**
 * True when the browser refused to play sound because nobody has clicked on the page yet (it does that
 * after a reload). The TV then asks for a click instead of running the show in silence.
 */
export function audioBlocked(): boolean {
  return blocked;
}

/** Registers what to do when sound turns out to be blocked. */
export function onAudioBlocked(cb: () => void): void {
  onBlocked = cb;
}

/** Call after a click on the page: sound is allowed again, and the music picks up. */
export function audioAllowed(): void {
  blocked = false;
  if (tune && tune.el.paused && !muted) void tune.el.play().catch(() => {});
}

function blockedNow(): void {
  if (blocked) return;
  blocked = true;
  onBlocked();
}

function browserSay(text: string): Promise<void> {
  return new Promise((resolve) => {
    if (typeof speechSynthesis === 'undefined' || !text) return resolve();
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice();
    if (v) u.voice = v;
    u.rate = 1.02;
    u.pitch = 0.95;
    u.onend = u.onerror = () => resolve();
    speechSynthesis.speak(u);
  });
}

/** One thing for the narrator to say: on-screen text plus the recorded clip for it, if any. */
export interface Say {
  text: string;
  clip?: string;
  /** Extra silence after this line, in milliseconds (a dramatic pause before a name, say). */
  pause?: number;
  /** Called when this line starts, so the screen can reveal something in time with the voice. */
  onStart?: () => void;
}

/** The sentence being spoken right now finishes before anything new starts. */
let current: Promise<void> = Promise.resolve();

/**
 * Speaks narrator lines one after another. Recorded clips are used when they exist; anything
 * unrecorded falls back to the browser's built-in voice.
 *
 * A new call takes over from the last one politely: the sentence being spoken is allowed to finish,
 * the rest of the old lines are dropped, and then the new lines start. So the narrator is never cut
 * off mid-word and two lines never overlap. Call hush() first to cut the narrator off at once.
 * Resolves true when every line was spoken, false when a later call (or mute) took over.
 */
export async function speak(...lines: Say[]): Promise<boolean> {
  const token = ++speakToken;
  if (muted) return false;
  const have = await recorded();
  await current;
  if (token !== speakToken || muted) return false;
  let finish!: () => void;
  current = new Promise<void>((r) => (finish = r));
  duck(true);
  try {
    for (const l of lines) {
      if (token !== speakToken || muted) return false;
      l.onStart?.();
      if (l.clip && have[l.clip]) await playClip(audioUrl(l.clip));
      else if (l.text) await browserSay(l.text);
      if (token === speakToken) await new Promise((r) => setTimeout(r, l.pause ?? 280));
    }
    return token === speakToken;
  } finally {
    duck(false);
    finish();
  }
}

type Sting = 'stamp' | 'night' | 'chime' | 'alarm' | 'whoosh' | 'fanfare' | 'glitch';

/** Placeholder synth stingers until real sound effects are generated. */
export function sting(kind: Sting): void {
  if (muted || !audioCtx) return;
  const ctx = audioCtx;
  const t = ctx.currentTime;
  const tone = (freq: number, start: number, dur: number, type: OscillatorType = 'sine', gain = 0.15, slide?: number) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t + start);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + start + dur);
    g.gain.setValueAtTime(0.0001, t + start);
    g.gain.exponentialRampToValueAtTime(gain, t + start + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + start + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t + start);
    o.stop(t + start + dur + 0.05);
  };
  switch (kind) {
    case 'stamp':
      tone(90, 0, 0.25, 'square', 0.25, 40);
      tone(180, 0, 0.08, 'triangle', 0.2);
      break;
    case 'night':
      tone(110, 0, 1.6, 'sine', 0.12, 82);
      tone(165, 0.2, 1.4, 'sine', 0.06, 123);
      break;
    case 'chime':
      tone(784, 0, 0.5, 'sine', 0.12);
      tone(1047, 0.15, 0.6, 'sine', 0.1);
      break;
    case 'alarm':
      tone(660, 0, 0.18, 'square', 0.08);
      tone(520, 0.2, 0.18, 'square', 0.08);
      break;
    case 'whoosh':
      tone(300, 0, 0.35, 'sawtooth', 0.05, 1200);
      break;
    case 'fanfare':
      [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.4, 'triangle', 0.12));
      break;
    case 'glitch':
      for (let i = 0; i < 6; i++) tone(80 + Math.random() * 600, i * 0.07, 0.06, 'square', 0.1);
      tone(60, 0.4, 1.2, 'sawtooth', 0.12, 30);
      break;
  }
}

let cineTimer: ReturnType<typeof setTimeout> | null = null;
/** How long one cinematic picture takes to fade into the next (matches `.cine .art` in public/polish.css). */
const ART_FADE_MS = 900;

/**
 * Shows a full-screen cinematic overlay, optionally over a piece of the current pack's art.
 * It closes by itself after `ms` milliseconds at the latest; closeCinematic() closes it sooner.
 */
export function cinematic(html: string, ms: number, cls = '', art = ''): void {
  let el = document.getElementById('cine');
  if (!el) {
    el = document.createElement('div');
    el.id = 'cine';
    document.body.appendChild(el);
  }
  const showing = el.classList.contains('show');
  el.className = `cine show ${cls} ${art ? 'has-art' : ''}`;
  let arts = el.querySelector<HTMLElement>(':scope > .arts');
  if (!arts) {
    el.innerHTML = '<div class="arts"></div><div class="shade"></div><div class="cine-body"></div>';
    arts = el.querySelector<HTMLElement>(':scope > .arts')!;
  }
  // An overlay that opens afresh starts from an empty frame; one that is already up cross-fades.
  if (!showing) {
    arts.replaceChildren();
    delete arts.dataset.url;
  }
  const url = art ? `/packs/${packId}/art/${art}.webp` : '';
  if ((arts.dataset.url ?? '') !== url) {
    arts.dataset.url = url;
    const stage = arts;
    const old = Array.from(stage.children) as HTMLElement[];
    const clear = () => setTimeout(() => old.forEach((o) => o.remove()), ART_FADE_MS);
    if (url) {
      const layer = document.createElement('div');
      layer.className = 'art';
      layer.style.backgroundImage = `url(${url})`;
      stage.appendChild(layer);
      // The picture fades in over the last one only once it has loaded, so no scene ever shows half a picture.
      void preload(url).then(() => {
        if (stage.dataset.url !== url) return layer.remove();
        void layer.offsetWidth;
        layer.classList.add('in');
        clear();
      });
    } else {
      old.forEach((o) => o.classList.remove('in'));
      clear();
    }
  }
  // A fresh body element, so the words of every card make their own entrance.
  const body = document.createElement('div');
  body.className = 'cine-body';
  body.innerHTML = html;
  el.querySelector(':scope > .cine-body')!.replaceWith(body);
  // A click anywhere puts the overlay away, so it can never trap the host behind it.
  el.onclick = () => closeCinematic();
  if (cineTimer) clearTimeout(cineTimer);
  cineTimer = setTimeout(closeCinematic, ms);
}

/** The art for a cinematic, as a URL, so a screen can load it before the scene that needs it. */
export function cineArtUrl(art: string): string {
  return `/packs/${packId}/art/${art}.webp`;
}

let onClosed: () => void = () => {};

/** Registers what to do when a cinematic starts to leave, so the screen underneath can make its entrance. */
export function onCinematicClosed(cb: () => void): void {
  onClosed = cb;
}

/** Fades the cinematic overlay out, if one is showing. */
export function closeCinematic(): void {
  if (cineTimer) clearTimeout(cineTimer);
  cineTimer = null;
  const el = document.getElementById('cine');
  if (!el || !el.classList.contains('show')) return;
  el.classList.remove('show');
  el.classList.add('hide');
  onClosed();
  // Belt and braces: once the fade is over the overlay is taken out of the page's way entirely.
  cineTimer = setTimeout(() => {
    if (el.classList.contains('hide')) el.classList.add('gone');
  }, 700);
}

/** Simple confetti burst for the town's win. */
export function confetti(): void {
  // The confetti wears the current pack's colours.
  const theme = getComputedStyle(document.documentElement);
  const colors = ['--emp', '--amber', '--green', '--ink', '--magenta'].map((v) => theme.getPropertyValue(v).trim()).filter(Boolean);
  if (!colors.length) colors.push('#f4b23e');
  const host = document.createElement('div');
  host.className = 'confetti';
  for (let i = 0; i < 120; i++) {
    const p = document.createElement('i');
    p.style.left = `${Math.random() * 100}%`;
    p.style.background = colors[i % colors.length];
    p.style.animationDelay = `${Math.random() * 0.8}s`;
    p.style.animationDuration = `${2.5 + Math.random() * 2}s`;
    p.style.transform = `rotate(${Math.random() * 360}deg)`;
    host.appendChild(p);
  }
  document.body.appendChild(host);
  setTimeout(() => host.remove(), 6000);
}
