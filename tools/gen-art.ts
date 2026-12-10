/**
 * Generates cartoon art with the OpenAI image API, using the approved mockups as style references.
 * Usage: OPENAI_API_KEY=... npx tsx tools/gen-art.ts [only-this-id]
 * Optional: OPENAI_IMAGE_MODEL (default gpt-image-1). Prompts live in data/art-prompts.json.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

const key = process.env.OPENAI_API_KEY;
if (!key) throw new Error('Set OPENAI_API_KEY');
const model = process.env.OPENAI_IMAGE_MODEL ?? 'gpt-image-1';
const only = process.argv[2];
const spec = JSON.parse(readFileSync('data/art-prompts.json', 'utf8')) as {
  style: string;
  references: string[];
  items: { id: string; prompt: string; size: string; transparent?: boolean }[];
};
mkdirSync('public/art', { recursive: true });

for (const item of spec.items) {
  if (only && item.id !== only) continue;
  const out = `public/art/${item.id}.png`;
  if (existsSync(out) && !only) continue;
  const form = new FormData();
  form.append('model', model);
  form.append('prompt', `${spec.style}\n\n${item.prompt}`);
  form.append('size', item.size);
  form.append('quality', 'high');
  if (item.transparent) form.append('background', 'transparent');
  for (const ref of spec.references) {
    form.append('image[]', new Blob([readFileSync(ref)], { type: 'image/png' }), basename(ref));
  }
  const res = await fetch('https://api.openai.com/v1/images/edits', { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: form });
  if (!res.ok) throw new Error(`${item.id}: ${res.status} ${await res.text()}`);
  const json = (await res.json()) as { data: { b64_json: string }[] };
  writeFileSync(out, Buffer.from(json.data[0].b64_json, 'base64'));
  console.log(`made ${out}`);
}
