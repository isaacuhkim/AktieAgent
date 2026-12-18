import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import fs from 'node:fs';
import { MemoryCache } from '../core/cache/memoryCache.js';
import {
  calculatePortfolio,
  normalizeSymbol,
  parseHoldingsCsv,
  serializeHoldingsCsv,
} from '../core/portfolio/calculations.js';
import { PortfolioStore, SettingsStore } from '../core/portfolio/storage.js';
import { YahooMarketProvider } from '../core/providers/yahooMarketProvider.js';
import { FredEconomicProvider } from '../core/providers/fredEconomicProvider.js';
import { RssNewsProvider } from '../core/providers/rssNewsProvider.js';
import { GdeltGeoProvider } from '../core/providers/gdeltGeoProvider.js';
import type {
  MarketDataProvider,
  EconomicDataProvider,
  NewsDataProvider,
  GeopoliticsDataProvider,
} from '../core/providers/interfaces.js';
import type {
  ChartRange,
  DailyBriefResponse,
  EcoResponse,
  GeoResponse,
  HealthResponse,
  HoldingInput,
  MarketQuote,
  MarketSnapshot,
  NewsResponse,
  PortfolioSummary,
  ProviderStatus,
  SettingsResponse,
} from '../core/types/index.js';

export interface ServerOptions {
  host: string;
  port: number;
  dataDir: string;
  sampleDir: string;
  staticDir?: string;
  runtimeMode: 'electron' | 'web';
  getSecret?: (key: string) => string | undefined;
  providers?: {
    market?: MarketDataProvider;
    economic?: EconomicDataProvider;
    news?: NewsDataProvider;
    geo?: GeopoliticsDataProvider;
  };
}

export interface StartedServer {
  server: http.Server;
  port: number;
  host: string;
}

const TTL_MARKET_MS = 45 * 1000;
const TTL_CHART_MS = 5 * 60 * 1000;
const TTL_ECO_MS = 30 * 60 * 1000;
const TTL_NEWS_MS = 3 * 60 * 1000;
const TTL_GEO_MS = 5 * 60 * 1000;
const VALID_RANGES = new Set<ChartRange>(['1M', '3M', '6M', '1Y']);

