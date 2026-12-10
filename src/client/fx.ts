/**
 * TV presentation effects: cinematic overlays, narrator voice and placeholder sound.
 * Narration uses pre-generated audio files when present (public/audio/<key>.mp3),
 * else the browser's built-in speech voice as a stand-in.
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
  if (m) speechSynthesis?.cancel();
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

const audioCache = new Map<string, boolean>();

/** Speaks a narrator line. `clip` names a pre-generated file to prefer, if it exists. */
export async function speak(text: string, clip?: string): Promise<void> {
  if (muted || !text) return;
  speechSynthesis?.cancel();
  if (clip) {
    const url = `/audio/${clip}.mp3`;
    if (!audioCache.has(url)) audioCache.set(url, await fetch(url, { method: 'HEAD' }).then((r) => r.ok).catch(() => false));
    if (audioCache.get(url)) {
      const a = new Audio(url);
      void a.play().catch(() => undefined);
      return;
    }
  }
  if (typeof speechSynthesis === 'undefined') return;
  const u = new SpeechSynthesisUtterance(text);
  const v = pickVoice();
  if (v) u.voice = v;
  u.rate = 1.02;
  u.pitch = 0.95;
  speechSynthesis.speak(u);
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

/** Shows a full-screen cinematic overlay for `ms` milliseconds. */
export function cinematic(html: string, ms: number, cls = ''): void {
  let el = document.getElementById('cine');
  if (!el) {
    el = document.createElement('div');
    el.id = 'cine';
    document.body.appendChild(el);
  }
  el.className = `cine show ${cls}`;
  el.innerHTML = html;
  if (cineTimer) clearTimeout(cineTimer);
  cineTimer = setTimeout(() => {
    el!.className = `cine hide ${cls}`;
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
