/**
 * Starts the real game server for a test, on a port the system picks, and always stops it again.
 *
 * Why not a fixed port: a test that was cut off (a timeout, a killed run) used to leave its server
 * behind on the fixed port. Every later run then failed to start its own server and sat waiting until
 * its timeout, which looked like a network test that "sometimes times out".
 */
import { spawn, type ChildProcess } from 'node:child_process';

export interface TestServer {
  port: number;
  stop(): void;
}

const running = new Set<ChildProcess>();
// Whatever happens to the test run, no server outlives it.
process.on('exit', () => {
  for (const p of running) p.kill('SIGKILL');
});

/** `env` adds server settings (ADMIN_KEY, CODE_SECRET). Resolves once the server says it is running; rejects (rather than hanging) if it exits or stays silent. */
export function startServer(cwd: string = process.cwd(), startMs = 20_000, env: Record<string, string> = {}): Promise<TestServer> {
  return new Promise((resolve, reject) => {
    const srv = spawn(process.execPath, ['--import', 'tsx', 'src/server/main.ts'], { cwd, env: { ...process.env, ...env, PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
    running.add(srv);
    let out = '';
    let err = '';
    const stop = () => {
      running.delete(srv);
      srv.kill();
      srv.stdout.destroy();
      srv.stderr.destroy();
    };
    const timer = setTimeout(() => {
      stop();
      reject(new Error(`server did not start within ${startMs} ms: ${err.slice(0, 400) || out.slice(0, 400)}`));
    }, startMs);
    srv.stderr.on('data', (d) => (err += String(d)));
    srv.stdout.on('data', (d) => {
      out += String(d);
      const m = /localhost:(\d+)\/tv/.exec(out);
      if (!m) return;
      clearTimeout(timer);
      resolve({ port: Number(m[1]), stop });
    });
    srv.on('exit', (code) => {
      clearTimeout(timer);
      running.delete(srv);
      reject(new Error(`server exited (code ${code}) before it was running: ${err.slice(0, 400)}`));
    });
  });
}
