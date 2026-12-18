import YahooFinance from 'yahoo-finance2';
import type {
  ChartPoint,
  ChartRange,
  MarketChartResponse,
  MarketQuote,
  MarketSnapshot,
} from '../types/index.js';
import type { MarketDataProvider } from './interfaces.js';
import { ProviderRateLimiter, withRetry } from '../utils/http.js';

export interface BenchmarkSpec {
  symbol: string;
  label: string;
  category: 'index' | 'macro';
}

export const MAJOR_INDICES: BenchmarkSpec[] = [
  { symbol: '^GSPC', label: 'S&P 500', category: 'index' },
  { symbol: '^IXIC', label: 'Nasdaq', category: 'index' },
  { symbol: '^DJI', label: 'Dow Jones', category: 'index' },
  { symbol: '^RUT', label: 'Russell 2000', category: 'index' },
  { symbol: '^VIX', label: 'VIX', category: 'index' },
];

export const MACRO_BENCHMARKS: BenchmarkSpec[] = [
  { symbol: '^TNX', label: 'US 10Y Yield', category: 'macro' },
  { symbol: 'DX-Y.NYB', label: 'DXY Dollar', category: 'macro' },
  { symbol: 'GC=F', label: 'Gold', category: 'macro' },
  { symbol: 'CL=F', label: 'WTI Crude', category: 'macro' },
];

interface RawYahooQuote {
  symbol?: string;
  shortName?: string;
  longName?: string;
  regularMarketPrice?: number;
  regularMarketChange?: number;
  regularMarketChangePercent?: number;
  regularMarketVolume?: number;
  currency?: string;
  marketState?: string;
}

interface RawYahooChart {
  meta?: {
    symbol?: string;
    shortName?: string;
    currency?: string;
  };
  quotes?: Array<{
    date?: Date | string | number;
    open?: number | null;
    high?: number | null;
    low?: number | null;
    close?: number | null;
    volume?: number | null;
  }>;
}

const RANGE_DAYS: Record<ChartRange, number> = {
  '1M': 32,
  '3M': 95,
  '6M': 185,
  '1Y': 370,
};

export class YahooMarketProvider implements MarketDataProvider {
  readonly name = 'yahoo-finance2';
  private readonly yf = new YahooFinance({
    suppressNotices: ['yahooSurvey', 'ripHistorical'],
  });
  private readonly limiter = new ProviderRateLimiter(200);

  async getQuotes(
    symbols: string[],
    category: MarketQuote['category'] = 'watchlist',
    labelMap?: Map<string, string>,
  ): Promise<MarketQuote[]> {
    const unique = Array.from(new Set(symbols.map((s) => s.trim()).filter(Boolean)));
    if (unique.length === 0) return [];

    const nowIso = new Date().toISOString();
    const rawMap = new Map<string, RawYahooQuote>();

    try {
      const results = await this.limiter.schedule(() =>
        withRetry(
          async () =>
            (await this.yf.quote(
              unique,
              {},
              {
                validateResult: false,
                fetchOptions: { signal: AbortSignal.timeout(10000) },
              },
            )) as unknown,
          2,
          500,
        ),
      );

      const list = Array.isArray(results) ? results : results ? [results] : [];
      for (const item of list as RawYahooQuote[]) {
        if (item && typeof item.symbol === 'string') {
          rawMap.set(item.symbol.toUpperCase(), item);
        }
      }
    } catch {
      // Fallback: fetch individually so one bad symbol does not fail the entire batch
      for (const sym of unique) {
        try {
          const single = (await this.limiter.schedule(() =>
            this.yf.quote(
              sym,
              {},
              {
                validateResult: false,
                fetchOptions: { signal: AbortSignal.timeout(8000) },
              },
            ),
          )) as unknown as RawYahooQuote;
          if (single && typeof single.symbol === 'string') {
            rawMap.set(single.symbol.toUpperCase(), single);
          }
        } catch {
          // Leave missing; mapped to degraded entry below
        }
      }
    }

    return unique.map((sym) => {
      const raw = rawMap.get(sym.toUpperCase());
      const preferredLabel = labelMap?.get(sym);
      if (!raw || typeof raw.regularMarketPrice !== 'number') {
        return {
          symbol: sym,
          name: preferredLabel ?? sym,
          price: null,
          change: null,
          changePercent: null,
          volume: null,
          updatedAt: nowIso,
          category,
          error: 'Quote unavailable',
        };
      }

      return {
        symbol: sym,
        name: preferredLabel ?? raw.shortName ?? raw.longName ?? sym,
        price: raw.regularMarketPrice,
        change: typeof raw.regularMarketChange === 'number' ? raw.regularMarketChange : null,
        changePercent:
          typeof raw.regularMarketChangePercent === 'number'
            ? raw.regularMarketChangePercent
            : null,
        volume: typeof raw.regularMarketVolume === 'number' ? raw.regularMarketVolume : null,
        currency: raw.currency,
        marketState: raw.marketState,
        updatedAt: nowIso,
        category,
      };
    });
  }

