# Stock Terminal

A dark, dense, keyboard-driven financial terminal inspired by Bloomberg Terminal / FinCept. One TypeScript codebase runs in three modes:

1. **Dev (Electron + Vite + Express):** `npm run dev`
2. **Desktop Executable (macOS `.dmg`, Windows `.exe`/NSIS, Linux `AppImage`):** `npm run dist`
3. **Web App in Docker (`http://localhost:3000`):** `docker compose up`

> **Disclaimer:** Data may be delayed or inaccurate. Not investment advice.

---

## Architecture

This repository uses a **single-package layout** (one root `package.json` with separate `tsconfig.node.json`, `tsconfig.preload.json`, and `tsconfig.web.json`) instead of npm workspaces to avoid hoisting/symlink edge cases with `electron-builder` and multi-stage Docker images while keeping strict module boundaries (enforced by ESLint so `core/` never imports React, Express, or Electron).

```text
+-------------------------------------------------------------------+
|                   React 18 + Vite UI (web/)                       |
|   MKT | ECO | PORT | NEWS | GEO | DAILY | SET  (Ctrl/Cmd+K, 1-7)  |
+------------------------------+------------------------------------+
                               | HTTP /api/* ONLY
                               v
+-------------------------------------------------------------------+
|               Express API Server (server/app.ts)                  |
|  - In Electron: started in-process on 127.0.0.1:<random-port>     |
|  - In Docker:   serves /api/* + built dist/web/ on 0.0.0.0:3000   |
+------------------------------+------------------------------------+
                               |
                               v
+-------------------------------------------------------------------+
|             Core Domain & Data Layer (core/)                      |
|  - MemoryCache (per-endpoint TTL, in-flight dedup, stale fallback)|
|  - Rate limiter + fetch timeouts + exponential backoff retries    |
|  - Providers: Yahoo Finance | FRED API/CSV | RSS | GDELT + RSS    |
|  - Portfolio math, CSV parser, DATA_DIR storage + demo fallback   |
+------------------------------+------------------------------------+
                               |
          +--------------------+--------------------+
          v                                         v
  Electron Desktop                           Docker / Web
  - DATA_DIR = app.getPath('userData')       - DATA_DIR = /data (VOLUME)
  - API keys encrypted via OS safeStorage    - API keys via runtime env
  - contextIsolation + sandbox + strict CSP  - non-root node:22-alpine
```

---

## Dashboards & Keyboard Shortcuts

- `Ctrl/Cmd + K` — Focus command bar (`MKT`, `ECO`, `PORT`, `NEWS`, `GEO`, `DAILY`, `SET`, `REFRESH`)
- `1`–`7` — Switch directly between tabs (`1: MKT`, `2: ECO`, `3: PORT`, `4: NEWS`, `5: GEO`, `6: DAILY`, `7: SET`)
- `R` — Global Refresh All (clears server cache and refreshes active views)

| Code | Dashboard | Data Source |
| :--- | :--- | :--- |
| `MKT` | Major indices, US 10Y, DXY, gold, oil, watchlist, interactive SVG chart | `yahoo-finance2` (free, keyless) |
| `ECO` | CPI YoY, Core PCE YoY, Unemployment, Fed Funds, Real GDP, 10Y-2Y spread + sparklines + Calendar placeholder | Official FRED JSON API (optional free key) with automatic fallback to FRED public CSV (`fredgraph.csv`) |
| `PORT` | Holdings P/L table, day change, allocation chart, CRUD + CSV import/export | Local `DATA_DIR/portfolio.json` (or `DEMO` mode) + Yahoo quotes |
| `NEWS` | Deduplicated financial RSS wire filterable by watchlist/portfolio ticker | Yahoo Finance, CNBC, MarketWatch, BBC Business RSS |
| `GEO` | Geopolitical & macro headlines grouped by region and topic | GDELT DOC 2.0 API (free, keyless) + World RSS fallback |
| `DAILY` | Unified desk brief composing all 5 modules (no LLM/AI) | Composed from `/api/*` providers |

---

## Setup & Scripts

Requires **Node.js >= 22.0.0** and npm.

