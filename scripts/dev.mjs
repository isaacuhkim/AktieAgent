import { spawn } from 'node:child_process';
import net from 'node:net';
import http from 'node:http';
import process from 'node:process';

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Failed to allocate port')));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

function runSyncLike(cmd, args, env = process.env) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: 'inherit', env });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(' ')} exited with code ${code}`));
    });
    child.on('error', reject);
  });
}

function waitForUrl(url, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const probe = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timed out waiting for ${url}`));
          return;
        }
        setTimeout(probe, 250);
      });
      req.end();
    };
    probe();
  });
}

async function main() {
  console.log('[dev] Compiling TypeScript for core, server, and Electron...');
  await runSyncLike('npm', ['run', 'build:node']);
  await runSyncLike('npm', ['run', 'build:preload']);

  const apiPort = await getFreePort();
  const viteUrl = 'http://127.0.0.1:5173';
  const env = {
    ...process.env,
    API_TARGET: `http://127.0.0.1:${apiPort}`,
    DEV_API_PORT: String(apiPort),
    VITE_DEV_SERVER_URL: viteUrl,
  };

  console.log(`[dev] Starting Vite on ${viteUrl} (API proxy -> 127.0.0.1:${apiPort})`);
  const vite = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', '5173'], {
    stdio: 'inherit',
    env,
  });

  const cleanup = () => {
    if (!vite.killed) vite.kill('SIGTERM');
  };
  process.on('SIGINT', () => {
    cleanup();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    cleanup();
    process.exit(0);
  });

  await waitForUrl(viteUrl);

  console.log('[dev] Launching Electron...');
  const electron = spawn('npx', ['electron', '.'], {
    stdio: 'inherit',
    env,
  });

  electron.on('exit', (code) => {
    cleanup();
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error('[dev] Fatal error:', err);
  process.exit(1);
});
