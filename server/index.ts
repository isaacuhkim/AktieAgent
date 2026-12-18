import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const host = process.env.HOST?.trim() || '0.0.0.0';
const port = Number(process.env.PORT || 3000);
const dataDir = process.env.DATA_DIR?.trim() || '/data';
const sampleDir = path.resolve(__dirname, '../../data/sample');
const staticDir = path.resolve(__dirname, '../web');

fs.mkdirSync(dataDir, { recursive: true });

startServer({
  host,
  port: Number.isFinite(port) && port > 0 ? port : 3000,
  dataDir,
  sampleDir,
  staticDir,
  runtimeMode: 'web',
  getSecret: (key) => process.env[key]?.trim() || undefined,
})
  .then(({ host: boundHost, port: boundPort }) => {
    console.log(`[server] Financial Terminal listening on http://${boundHost}:${boundPort}`);
  })
  .catch((err) => {
    console.error('[server] Failed to start:', err);
    process.exit(1);
  });