```bash
npm install
```

| Script | Description |
| :--- | :--- |
| `npm run dev` | Compiles `core`/`server`/`electron`, starts Vite dev server, and launches Electron with in-process Express on a random `127.0.0.1` port |
| `npm run build` | Builds `core`/`server`/`electron` (`tsc`), CommonJS preload, and Vite production bundle into `dist/` |
| `npm start` | Runs standalone Express server serving `dist/web/` (uses `HOST`, `PORT`, `DATA_DIR` env vars) |
| `npm run dist` | Builds and packages desktop installer(s) into `release/` via `electron-builder` |
| `npm run typecheck` | Type-checks `node`, `preload`, and `web` TypeScript projects |
| `npm run lint` | Runs ESLint (including `core/` isolation rules and React hooks rules) |
| `npm test` | Runs unit tests (`node:test`) covering cache TTL, portfolio P/L, and CSV parsing |

---

## Demo Mode, User Data, and Secrets

### Demo Mode
- On first run—or whenever `DATA_DIR/portfolio.json` does not exist—the app loads fictional sample holdings from [`data/sample/portfolio.example.json`](data/sample/portfolio.example.json) in a clearly labeled **DEMO** mode.
- The app **never writes** sample data to `DATA_DIR/portfolio.json` until you explicitly add, edit, delete, or import holdings.

### Where Real Data Is Stored
- **Never** inside the repository directory.
- **Electron desktop:** `DATA_DIR` defaults to `app.getPath('userData')`:
  - macOS: `~/Library/Application Support/stock-terminal/`
  - Windows: `%APPDATA%\stock-terminal\`
  - Linux: `~/.config/stock-terminal/`
- **Docker:** `DATA_DIR=/data` (mounted as a Docker volume `terminal_data`).
- Files written under `DATA_DIR`: `portfolio.json`, `settings.json`, and (Electron only) OS-encrypted `secrets.enc.json`.

### Supplying API Keys (FRED)
- **Desktop (Electron):** Open `SET` (key `7`) and enter your free FRED API key. It is encrypted with Electron `safeStorage` (OS keychain) and stored only in `DATA_DIR/secrets.enc.json`. Keys are never bundled, logged, or returned to the renderer.
- **Docker / Web:** Pass `FRED_API_KEY` as a runtime environment variable (never bake `.env` into the image):
  ```bash
  FRED_API_KEY=your_32_char_key docker compose up
  ```
- See [`.env.example`](.env.example) for all supported environment variables.

### Secret Scanning (`gitleaks`)
This repository includes [`.gitleaks.toml`](.gitleaks.toml) and [`.pre-commit-config.yaml`](.pre-commit-config.yaml):

```bash
# Install pre-commit hook (optional, requires pre-commit)
pre-commit install

# Or scan manually with gitleaks CLI
gitleaks detect --source . --config .gitleaks.toml --redact
```

---

## Docker Usage

Build and run the web version on `http://localhost:3000` with persistent volume storage at `/data`:

```bash
docker compose up --build
```

Verify persistence:
1. Open `http://localhost:3000`, switch to `PORT` (key `3`), add or edit a holding.
2. Restart with `docker compose down && docker compose up` — your portfolio persists inside the `terminal_data` volume (and DEMO mode turns off once saved).

---

## Desktop Packaging Notes (`npm run dist`)

`electron-builder.yml` defines targets for:
- **macOS:** `.dmg`
- **Windows:** NSIS `.exe` installer
- **Linux:** `AppImage`

**Cross-platform build limitations:**
- Running `npm run dist` builds the installer for your **current host OS** by default.
- Building macOS `.dmg` (and notarizing/signing) requires macOS.
- Building Windows NSIS `.exe` on macOS/Linux requires Wine (or building natively on Windows / GitHub Actions `windows-latest`).
- Building Linux `AppImage` from macOS is best done on Linux / CI (`ubuntu-latest`) to avoid native packaging discrepancies.
- Local macOS builds in this MVP use `identity: null` (unsigned) so `npm run dist` succeeds without an Apple Developer certificate; configure signing credentials before public distribution.
