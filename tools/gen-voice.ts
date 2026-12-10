/**
 * Records every narrator line in data/narration.json with ElevenLabs into public/audio/<key>-<index>.mp3,
 * and writes public/audio/manifest.json (clip -> hash of the text it was recorded from).
 * A clip is re-recorded automatically when its line changes. Spoken lines never contain player names.
 *
 * Usage: ELEVENLABS_API_KEY=... npx tsx tools/gen-voice.ts [--force] [only-this-clip ...]
 * Optional: ELEVENLABS_VOICE_ID (default: Brian), ELEVENLABS_MODEL (default: eleven_v4)
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

/** Keys in narration.json that are on-screen only, never spoken. */
export const UNSPOKEN = new Set(['surveyAnswers', 'buzzwords', 'survey']);

/** Lists every spoken clip as [clip id, raw line with audio tags]. */
export function spokenLines(narr: Record<string, unknown>): [string, string][] {
  const out: [string, string][] = [];
  for (const [k, list] of Object.entries(narr)) {
    if (k.startsWith('_') || UNSPOKEN.has(k) || !Array.isArray(list)) continue;
    (list as string[]).forEach((text, i) => {
      if (!text.includes('{')) out.push([`${k}-${i}`, text]);
    });
  }
  return out;
}

export const textHash = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 12);

async function main(): Promise<void> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error('Set ELEVENLABS_API_KEY');
  const voice = process.env.ELEVENLABS_VOICE_ID ?? 'nPczCjzI2devNBz1zQrb';
  const model = process.env.ELEVENLABS_MODEL ?? 'eleven_v4';
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const only = new Set(args.filter((a) => !a.startsWith('--')));
  const narr = JSON.parse(readFileSync('data/narration.json', 'utf8')) as Record<string, unknown>;
  mkdirSync('public/audio', { recursive: true });
  const manifestPath = 'public/audio/manifest.json';
  const manifest: Record<string, string> = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};

  let made = 0;
  let chars = 0;
  const lines = spokenLines(narr);
  for (const [clip, text] of lines) {
    if (only.size && !only.has(clip)) continue;
    const out = `public/audio/${clip}.mp3`;
    const h = textHash(text);
    if (!force && !only.size && existsSync(out) && manifest[clip] === h) continue;
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({ text, model_id: model, voice_settings: { stability: 0.4, similarity_boost: 0.8 } }),
    });
    if (!res.ok) throw new Error(`${out}: ${res.status} ${await res.text()}`);
    writeFileSync(out, Buffer.from(await res.arrayBuffer()));
    manifest[clip] = h;
    made++;
    chars += text.length;
    console.log(`made ${out}`);
  }
  // Drop clips whose line no longer exists.
  const live = new Set(lines.map(([c]) => c));
  for (const c of Object.keys(manifest)) if (!live.has(c)) delete manifest[c];
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(`Done: ${made} clips, ${chars} characters used.`);
}

if (process.argv[1]?.endsWith("gen-voice.ts")) await main();