export function createApp(options: ServerOptions): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // Strict security headers for web/Docker mode
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (options.runtimeMode === 'web') {
      res.setHeader(
        'Content-Security-Policy',
        [
          "default-src 'self'",
          "script-src 'self'",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data:",
          "connect-src 'self'",
          "font-src 'self'",
          "object-src 'none'",
          "base-uri 'self'",
          "frame-ancestors 'none'",
        ].join('; '),
      );
    }
    next();
  });

  const startedAt = Date.now();
  const cache = new MemoryCache();
  const portfolioStore = new PortfolioStore(options.dataDir, options.sampleDir);
  const settingsStore = new SettingsStore(options.dataDir);
  const marketProvider: MarketDataProvider =
    options.providers?.market ?? new YahooMarketProvider();
  const ecoProvider: EconomicDataProvider =
    options.providers?.economic ?? new FredEconomicProvider();
  const newsProvider: NewsDataProvider = options.providers?.news ?? new RssNewsProvider();
  const geoProvider: GeopoliticsDataProvider = options.providers?.geo ?? new GdeltGeoProvider();

  const providerHealth: Record<string, ProviderStatus> = {
    market: { ok: true },
    economic: { ok: true },
    news: { ok: true },
    geo: { ok: true },
  };

  const markOk = (name: string) => {
    providerHealth[name] = { ok: true, lastSuccessAt: new Date().toISOString() };
  };
  const markErr = (name: string, err: unknown) => {
    providerHealth[name] = {
      ...providerHealth[name],
      ok: false,
      lastError: err instanceof Error ? err.message : 'Provider error',
    };
  };

  const getFredKey = () => options.getSecret?.('FRED_API_KEY') ?? process.env.FRED_API_KEY?.trim();

  async function fetchMarket(forceRefresh = false): Promise<MarketSnapshot> {
    const settings = settingsStore.load();
    const cacheKey = `market:${settings.watchlist.join(',')}`;
    try {
      const data = await cache.getOrFetch(
        cacheKey,
        TTL_MARKET_MS,
        () => marketProvider.getSnapshot(settings.watchlist),
        { forceRefresh, staleOnError: true },
      );
      markOk('market');
      return data;
    } catch (err) {
      markErr('market', err);
      return {
        indices: [],
        macro: [],
        watchlist: [],
        updatedAt: new Date().toISOString(),
        source: marketProvider.name,
        warnings: [`Market provider unavailable: ${err instanceof Error ? err.message : 'error'}`],
      };
    }
  }

  async function fetchPortfolio(forceRefresh = false): Promise<PortfolioSummary> {
    const { holdings, isDemo } = portfolioStore.load();
    const symbols = holdings.map((h) => h.symbol);
    const warnings: string[] = [];
    const quotesMap = new Map<string, MarketQuote>();

    if (symbols.length > 0) {
      const cacheKey = `port-quotes:${symbols.slice().sort().join(',')}`;
      try {
        const quotes = await cache.getOrFetch(
          cacheKey,
          TTL_MARKET_MS,
          () => marketProvider.getQuotes(symbols, 'watchlist'),
          { forceRefresh, staleOnError: true },
        );
        for (const q of quotes) {
          quotesMap.set(q.symbol.toUpperCase(), q);
        }
        markOk('market');
      } catch (err) {
        markErr('market', err);
        warnings.push('Live prices unavailable; displaying cost basis valuation');
      }
    }

    const summary = calculatePortfolio(holdings, quotesMap, isDemo, warnings);
    const unavailable = summary.holdings.filter((h) => h.priceUnavailable).length;
    if (unavailable > 0 && warnings.length === 0) {
      summary.warnings.push(`${unavailable} holding(s) missing live price; cost basis used`);
    }
    return summary;
  }

  async function fetchEconomic(forceRefresh = false): Promise<EcoResponse> {
    const apiKey = getFredKey();
    const keyTag = apiKey ? 'api' : 'nokey';
    try {
      const data = await cache.getOrFetch(
        `eco:${keyTag}`,
        TTL_ECO_MS,
        () => ecoProvider.getIndicators(apiKey),
        { forceRefresh, staleOnError: true },
      );
      if (data.fredMode === 'degraded') {
        markErr('economic', new Error('All FRED series failed'));
      } else {
        markOk('economic');
      }
      return data;
    } catch (err) {
      markErr('economic', err);
      return {
        indicators: [],
        fredMode: 'degraded',
        calendarPlaceholder: true,
        calendarNote: 'Economic calendar placeholder (no free keyless calendar provider).',
        updatedAt: new Date().toISOString(),
        warnings: [`Economic provider failed: ${err instanceof Error ? err.message : 'error'}`],
      };
    }
  }

  async function fetchNews(forceRefresh = false): Promise<NewsResponse> {
    const settings = settingsStore.load();
    const { holdings } = portfolioStore.load();
    const trackSymbols = Array.from(
      new Set([...settings.watchlist, ...holdings.map((h) => h.symbol)]),
    ).sort();
    const cacheKey = `news:${trackSymbols.join(',')}`;

    try {
      const data = await cache.getOrFetch(
        cacheKey,
        TTL_NEWS_MS,
        () => newsProvider.getNews(trackSymbols),
        { forceRefresh, staleOnError: true },
      );
      markOk('news');
      return data;
    } catch (err) {
      markErr('news', err);
      return {
        items: [],
        sources: [],
        availableSymbols: trackSymbols,
        updatedAt: new Date().toISOString(),
        warnings: [`News feeds unavailable: ${err instanceof Error ? err.message : 'error'}`],
      };
    }
  }

  async function fetchGeo(forceRefresh = false): Promise<GeoResponse> {
    try {
      const data = await cache.getOrFetch(
        'geo:all',
        TTL_GEO_MS,
        () => geoProvider.getGeopolitics(),
        { forceRefresh, staleOnError: true },
      );
      markOk('geo');
      return data;
    } catch (err) {
      markErr('geo', err);
      return {
        items: [],
        byRegion: {
          'North America': [],
          Europe: [],
          'Asia-Pacific': [],
          'Middle East': [],
          'Latin America': [],
          Africa: [],
          Global: [],
        },
        provider: geoProvider.name,
        updatedAt: new Date().toISOString(),
        warnings: [`Geopolitics feed unavailable: ${err instanceof Error ? err.message : 'error'}`],
      };
    }
  }

  // Health
  app.get('/api/health', (_req, res) => {
    const { isDemo } = portfolioStore.load();
    const anyFailed = Object.values(providerHealth).some((p) => !p.ok);
    const payload: HealthResponse = {
      status: anyFailed ? 'degraded' : 'ok',
      mode: options.runtimeMode,
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      timestamp: new Date().toISOString(),
      isDemoPortfolio: isDemo,
      providers: providerHealth,
    };
    res.json(payload);
  });

  // Settings (never returns raw API keys)
  app.get('/api/settings', (_req, res) => {
    const settings = settingsStore.load();
    const payload: SettingsResponse = {
      ...settings,
      fredKeyConfigured: Boolean(getFredKey()),
      runtimeMode: options.runtimeMode,
      dataDirConfigured: Boolean(options.dataDir),
    };
    res.json(payload);
  });

  app.put('/api/settings', (req, res) => {
    try {
      const body = req.body as Partial<SettingsResponse>;
      const updated = settingsStore.save({
        autoRefreshSeconds: body.autoRefreshSeconds,
        watchlist: body.watchlist,
      });
      cache.deleteByPrefix('market:');
      cache.deleteByPrefix('news:');
      const payload: SettingsResponse = {
        ...updated,
        fredKeyConfigured: Boolean(getFredKey()),
        runtimeMode: options.runtimeMode,
        dataDirConfigured: Boolean(options.dataDir),
      };
      res.json(payload);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid settings' });
    }
  });

  // Cache clear (Global Refresh All)
  app.post('/api/cache/clear', (_req, res) => {
    cache.clear();
    res.json({ cleared: true, timestamp: new Date().toISOString() });
  });

  // MKT
  app.get('/api/market', async (req, res) => {
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const snapshot = await fetchMarket(refresh);
    res.json(snapshot);
  });

  app.get('/api/market/chart', async (req, res) => {
    const rawSymbol = typeof req.query.symbol === 'string' ? req.query.symbol : '^GSPC';
    const symbol = normalizeSymbol(rawSymbol) || '^GSPC';
    const rawRange = typeof req.query.range === 'string' ? req.query.range.toUpperCase() : '3M';
    const range: ChartRange = VALID_RANGES.has(rawRange as ChartRange)
      ? (rawRange as ChartRange)
      : '3M';
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';

    try {
      const chart = await cache.getOrFetch(
        `chart:${symbol}:${range}`,
        TTL_CHART_MS,
        () => marketProvider.getChart(symbol, range),
        { forceRefresh: refresh, staleOnError: true },
      );
      res.json(chart);
    } catch (err) {
      res.json({
        symbol,
        range,
        points: [],
        updatedAt: new Date().toISOString(),
        source: marketProvider.name,
        error: err instanceof Error ? err.message : 'Chart unavailable',
      });
    }
  });

  // ECO
  app.get('/api/economic', async (req, res) => {
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const data = await fetchEconomic(refresh);
    res.json(data);
  });

  // PORT
  app.get('/api/portfolio', async (req, res) => {
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const summary = await fetchPortfolio(refresh);
    res.json(summary);
  });

  app.post('/api/portfolio/holdings', async (req, res) => {
    try {
      const body = req.body as HoldingInput;
      portfolioStore.upsert(body);
      cache.deleteByPrefix('port-quotes:');
      cache.deleteByPrefix('news:');
      const summary = await fetchPortfolio(false);
      res.status(201).json(summary);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid holding' });
    }
  });

  app.put('/api/portfolio/holdings/:symbol', async (req, res) => {
    try {
      const body = req.body as Partial<HoldingInput>;
      const targetSymbol = normalizeSymbol(req.params.symbol);
      const nextSymbol = body.symbol ? normalizeSymbol(body.symbol) : targetSymbol;
      if (targetSymbol && nextSymbol !== targetSymbol) {
        portfolioStore.remove(targetSymbol);
      }
      portfolioStore.upsert({
        symbol: nextSymbol,
        shares: Number(body.shares),
        avgCost: Number(body.avgCost),
        notes: body.notes,
      });
      cache.deleteByPrefix('port-quotes:');
      cache.deleteByPrefix('news:');
      const summary = await fetchPortfolio(false);
      res.json(summary);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid holding update' });
    }
  });

  app.delete('/api/portfolio/holdings/:symbol', async (req, res) => {
    try {
      portfolioStore.remove(req.params.symbol);
      cache.deleteByPrefix('port-quotes:');
      cache.deleteByPrefix('news:');
      const summary = await fetchPortfolio(false);
      res.json(summary);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Delete failed' });
    }
  });

  app.post('/api/portfolio/import', async (req, res) => {
    try {
      const csv = typeof req.body?.csv === 'string' ? req.body.csv : '';
      const mode = req.body?.mode === 'merge' ? 'merge' : 'replace';
      const parsed = parseHoldingsCsv(csv);
      if (parsed.holdings.length === 0) {
        res.status(400).json({
          error: parsed.errors[0] || 'No valid holdings found in CSV',
          errors: parsed.errors,
        });
        return;
      }

      if (mode === 'merge') {
        for (const h of parsed.holdings) {
          portfolioStore.upsert(h);
        }
      } else {
        portfolioStore.save(parsed.holdings);
      }

      cache.deleteByPrefix('port-quotes:');
      cache.deleteByPrefix('news:');
      const summary = await fetchPortfolio(false);
      res.json({
        summary,
        importedCount: parsed.holdings.length,
        errors: parsed.errors,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'CSV import failed' });
    }
  });

  app.get('/api/portfolio/export', (_req, res) => {
    const { holdings } = portfolioStore.load();
    const csv = serializeHoldingsCsv(holdings);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="portfolio.csv"');
    res.send(csv);
  });

  // NEWS
  app.get('/api/news', async (req, res) => {
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const symbolFilter =
      typeof req.query.symbol === 'string' ? normalizeSymbol(req.query.symbol) : '';
    const data = await fetchNews(refresh);
    if (!symbolFilter) {
      res.json(data);
      return;
    }
    res.json({
      ...data,
      items: data.items.filter((item) => item.matchedSymbols.includes(symbolFilter)),
    });
  });

  // GEO
  app.get('/api/geopolitics', async (req, res) => {
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const data = await fetchGeo(refresh);
    res.json(data);
  });

  // DAILY BRIEF (composes all other dashboards; no LLM)
  app.get('/api/daily', async (req, res) => {
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const [market, portfolio, eco, news, geo] = await Promise.all([
      fetchMarket(refresh),
      fetchPortfolio(refresh),
      fetchEconomic(refresh),
      fetchNews(refresh),
      fetchGeo(refresh),
    ]);

    const topMovers = [...portfolio.holdings]
      .sort((a, b) => Math.abs(b.dayChangePercent ?? 0) - Math.abs(a.dayChangePercent ?? 0))
      .slice(0, 6);

    const warnings = [
      ...market.warnings,
      ...portfolio.warnings,
      ...eco.warnings.filter((w) => !w.includes('No FRED API key configured')),
      ...news.warnings,
      ...geo.warnings,
    ];

    const payload: DailyBriefResponse = {
      generatedAt: new Date().toISOString(),
      isDemoPortfolio: portfolio.isDemo,
      marketSnapshot: [...market.indices, ...market.macro],
      topMovers,
      portfolioTotals: {
        totalValue: portfolio.totalValue,
        dayChange: portfolio.dayChange,
        dayChangePercent: portfolio.dayChangePercent,
        totalPnl: portfolio.totalPnl,
        totalPnlPercent: portfolio.totalPnlPercent,
      },
      ecoHighlights: eco.indicators,
      topNews: news.items.slice(0, 5),
      topGeo: geo.items.slice(0, 5),
      warnings,
    };
    res.json(payload);
  });

  // Serve built web app in production / Docker mode
  if (options.staticDir && fs.existsSync(options.staticDir)) {
    app.use(express.static(options.staticDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(options.staticDir!, 'index.html'));
    });
  }

  return app;
}

export function startServer(options: ServerOptions): Promise<StartedServer> {
  const app = createApp(options);
  return new Promise((resolve, reject) => {
    const server = app.listen(options.port, options.host, () => {
      const addr = server.address() as AddressInfo | null;
      if (!addr) {
        reject(new Error('Failed to bind HTTP server'));
        return;
      }
      resolve({ server, port: addr.port, host: addr.address });
    });
    server.on('error', reject);
  });
}
