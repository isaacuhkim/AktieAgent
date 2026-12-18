import type {
  ChartRange,
  DailyBriefResponse,
  EcoResponse,
  GeoResponse,
  HealthResponse,
  HoldingInput,
  MarketChartResponse,
  MarketSnapshot,
  NewsResponse,
  PortfolioSummary,
  SettingsResponse,
} from '@core/types/index';

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) msg = body.error;
    } catch {
      // ignore non-json errors
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export const api = {
  getHealth: () => fetchJson<HealthResponse>('/api/health'),
  getSettings: () => fetchJson<SettingsResponse>('/api/settings'),
  saveSettings: (patch: { autoRefreshSeconds?: number; watchlist?: string[] }) =>
    fetchJson<SettingsResponse>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  clearCache: () =>
    fetchJson<{ cleared: boolean; timestamp: string }>('/api/cache/clear', {
      method: 'POST',
    }),

  getMarket: (refresh = false) =>
    fetchJson<MarketSnapshot>(`/api/market${refresh ? '?refresh=1' : ''}`),
  getChart: (symbol: string, range: ChartRange, refresh = false) => {
    const params = new URLSearchParams({ symbol, range });
    if (refresh) params.set('refresh', '1');
    return fetchJson<MarketChartResponse>(`/api/market/chart?${params.toString()}`);
  },

  getEconomic: (refresh = false) =>
    fetchJson<EcoResponse>(`/api/economic${refresh ? '?refresh=1' : ''}`),

  getPortfolio: (refresh = false) =>
    fetchJson<PortfolioSummary>(`/api/portfolio${refresh ? '?refresh=1' : ''}`),
  addHolding: (holding: HoldingInput) =>
    fetchJson<PortfolioSummary>('/api/portfolio/holdings', {
      method: 'POST',
      body: JSON.stringify(holding),
    }),
  updateHolding: (originalSymbol: string, holding: HoldingInput) =>
    fetchJson<PortfolioSummary>(
      `/api/portfolio/holdings/${encodeURIComponent(originalSymbol)}`,
      {
        method: 'PUT',
        body: JSON.stringify(holding),
      },
    ),
  deleteHolding: (symbol: string) =>
    fetchJson<PortfolioSummary>(`/api/portfolio/holdings/${encodeURIComponent(symbol)}`, {
      method: 'DELETE',
    }),
  importPortfolioCsv: (csv: string, mode: 'replace' | 'merge') =>
    fetchJson<{ summary: PortfolioSummary; importedCount: number; errors: string[] }>(
      '/api/portfolio/import',
      {
        method: 'POST',
        body: JSON.stringify({ csv, mode }),
      },
    ),

  getNews: (symbol?: string, refresh = false) => {
    const params = new URLSearchParams();
    if (symbol) params.set('symbol', symbol);
    if (refresh) params.set('refresh', '1');
    const qs = params.toString();
    return fetchJson<NewsResponse>(`/api/news${qs ? `?${qs}` : ''}`);
  },

  getGeo: (refresh = false) =>
    fetchJson<GeoResponse>(`/api/geopolitics${refresh ? '?refresh=1' : ''}`),

  getDaily: (refresh = false) =>
    fetchJson<DailyBriefResponse>(`/api/daily${refresh ? '?refresh=1' : ''}`),
};

export function openExternalLink(url: string): void {
  if (!/^https?:\/\//i.test(url)) return;
  if (window.terminalApi?.isElectron) {
    void window.terminalApi.openExternal(url);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export function formatNum(value: number | null | undefined, decimals = 2): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatSigned(value: number | null | undefined, decimals = 2, suffix = ''): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${formatNum(value, decimals)}${suffix}`;
}

export function formatCurrency(value: number | null | undefined, signed = false): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (value < 0) return `-$${abs}`;
  if (signed && value > 0) return `+$${abs}`;
  return `$${abs}`;
}

export function formatCompact(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  if (Math.abs(value) >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (Math.abs(value) >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (Math.abs(value) >= 1e3) return `${(value / 1e3).toFixed(1)}K`;
  return String(Math.round(value));
}

export function formatTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

export function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '—';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function deltaClass(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value) || value === 0) return 'flat';
  return value > 0 ? 'pos' : 'neg';
}
