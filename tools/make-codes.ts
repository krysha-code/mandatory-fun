/**
 * Prints unlock codes for an expansion, one per line, to hand to a checkout service or a friend.
 *   CODE_SECRET=... npm run codes -- --count 20 [--expansion worlds-1]
 * The secret must be the one the game server runs with, or the codes will not be accepted.
 * Design: design/store.md.
 */
import { fileURLToPath } from 'node:url';
import { loadPacks } from '../src/server/packs.ts';
import { loadStore, makeCode } from '../src/server/store.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const secret = process.env.CODE_SECRET ?? '';
const store = loadStore(root, loadPacks(root));
const expansion = arg('expansion') ?? store.expansions[0]?.id;
const count = Math.max(1, Math.min(10_000, Number(arg('count') ?? 1) || 1));

if (!secret) {
  console.error('Set CODE_SECRET first, to the same value the game server uses. Example:\n  CODE_SECRET=my-long-secret npm run codes -- --count 20');
  process.exit(1);
}
if (!store.expansions.some((x) => x.id === expansion)) {
  console.error(`No expansion "${expansion}" in data/store.json. There: ${store.expansions.map((x) => x.id).join(', ') || 'none'}`);
  process.exit(1);
}
for (let i = 0; i < count; i++) console.log(makeCode(secret, expansion));
