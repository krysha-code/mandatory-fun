// Pack content audit: lists what a pack is missing compared with what the screens ask for.
// Observations only (missing keys, missing files, loudness numbers); it judges nothing.
// Usage: node tools/audit-packs.mjs [--loudness]
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const J = (p) => JSON.parse(readFileSync(p, 'utf8'));
const index = J('data/packs/index.json');
const balance = J('data/balance.json');
const src = ['src/client/tv.ts', 'src/client/play.ts', 'src/client/common.ts', 'src/client/fx.ts', ...readdirSync('src/client').filter((f) => !['tv.ts', 'play.ts', 'common.ts', 'fx.ts'].includes(f) && f.endsWith('.ts')).map((f) => `src/client/${f}`)].map((f) => readFileSync(f, 'utf8')).join('\n');
const uniq = (re) => [...new Set([...src.matchAll(re)].map((m) => m[1]))];
// Keys only a pack with that rule switched on needs (see OPTIONAL in tests/packs.test.ts).
const OPTIONAL = new Set(['reviveTitle', 'reviveHelp', 'revivedNote', 'revived']);
const uiKeys = uniq(/\bui(?:Html)?\(\s*'([A-Za-z0-9_]+)'/g);
const nlKeys = uniq(/\bnl\(\s*'([A-Za-z0-9_]+)'/g);
const loud = process.argv.includes('--loudness');
const lufs = (file) => {
  const out = String(spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr ?? '');
  const m = [...out.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop();
  return m ? Number(m[1]) : null;
};
console.log(`screens use ${uiKeys.length} ui keys and ${nlKeys.length} narration keys by name`);
for (const id of index.packs) {
  const dir = `data/packs/${id}`;
  const pack = J(`${dir}/pack.json`), narr = J(`${dir}/narration.json`), roles = J(`${dir}/roles.json`);
  const pub = `public/packs/${id}`;
  const out = [];
  const needsOptional = !!pack.rules?.protectorRevive;
  const missUi = uiKeys.filter((k) => !(k in pack.ui) && (needsOptional || !OPTIONAL.has(k)));
  if (missUi.length) out.push(`ui keys used by the screens but not in pack.json: ${missUi.join(', ')}`);
  const missNl = nlKeys.filter((k) => (needsOptional || !OPTIONAL.has(k)) && (!Array.isArray(narr[k]) || !narr[k].length || narr[k].some((l) => !String(l).trim())));
  if (missNl.length) out.push(`narration keys the TV speaks that are missing or empty: ${missNl.join(', ')}`);
  const art = new Set(readdirSync(`${pub}/art`).map((f) => f.replace(/\.webp$/, '')));
  const want = [];
  const a = pack.art;
  for (const [k, v] of Object.entries(a)) if (k !== 'characterDeaths') for (const n of [v].flat()) want.push(n);
  for (const f of a.characterDeaths ?? []) want.push(`death-${f}`);
  for (const f of pack.portraits) want.push(`portrait-${f}`);
  for (const s of pack.intro?.shots ?? []) for (const v of Object.values(s)) if (typeof v === 'string' && art.has(v) === false && /^[a-z0-9-]+$/.test(v) && v.includes('-')) want.push(v);
  const missArt = [...new Set(want)].filter((n) => typeof n === 'string' && !art.has(n));
  if (missArt.length) out.push(`art named in pack.json but not on disk: ${missArt.join(', ')}`);
  if (pack.portraits.length !== pack.botNames.length) out.push(`portraits (${pack.portraits.length}) and botNames (${pack.botNames.length}) differ`);
  const seats = pack.players?.maxPlayers ?? balance.maxPlayers;
  if (pack.portraits.length < seats) out.push(`only ${pack.portraits.length} characters for up to ${seats} players`);
  for (const [n, preset] of Object.entries(pack.players?.presets ?? {})) {
    const dealt = Object.entries(preset).reduce((a, [k, v]) => (k.startsWith('_') ? a : a + v), 0);
    if (dealt !== Number(n)) out.push(`players.presets[${n}] deals ${dealt} roles`);
  }
  for (let n = balance.maxPlayers + 1; n <= seats; n++) if (!pack.players?.presets?.[n]) out.push(`no role deal for ${n} players`);
  const noDeath = pack.portraits.filter((f) => !(a.characterDeaths ?? []).includes(f));
  if (noDeath.length) out.push(`characters without their own death scene: ${noDeath.join(', ')}`);
  const manifest = existsSync(`${pub}/audio/manifest.json`) ? J(`${pub}/audio/manifest.json`) : {};
  for (const [kind] of Object.entries(narr.cast ?? {})) for (const f of pack.portraits) if (!manifest[`cast-${kind}-${f}`]) out.push(`no clip cast-${kind}-${f}`);
  for (const r of Object.keys(roles)) if (narr.reveal && !narr.reveal[r]) out.push(`no reveal line for role ${r}`);
  for (const k of nlKeys) (narr[k] ?? []).forEach((_, i) => { if (!manifest[`${k}-${i}`]) out.push(`no clip ${k}-${i}`); });
  if ((narr.survey ?? []).length !== (narr.surveyAnswers ?? []).length) out.push(`survey has ${narr.survey?.length} questions but ${narr.surveyAnswers?.length} answer sets`);
  for (const [slot, name] of Object.entries(pack.music ?? {})) if (!existsSync(`${pub}/audio/${name}.mp3`)) out.push(`music ${slot} -> ${name}.mp3 missing`);
  for (const slot of ['lobby', 'night', 'day', 'spiesWin', 'employeesWin']) if (!pack.music?.[slot]) out.push(`no music for ${slot}`);
  for (const r of Object.keys(roles)) for (const f of ['name', 'faction', 'ability', 'goal', 'flavor']) if (!roles[r][f]) out.push(`role ${r} has no ${f}`);
  console.log(`\n== ${id} (${pack.name}): ${out.length ? '' : 'nothing missing'}`);
  for (const o of out) console.log('  - ' + o);
  console.log(`  counts: ${Object.keys(manifest).length} clips, ${art.size} art files, ${narr.survey?.length} survey questions, ${Object.keys(narr.stories ?? {}).length || (narr.stories?.length ?? 0)} stories, rules ${JSON.stringify(pack.rules ?? {})}`);
  if (loud) {
    const m = Object.entries(pack.music ?? {}).map(([slot, name]) => `${slot} ${lufs(`${pub}/audio/${name}.mp3`)}`);
    console.log(`  music loudness (LUFS): ${m.join(', ')}`);
    const sample = Object.keys(manifest).filter((c) => /^(intro|orientation|night|discussion|vote|fired|offboarded|spyWin|employeeWin)-0$/.test(c));
    const vals = sample.map((c) => lufs(`${pub}/audio/${c}.mp3`)).filter((v) => v !== null);
    console.log(`  narrator loudness (LUFS) over ${vals.length} clips: mean ${(vals.reduce((x, y) => x + y, 0) / vals.length).toFixed(1)}, min ${Math.min(...vals)}, max ${Math.max(...vals)}`);
  }
}
