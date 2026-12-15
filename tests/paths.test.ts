/**
 * The game must start from any folder, including one with a space in its name: macOS names a second
 * download "mandatory-fun-main 2". Found in Kris's playtest setup, Dec 12, 2026.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const PORT = 3997;

test('the server starts and serves files from a folder with a space in its name', { timeout: 30_000 }, async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'mf-')), 'mandatory fun 2');
  for (const part of ['src', 'data', 'public', 'package.json', 'tsconfig.json']) cpSync(join(ROOT, part), join(dir, part), { recursive: true });
  symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'), 'dir');
  const srv = spawn(process.execPath, ['--import', 'tsx', 'src/server/main.ts'], { cwd: dir, env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'pipe'] });
  let errors = '';
  srv.stderr.on('data', (d) => (errors += String(d)));
  try {
    const up = await new Promise<boolean>((resolve) => {
      srv.stdout.on('data', (d) => String(d).includes('running') && resolve(true));
      srv.on('exit', () => resolve(false));
    });
    assert.ok(up, `server did not start: ${errors.slice(0, 400)}`);
    for (const path of ['/tv', '/play', '/data/balance.json', '/data/packs/index.json', '/style.css']) {
      const res = await fetch(`http://localhost:${PORT}${path}`);
      assert.equal(res.status, 200, path);
    }
    assert.equal((await fetch(`http://localhost:${PORT}/..%2F..%2Fpackage.json`)).status === 200, false, 'no reading outside public and data');
  } finally {
    srv.kill();
    rmSync(join(dir, '..'), { recursive: true, force: true });
  }
});
