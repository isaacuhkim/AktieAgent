export type DashboardId = 'MKT' | 'ECO' | 'PORT' | 'NEWS' | 'GEO' | 'DAILY' | 'SET';

export interface ProviderStatus {
  ok: boolean;
  lastSuccessAt?: string;
  lastError?: string;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  mode: 'electron' | 'web';
  uptimeSeconds: number;
  timestamp: string;
  isDemoPortfolio: boolean;
  providers: Record<string, ProviderStatus>;
}

export interface MarketQuote {
  symbol: string;
  name: string;
  price: number | null;
  change: number | null;
  changePercent: number | null;
  volume: number | null;
  currency?: string;
  marketState?: string;
  updatedAt: string;
  category: 'index' | 'macro' | 'watchlist';
  error?: string;
}

export interface ChartPoint {
  date: string;
  close: number;
  open?: number;
  high?: number;
  low?: number;
  volume?: number;
}

export type ChartRange = '1M' | '3M' | '6M' | '1Y';

export interface MarketChartResponse {
  symbol: string;
  name?: string;
  range: ChartRange;
  currency?: string;
  points: ChartPoint[];
  updatedAt: string;
  source: string;
  error?: string;
}

export interface MarketSnapshot {
  indices: MarketQuote[];
  macro: MarketQuote[];
  watchlist: MarketQuote[];
  updatedAt: string;
  source: string;
  warnings: string[];
}

export interface SparklinePoint {
  date: string;
  value: number;
}

export interface EcoIndicator {
  id: string;
  name: string;
  shortName: string;
  unit: string;
  frequency: string;
  latestValue: number | null;
  previousValue: number | null;
  change: number | null;
  latestDate: string | null;
  previousDate: string | null;
  sparkline: SparklinePoint[];
  source: string;
  error?: string;
}

export interface EcoResponse {
  indicators: EcoIndicator[];
  fredMode: 'api' | 'csv' | 'degraded';
  calendarPlaceholder: true;
  calendarNote: string;
  updatedAt: string;
  warnings: string[];
}

export interface HoldingInput {
  symbol: string;
  shares: number;
  avgCost: number;
  notes?: string;
}

export interface PortfolioHoldingRow {
  symbol: string;
  shares: number;
  avgCost: number;
  notes?: string;
  lastPrice: number | null;
  dayChange: number | null;
  dayChangePercent: number | null;
  marketValue: number;
  costBasis: number;
  totalPnl: number;
  totalPnlPercent: number;
  dayPnl: number;
  weight: number;
  priceUnavailable: boolean;
}

export interface PortfolioSummary {
  isDemo: boolean;
  totalValue: number;
  totalCost: number;
  totalPnl: number;
  totalPnlPercent: number;
  dayChange: number;
  dayChangePercent: number;
  holdings: PortfolioHoldingRow[];
  updatedAt: string;
  warnings: string[];
}

export interface NewsItem {
  id: string;
  title: string;
  link: string;
  source: string;
  publishedAt: string;
  summary?: string;
  matchedSymbols: string[];
}

export interface NewsResponse {
  items: NewsItem[];
  sources: string[];
  availableSymbols: string[];
  updatedAt: string;
  warnings: string[];
}

export type GeoTopic =
  | 'sanctions'
  | 'conflicts'
  | 'trade'
  | 'central-banks'
  | 'energy'
  | 'macro';

export type GeoRegion =
  | 'North America'
  | 'Europe'
  | 'Asia-Pacific'
  | 'Middle East'
  | 'Latin America'
  | 'Africa'
  | 'Global';

export interface GeoItem {
  id: string;
  title: string;
  link: string;
  source: string;
  publishedAt: string;
  region: GeoRegion;
  topics: GeoTopic[];
  country?: string;
}

export interface GeoResponse {
  items: GeoItem[];
  byRegion: Record<GeoRegion, GeoItem[]>;
  provider: string;
  updatedAt: string;
  warnings: string[];
}

export interface DailyBriefResponse {
  generatedAt: string;
  isDemoPortfolio: boolean;
  marketSnapshot: MarketQuote[];
  topMovers: PortfolioHoldingRow[];
  portfolioTotals: {
    totalValue: number;
    dayChange: number;
    dayChangePercent: number;
    totalPnl: number;
    totalPnlPercent: number;
  };
  ecoHighlights: EcoIndicator[];
  topNews: NewsItem[];
  topGeo: GeoItem[];
  warnings: string[];
}

export interface UserSettings {
  autoRefreshSeconds: number;
  watchlist: string[];
}

export interface SettingsResponse extends UserSettings {
  fredKeyConfigured: boolean;
  runtimeMode: 'electron' | 'web';
  dataDirConfigured: boolean;
}
