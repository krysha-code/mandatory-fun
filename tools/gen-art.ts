/**
 * Generates cartoon art with the OpenAI image API, using the approved mockups as style references.
 * Writes full-size PNGs to art-src/<pack>/ (not shipped). Run `python3 tools/optimize-art.py <pack>` afterwards
 * to produce the small WebP files the game loads from public/packs/<pack>/art/.
 *
 * Usage: OPENAI_API_KEY=... npx tsx tools/gen-art.ts [--pack <id>] [id ...]   (naming ids forces a retake of those)
 * Optional: OPENAI_IMAGE_MODEL (default gpt-image-2.6-sunburst). Prompts live in data/packs/<pack>/art-prompts.json.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

const key = process.env.OPENAI_API_KEY;
if (!key) throw new Error('Set OPENAI_API_KEY');
const model = process.env.OPENAI_IMAGE_MODEL ?? 'gpt-image-2.6-sunburst';
const args = process.argv.slice(2);
const packAt = args.indexOf('--pack');
const pack = packAt >= 0 ? args.splice(packAt, 2)[1] : 'corporate-hell';
const only = new Set(args);
/** `refs`: extra reference images for this one item (e.g. a character's portrait), sent after the style references. */
type Item = { id: string; kind: 'portrait' | 'scene'; prompt: string; refs?: string[] };
const MIME: Record<string, string> = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg' };
const spec = JSON.parse(readFileSync(`data/packs/${pack}/art-prompts.json`, 'utf8')) as {
  references: string[];
  portrait_style: string;
  scene_style: string;
  items: Item[];
};
mkdirSync(`art-src/${pack}`, { recursive: true });

async function make(item: Item): Promise<void> {
  const out = `art-src/${pack}/${item.id}.png`;
  const portrait = item.kind === 'portrait';
  const form = new FormData();
  form.append('model', model);
  form.append('prompt', `${portrait ? spec.portrait_style : spec.scene_style}\n\n${portrait ? 'Character' : 'Scene'}: ${item.prompt}`);
  form.append('size', portrait ? '1024x1024' : '1536x1024');
  form.append('quality', 'high');
  if (portrait) form.append('background', 'transparent');
  for (const ref of [...spec.references, ...(item.refs ?? [])]) form.append('image[]', new Blob([readFileSync(ref)], { type: MIME[ref.split('.').pop()!] ?? 'image/png' }), basename(ref));
  const res = await fetch('https://api.openai.com/v1/images/edits', { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: form });
  if (!res.ok) throw new Error(`${item.id}: ${res.status} ${await res.text()}`);
  const json = (await res.json()) as { data: { b64_json: string }[] };
  writeFileSync(out, Buffer.from(json.data[0].b64_json, 'base64'));
  console.log(`made ${out}`);
}

// Art that already ships (public/packs/<pack>/art) is never redrawn unless its id is named, even when art-src/ is empty.
const todo = spec.items.filter((i) => (only.size ? only.has(i.id) : !existsSync(`art-src/${pack}/${i.id}.png`) && !existsSync(`public/packs/${pack}/art/${i.id}.webp`)));
// Four at a time keeps a full run to a few minutes.
for (let i = 0; i < todo.length; i += 4) {
  const results = await Promise.allSettled(todo.slice(i, i + 4).map(make));
  for (const r of results) if (r.status === 'rejected') console.error(String(r.reason));
}
