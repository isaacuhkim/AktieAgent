import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import process from 'node:process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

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

async function ensureElectronBinary() {
  const electronDir = path.resolve('node_modules/electron');
  const pathTxt = path.join(electronDir, 'path.txt');
  const distDir = path.join(electronDir, 'dist');

  if (fs.existsSync(pathTxt)) {
    const rel = fs.readFileSync(pathTxt, 'utf-8').trim();
    if (rel && fs.existsSync(path.join(distDir, rel))) {
      return;
    }
  }

  // Workaround for npm 11 allowScripts skipping postinstall and Node 24+/26
  // stream stall inside electron's legacy extract-zip/get-stream on macOS symlinks.
  console.log('[dev] Electron binary missing or incomplete; extracting verified artifact...');
  const pkg = JSON.parse(fs.readFileSync(path.join(electronDir, 'package.json'), 'utf-8'));
  const checksums = JSON.parse(fs.readFileSync(path.join(electronDir, 'checksums.json'), 'utf-8'));
  const { downloadArtifact } = require('@electron/get');

  const zipPath = await downloadArtifact({
    version: pkg.version,
    artifactName: 'electron',
    checksums,
    platform: process.platform,
    arch: process.arch,
  });

  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(distDir, { recursive: true });

  if (process.platform === 'darwin') {
    await runSyncLike('/usr/bin/ditto', ['-x', '-k', zipPath, distDir]);
    fs.writeFileSync(pathTxt, 'Electron.app/Contents/MacOS/Electron');
  } else {
    const extract = require('extract-zip');
    await extract(zipPath, { dir: distDir });
    const bin = process.platform === 'win32' ? 'electron.exe' : 'electron';
    fs.writeFileSync(pathTxt, bin);
  }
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
  await ensureElectronBinary();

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
