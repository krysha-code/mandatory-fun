/**
 * The game must start from any folder, including one with a space in its name: macOS names a second
 * download "mandatory-fun-main 2". Found in Kris's playtest setup, Dec 12, 2026.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './server-harness.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

test('the server starts and serves files from a folder with a space in its name', { timeout: 30_000 }, async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'mf-')), 'mandatory fun 2');
  // The code and data are copied; the 190 MB of art and audio is linked, which keeps this test quick.
  for (const part of ['src', 'data', 'package.json', 'tsconfig.json']) cpSync(join(ROOT, part), join(dir, part), { recursive: true });
  symlinkSync(join(ROOT, 'public'), join(dir, 'public'), 'dir');
  symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'), 'dir');
  let srv: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    srv = await startServer(dir);
    const port: number = srv.port;
    for (const path of ['/tv', '/play', '/data/balance.json', '/data/packs/index.json', '/style.css']) {
      const res = await fetch(`http://localhost:${port}${path}`);
      assert.equal(res.status, 200, path);
    }
    assert.equal((await fetch(`http://localhost:${port}/..%2F..%2Fpackage.json`)).status === 200, false, 'no reading outside public and data');
  } finally {
    srv?.stop();
    rmSync(join(dir, '..'), { recursive: true, force: true });
  }
});
