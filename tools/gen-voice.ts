/**
 * Generates narrator clips with ElevenLabs into public/audio/<key>-<index>.mp3.
 * Only lines without {placeholders} are pre-recorded; name lines use the browser voice.
 * Usage: ELEVENLABS_API_KEY=... npx tsx tools/gen-voice.ts [--force]
 * Optional: ELEVENLABS_VOICE_ID (default: George), ELEVENLABS_MODEL (default: eleven_multilingual_v2)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const key = process.env.ELEVENLABS_API_KEY;
if (!key) throw new Error('Set ELEVENLABS_API_KEY');
const voice = process.env.ELEVENLABS_VOICE_ID ?? 'JBFqnCBsd6RMkjVDRZzb';
const model = process.env.ELEVENLABS_MODEL ?? 'eleven_multilingual_v2';
const force = process.argv.includes('--force');
const narr = JSON.parse(readFileSync('data/narration.json', 'utf8')) as Record<string, unknown>;
const SKIP = new Set(['surveyAnswers', 'buzzwords', 'survey']);
mkdirSync('public/audio', { recursive: true });

let made = 0;
let chars = 0;
for (const [k, list] of Object.entries(narr)) {
  if (SKIP.has(k) || !Array.isArray(list)) continue;
  for (const [i, text] of (list as string[]).entries()) {
    if (text.includes('{')) continue;
    const out = `public/audio/${k}-${i}.mp3`;
    if (existsSync(out) && !force) continue;
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({ text, model_id: model, voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.35 } }),
    });
    if (!res.ok) throw new Error(`${out}: ${res.status} ${await res.text()}`);
    writeFileSync(out, Buffer.from(await res.arrayBuffer()));
    made++;
    chars += text.length;
    console.log(`made ${out}`);
  }
}
console.log(`Done: ${made} clips, ${chars} characters used.`);
