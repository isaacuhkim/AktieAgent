import type {
  ChartRange,
  EcoResponse,
  GeoResponse,
  MarketChartResponse,
  MarketQuote,
  MarketSnapshot,
  NewsResponse,
} from '../types/index.js';

export interface MarketDataProvider {
  readonly name: string;
  getQuotes(symbols: string[], category?: MarketQuote['category']): Promise<MarketQuote[]>;
  getSnapshot(watchlist: string[]): Promise<MarketSnapshot>;
  getChart(symbol: string, range: ChartRange): Promise<MarketChartResponse>;
}

export interface EconomicDataProvider {
  readonly name: string;
  getIndicators(apiKey?: string): Promise<EcoResponse>;
}

export interface NewsDataProvider {
  readonly name: string;
  getNews(trackSymbols: string[]): Promise<NewsResponse>;
}

export interface GeopoliticsDataProvider {
  readonly name: string;
  getGeopolitics(): Promise<GeoResponse>;
}
