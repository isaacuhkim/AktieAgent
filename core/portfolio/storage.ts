import fs from 'node:fs';
import path from 'node:path';
import type { HoldingInput, UserSettings } from '../types/index.js';
import { normalizeSymbol, validateHoldingInput } from './calculations.js';

interface StoredPortfolioFile {
  holdings: HoldingInput[];
  updatedAt?: string;
}

export const DEFAULT_WATCHLIST = [
  'AAPL',
  'MSFT',
  'NVDA',
  'AMZN',
  'GOOGL',
  'META',
  'JPM',
  'XOM',
  'SPY',
  'QQQ',
];

export const DEFAULT_SETTINGS: UserSettings = {
  autoRefreshSeconds: 0,
  watchlist: DEFAULT_WATCHLIST,
};

export class PortfolioStore {
  private readonly portfolioPath: string;
  private readonly samplePath: string;

  constructor(dataDir: string, sampleDir: string) {
    this.portfolioPath = path.join(dataDir, 'portfolio.json');
    this.samplePath = path.join(sampleDir, 'portfolio.example.json');
  }

  load(): { holdings: HoldingInput[]; isDemo: boolean } {
    if (fs.existsSync(this.portfolioPath)) {
      const parsed = this.readFileSafe(this.portfolioPath);
      if (parsed) {
        return { holdings: parsed, isDemo: false };
      }
    }

    // Demo mode: read sample file without writing to DATA_DIR/portfolio.json
    if (fs.existsSync(this.samplePath)) {
      const sample = this.readFileSafe(this.samplePath);
      if (sample) {
        return { holdings: sample, isDemo: true };
      }
    }

    return { holdings: [], isDemo: true };
  }

  save(holdings: HoldingInput[]): HoldingInput[] {
    const validated = holdings.map(validateHoldingInput);
    fs.mkdirSync(path.dirname(this.portfolioPath), { recursive: true });
    const payload: StoredPortfolioFile = {
      holdings: validated,
      updatedAt: new Date().toISOString(),
    };
    const tmpPath = `${this.portfolioPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), { mode: 0o600 });
    fs.renameSync(tmpPath, this.portfolioPath);
    return validated;
  }

  upsert(input: HoldingInput): HoldingInput[] {
    const validated = validateHoldingInput(input);
    const { holdings } = this.load();
    const next = holdings.filter((h) => normalizeSymbol(h.symbol) !== validated.symbol);
    next.push(validated);
    return this.save(next);
  }

  remove(symbol: string): HoldingInput[] {
    const target = normalizeSymbol(symbol);
    const { holdings } = this.load();
    const next = holdings.filter((h) => normalizeSymbol(h.symbol) !== target);
    return this.save(next);
  }

  private readFileSafe(filePath: string): HoldingInput[] | null {
    try {
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as StoredPortfolioFile;
      if (!Array.isArray(raw.holdings)) return null;
      const valid: HoldingInput[] = [];
      for (const item of raw.holdings) {
        try {
          valid.push(validateHoldingInput(item));
        } catch {
          // Skip malformed entries safely
        }
      }
      return valid;
    } catch {
      return null;
    }
  }
}

export class SettingsStore {
  private readonly settingsPath: string;

  constructor(dataDir: string) {
    this.settingsPath = path.join(dataDir, 'settings.json');
  }

  load(): UserSettings {
    if (!fs.existsSync(this.settingsPath)) {
      return { ...DEFAULT_SETTINGS, watchlist: [...DEFAULT_SETTINGS.watchlist] };
    }
    try {
      const raw = JSON.parse(fs.readFileSync(this.settingsPath, 'utf-8')) as Partial<UserSettings>;
      const autoRefreshSeconds =
        typeof raw.autoRefreshSeconds === 'number' &&
        Number.isFinite(raw.autoRefreshSeconds) &&
        raw.autoRefreshSeconds >= 0 &&
        raw.autoRefreshSeconds <= 3600
          ? Math.round(raw.autoRefreshSeconds)
          : DEFAULT_SETTINGS.autoRefreshSeconds;

      const watchlist = Array.isArray(raw.watchlist)
        ? Array.from(
            new Set(
              raw.watchlist
                .map((s) => (typeof s === 'string' ? normalizeSymbol(s) : ''))
                .filter((s) => s.length > 0 && s.length <= 15),
            ),
          )
        : [...DEFAULT_SETTINGS.watchlist];

      return {
        autoRefreshSeconds,
        watchlist: watchlist.length > 0 ? watchlist : [...DEFAULT_SETTINGS.watchlist],
      };
    } catch {
      return { ...DEFAULT_SETTINGS, watchlist: [...DEFAULT_SETTINGS.watchlist] };
    }
  }

  save(patch: Partial<UserSettings>): UserSettings {
    const current = this.load();
    const next: UserSettings = {
      autoRefreshSeconds:
        patch.autoRefreshSeconds !== undefined
          ? Math.max(0, Math.min(3600, Math.round(Number(patch.autoRefreshSeconds) || 0)))
          : current.autoRefreshSeconds,
      watchlist:
        patch.watchlist !== undefined
          ? Array.from(
              new Set(
                patch.watchlist
                  .map((s) => normalizeSymbol(s))
                  .filter((s) => s.length > 0 && s.length <= 15),
              ),
            )
          : current.watchlist,
    };
    if (next.watchlist.length === 0) {
      next.watchlist = [...DEFAULT_SETTINGS.watchlist];
    }
    fs.mkdirSync(path.dirname(this.settingsPath), { recursive: true });
    const tmpPath = `${this.settingsPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), { mode: 0o600 });
    fs.renameSync(tmpPath, this.settingsPath);
    return next;
  }
}
