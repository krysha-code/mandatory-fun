/**
 * TV presentation effects: cinematic overlays, narrator voice and placeholder sound.
 * Narration plays the current pack's recorded ElevenLabs clips in public/packs/<pack>/audio/
 * (see manifest.json there), and falls back to the browser's built-in speech voice for any line
 * without a clip. A pack with a soundtrack also gets looping music that ducks under the narrator.
 */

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
  if (tune) {
    if (m) tune.pause();
    else void tune.play().catch(() => {});
  }
}

const MUSIC_VOLUME = 0.32;
const MUSIC_DUCKED = 0.09;
let tune: HTMLAudioElement | null = null;
let tuneName: string | null = null;
let talking = 0;
let fadeTimer: ReturnType<typeof setInterval> | null = null;

/** Glides the music volume to `to` (and stops the old track when `then` is given). */
function fade(a: HTMLAudioElement, to: number, then?: () => void): void {
  const step = () => {
    const d = to - a.volume;
    if (Math.abs(d) < 0.02) {
      a.volume = to;
      then?.();
      return true;
    }
    a.volume = Math.max(0, Math.min(1, a.volume + Math.sign(d) * 0.02));
    return false;
  };
  if (a === tune) {
    if (fadeTimer) clearInterval(fadeTimer);
    fadeTimer = setInterval(() => step() && fadeTimer && clearInterval(fadeTimer), 40);
  } else {
    const t = setInterval(() => step() && clearInterval(t), 40);
  }
}

/**
 * Plays a track of the current pack's soundtrack, cross-fading from the last one. Pass null for silence.
 * Asking for the track that is already playing does nothing, so it is safe to call on every render.
 */
export function music(name: string | null | undefined, loop = true): void {
  const want = name ? `${packId}/${name}` : null;
  if (want === tuneName) {
    if (tune && tune.paused && !muted && !tune.ended) void tune.play().catch(() => {});
    return;
  }
  tuneName = want;
  const old = tune;
  if (old) fade(old, 0, () => old.pause());
  tune = null;
  if (!name) return;
  const a = new Audio(audioUrl(name));
  a.loop = loop;
  a.volume = 0;
  tune = a;
  if (!muted) void a.play().catch(() => {});
  fade(a, talking ? MUSIC_DUCKED : MUSIC_VOLUME);
}

/** Lowers the music while the narrator talks. */
function duck(on: boolean): void {
  talking = Math.max(0, talking + (on ? 1 : -1));
  if (tune) fade(tune, talking ? MUSIC_DUCKED : MUSIC_VOLUME);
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

/** Stops whatever the narrator is saying. */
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
    a.onended = a.onerror = a.onpause = () => resolve();
    a.play().catch(() => resolve());
  });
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
}

/**
 * Speaks narrator lines one after another. Recorded clips are used when they exist;
 * anything unrecorded falls back to the browser's built-in voice. A new call interrupts the last.
 */
export async function speak(...lines: Say[]): Promise<void> {
  hush();
  if (muted) return;
  const token = speakToken;
  const have = await recorded();
  duck(true);
  try {
    for (const l of lines) {
      if (token !== speakToken || muted) return;
      if (l.clip && have[l.clip]) await playClip(audioUrl(l.clip));
      else await browserSay(l.text);
      if (token === speakToken) await new Promise((r) => setTimeout(r, 250));
    }
  } finally {
    duck(false);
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

/** Shows a full-screen cinematic overlay for `ms` milliseconds, optionally over a piece of the current pack's art. */
export function cinematic(html: string, ms: number, cls = '', art = ''): void {
  let el = document.getElementById('cine');
  if (!el) {
    el = document.createElement('div');
    el.id = 'cine';
    document.body.appendChild(el);
  }
  el.className = `cine show ${cls} ${art ? 'has-art' : ''}`;
  el.innerHTML = `${art ? `<div class="art" style="background-image:url(/packs/${packId}/art/${art}.webp)"></div><div class="shade"></div>` : ''}<div class="cine-body">${html}</div>`;
  if (cineTimer) clearTimeout(cineTimer);
  cineTimer = setTimeout(() => {
    el!.className = `cine hide ${cls} ${art ? 'has-art' : ''}`;
  }, ms);
}

/** Simple confetti burst for the Employee win. */
export function confetti(): void {
  const colors = ['#4aa3ff', '#f4b23e', '#3fbf7f', '#f5f3ee', '#d65ce6'];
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
