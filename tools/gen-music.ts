/**
 * Generates a pack's soundtrack with ElevenLabs Music into public/packs/<pack>/audio/<id>.mp3.
 * Prompts and lengths live in data/packs/<pack>/music-prompts.json. Existing tracks are kept
 * unless you name them.
 *
 * Usage: ELEVENLABS_API_KEY=... npx tsx tools/gen-music.ts --pack <id> [track-id ...]   (naming ids forces a retake)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const key = process.env.ELEVENLABS_API_KEY;
if (!key) throw new Error('Set ELEVENLABS_API_KEY');
const args = process.argv.slice(2);
const packAt = args.indexOf('--pack');
if (packAt < 0) throw new Error('Name a pack: --pack <id>');
const pack = args.splice(packAt, 2)[1];
const only = new Set(args);
const spec = JSON.parse(readFileSync(`data/packs/${pack}/music-prompts.json`, 'utf8')) as {
  style: string;
  tracks: { id: string; seconds: number; prompt: string }[];
};
const dir = `public/packs/${pack}/audio`;
mkdirSync(dir, { recursive: true });

for (const t of spec.tracks) {
  const out = `${dir}/${t.id}.mp3`;
  if (only.size ? !only.has(t.id) : existsSync(out)) continue;
  const res = await fetch('https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128', {
    method: 'POST',
    headers: { 'xi-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({ prompt: `${spec.style}\n\n${t.prompt}`, music_length_ms: t.seconds * 1000, model_id: 'music_v1', force_instrumental: true }),
  });
  if (!res.ok) throw new Error(`${out}: ${res.status} ${await res.text()}`);
  writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  console.log(`made ${out}`);
}
