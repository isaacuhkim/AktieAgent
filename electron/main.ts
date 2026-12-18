import { app, BrowserWindow, ipcMain, safeStorage, session, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Server } from 'node:http';
import { startServer } from '../server/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ALLOWED_SECRET_KEYS = new Set(['FRED_API_KEY']);

let mainWindow: BrowserWindow | null = null;
let apiServer: Server | null = null;
const runtimeSecrets = new Map<string, string>();

function getDataDir(): string {
  const envDir = process.env.DATA_DIR?.trim();
  const dir = envDir || app.getPath('userData');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getSecretsFilePath(dataDir: string): string {
  return path.join(dataDir, 'secrets.enc.json');
}

function loadEncryptedSecrets(dataDir: string): void {
  runtimeSecrets.clear();
  if (!safeStorage.isEncryptionAvailable()) {
    return;
  }
  const filePath = getSecretsFilePath(dataDir);
  if (!fs.existsSync(filePath)) {
    return;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, string>;
    for (const [key, encoded] of Object.entries(raw)) {
      if (!ALLOWED_SECRET_KEYS.has(key) || typeof encoded !== 'string') continue;
      const decrypted = safeStorage.decryptString(Buffer.from(encoded, 'base64'));
      if (decrypted) {
        runtimeSecrets.set(key, decrypted);
      }
    }
  } catch {
    // Do not log secret contents; treat unreadable store as empty.
  }
}

function saveEncryptedSecret(dataDir: string, key: string, value: string): boolean {
  if (!ALLOWED_SECRET_KEYS.has(key)) {
    throw new Error('Unsupported secret key name');
  }
  if (!safeStorage.isEncryptionAvailable()) {
    return false;
  }
  const filePath = getSecretsFilePath(dataDir);
  let store: Record<string, string> = {};
  if (fs.existsSync(filePath)) {
    try {
      store = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, string>;
    } catch {
      store = {};
    }
  }
  const trimmed = value.trim();
  if (!trimmed) {
    delete store[key];
    runtimeSecrets.delete(key);
  } else {
    store[key] = safeStorage.encryptString(trimmed).toString('base64');
    runtimeSecrets.set(key, trimmed);
  }
  fs.writeFileSync(filePath, JSON.stringify(store, null, 2), { mode: 0o600 });
  return true;
}

function isAllowedExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function configureSecurityHeaders(allowedOrigin: string, isDev: boolean): void {
  const csp = isDev
    ? [
        "default-src 'self'",
        `script-src 'self' 'unsafe-inline' ${allowedOrigin}`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        `connect-src 'self' ${allowedOrigin} ws://127.0.0.1:5173`,
        "font-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "frame-ancestors 'none'",
      ].join('; ')
    : [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        "connect-src 'self'",
        "font-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "frame-ancestors 'none'",
      ].join('; ');

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp],
        'X-Content-Type-Options': ['nosniff'],
        'X-Frame-Options': ['DENY'],
      },
    });
  });
}

function registerIpcHandlers(dataDir: string): void {
  ipcMain.handle('app:version', () => app.getVersion());

  ipcMain.handle('app:openExternal', async (_event, rawUrl: unknown) => {
    if (typeof rawUrl !== 'string' || !isAllowedExternalUrl(rawUrl)) {
      throw new Error('Blocked non-HTTP(S) external URL');
    }
    await shell.openExternal(rawUrl);
  });

  ipcMain.handle('secrets:isAvailable', () => safeStorage.isEncryptionAvailable());

  ipcMain.handle('secrets:get', (_event, key: unknown) => {
    if (typeof key !== 'string' || !ALLOWED_SECRET_KEYS.has(key)) {
      return null;
    }
    return runtimeSecrets.get(key) ?? null;
  });

  ipcMain.handle('secrets:set', (_event, key: unknown, value: unknown) => {
    if (typeof key !== 'string' || typeof value !== 'string') {
      return false;
    }
    return saveEncryptedSecret(dataDir, key, value);
  });
}

async function createMainWindow(): Promise<void> {
  const dataDir = getDataDir();
  loadEncryptedSecrets(dataDir);
  registerIpcHandlers(dataDir);

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  const isDev = Boolean(devServerUrl);
  const devApiPort = process.env.DEV_API_PORT ? Number(process.env.DEV_API_PORT) : 0;

  const staticDir = path.resolve(__dirname, '../web');
  const sampleDir = app.isPackaged
    ? path.join(process.resourcesPath, 'data', 'sample')
    : path.resolve(__dirname, '../../data/sample');

  const started = await startServer({
    host: '127.0.0.1',
    port: Number.isFinite(devApiPort) && devApiPort > 0 ? devApiPort : 0,
    dataDir,
    sampleDir,
    staticDir: isDev ? undefined : staticDir,
    runtimeMode: 'electron',
    getSecret: (name) => runtimeSecrets.get(name) || process.env[name]?.trim() || undefined,
  });

  apiServer = started.server;
  const targetUrl = devServerUrl || `http://127.0.0.1:${started.port}`;
  const allowedOrigin = new URL(targetUrl).origin;

  configureSecurityHeaders(allowedOrigin, isDev);

  const preloadPath = path.join(__dirname, 'preload.cjs');
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#0a0c10',
    title: 'TERMINAL // Financial Desk',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    try {
      if (new URL(url).origin !== allowedOrigin) {
        event.preventDefault();
        if (isAllowedExternalUrl(url)) {
          void shell.openExternal(url);
        }
      }
    } catch {
      event.preventDefault();
    }
  });

  await mainWindow.loadURL(targetUrl);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  void createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (apiServer) {
    apiServer.close();
    apiServer = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  if (apiServer) {
    apiServer.close();
    apiServer = null;
  }
});