  async getSnapshot(watchlist: string[]): Promise<MarketSnapshot> {
    const warnings: string[] = [];
    const labelMap = new Map<string, string>();
    for (const item of [...MAJOR_INDICES, ...MACRO_BENCHMARKS]) {
      labelMap.set(item.symbol, item.label);
    }

    const allSymbols = [
      ...MAJOR_INDICES.map((i) => i.symbol),
      ...MACRO_BENCHMARKS.map((m) => m.symbol),
      ...watchlist,
    ];

    const quotes = await this.getQuotes(allSymbols, 'watchlist', labelMap);
    const bySymbol = new Map<string, MarketQuote>();
    for (const q of quotes) {
      bySymbol.set(q.symbol.toUpperCase(), q);
    }

    const indices = MAJOR_INDICES.map((spec) => {
      const q = bySymbol.get(spec.symbol.toUpperCase());
      return q
        ? { ...q, name: spec.label, category: 'index' as const }
        : this.emptyQuote(spec.symbol, spec.label, 'index');
    });

    const macro = MACRO_BENCHMARKS.map((spec) => {
      const q = bySymbol.get(spec.symbol.toUpperCase());
      return q
        ? { ...q, name: spec.label, category: 'macro' as const }
        : this.emptyQuote(spec.symbol, spec.label, 'macro');
    });

    const watchQuotes = watchlist.map((sym) => {
      const q = bySymbol.get(sym.toUpperCase());
      return q
        ? { ...q, category: 'watchlist' as const }
        : this.emptyQuote(sym, sym, 'watchlist');
    });

    const failedCount = [...indices, ...macro, ...watchQuotes].filter((q) => q.price === null).length;
    if (failedCount > 0) {
      warnings.push(`${failedCount} quote(s) temporarily unavailable from Yahoo Finance`);
    }

    return {
      indices,
      macro,
      watchlist: watchQuotes,
      updatedAt: new Date().toISOString(),
      source: this.name,
      warnings,
    };
  }

  async getChart(symbol: string, range: ChartRange = '3M'): Promise<MarketChartResponse> {
    const days = RANGE_DAYS[range] ?? 95;
    const period2 = new Date();
    const period1 = new Date(period2.getTime() - days * 24 * 60 * 60 * 1000);

    try {
      const raw = (await this.limiter.schedule(() =>
        withRetry(
          async () =>
            (await this.yf.chart(
              symbol,
              { period1, period2, interval: '1d' },
              {
                validateResult: false,
                fetchOptions: { signal: AbortSignal.timeout(10000) },
              },
            )) as unknown,
          2,
          500,
        ),
      )) as RawYahooChart;

      const points: ChartPoint[] = [];
      for (const bar of raw?.quotes ?? []) {
        if (bar.close == null || !Number.isFinite(bar.close) || !bar.date) continue;
        const d = bar.date instanceof Date ? bar.date : new Date(bar.date);
        if (Number.isNaN(d.getTime())) continue;
        points.push({
          date: d.toISOString().slice(0, 10),
          close: Math.round(bar.close * 10000) / 10000,
          open: bar.open ?? undefined,
          high: bar.high ?? undefined,
          low: bar.low ?? undefined,
          volume: bar.volume ?? undefined,
        });
      }

      return {
        symbol,
        name: raw?.meta?.shortName ?? symbol,
        range,
        currency: raw?.meta?.currency,
        points,
        updatedAt: new Date().toISOString(),
        source: this.name,
        ...(points.length === 0 ? { error: 'No historical data returned' } : {}),
      };
    } catch (err) {
      return {
        symbol,
        range,
        points: [],
        updatedAt: new Date().toISOString(),
        source: this.name,
        error: err instanceof Error ? err.message : 'Chart fetch failed',
      };
    }
  }

  private emptyQuote(
    symbol: string,
    name: string,
    category: MarketQuote['category'],
  ): MarketQuote {
    return {
      symbol,
      name,
      price: null,
      change: null,
      changePercent: null,
      volume: null,
      updatedAt: new Date().toISOString(),
      category,
      error: 'Quote unavailable',
    };
  }
}
