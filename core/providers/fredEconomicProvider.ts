import type { EcoIndicator, EcoResponse, SparklinePoint } from '../types/index.js';
import type { EconomicDataProvider } from './interfaces.js';
import { fetchTextWithRetry, ProviderRateLimiter } from '../utils/http.js';

interface FredSeriesSpec {
  id: string;
  name: string;
  shortName: string;
  unit: string;
  frequency: string;
  transform: 'level' | 'yoy12';
  lookbackYears: number;
}

export const FRED_SERIES: FredSeriesSpec[] = [
  {
    id: 'CPIAUCSL',
    name: 'Consumer Price Index (YoY)',
    shortName: 'CPI YoY',
    unit: '%',
    frequency: 'Monthly',
    transform: 'yoy12',
    lookbackYears: 3,
  },
  {
    id: 'PCEPILFE',
    name: 'Core PCE Inflation (YoY)',
    shortName: 'Core PCE',
    unit: '%',
    frequency: 'Monthly',
    transform: 'yoy12',
    lookbackYears: 3,
  },
  {
    id: 'UNRATE',
    name: 'US Unemployment Rate',
    shortName: 'UNRATE',
    unit: '%',
    frequency: 'Monthly',
    transform: 'level',
    lookbackYears: 2,
  },
  {
    id: 'FEDFUNDS',
    name: 'Effective Federal Funds Rate',
    shortName: 'Fed Funds',
    unit: '%',
    frequency: 'Monthly',
    transform: 'level',
    lookbackYears: 2,
  },
  {
    id: 'A191RL1Q225SBEA',
    name: 'Real GDP Growth (QoQ SAAR)',
    shortName: 'GDP QoQ',
    unit: '%',
    frequency: 'Quarterly',
    transform: 'level',
    lookbackYears: 4,
  },
  {
    id: 'T10Y2Y',
    name: '10Y-2Y Treasury Spread',
    shortName: '10Y-2Y',
    unit: '%',
    frequency: 'Daily',
    transform: 'level',
    lookbackYears: 1,
  },
];

interface RawObservation {
  date: string;
  value: number;
}

interface FredApiPayload {
  observations?: Array<{ date?: string; value?: string }>;
}

export class FredEconomicProvider implements EconomicDataProvider {
  readonly name = 'FRED';
  private readonly limiter = new ProviderRateLimiter(120);

  async getIndicators(apiKey?: string): Promise<EcoResponse> {
    const warnings: string[] = [];
    const trimmedKey = apiKey?.trim();
    const usedApi = Boolean(trimmedKey);
    let successCount = 0;
    let apiSuccess = false;
    let csvFallbackUsed = false;

    const indicators: EcoIndicator[] = [];

    for (const spec of FRED_SERIES) {
      const startDate = yearsAgoIso(spec.lookbackYears);
      let obs: RawObservation[] = [];
      let sourceLabel = 'FRED CSV';
      let errorMsg: string | undefined;

      if (trimmedKey) {
        try {
          obs = await this.fetchFromApi(spec.id, trimmedKey, startDate);
          sourceLabel = 'FRED API';
          apiSuccess = true;
        } catch (err) {
          warnings.push(
            `${spec.id} API error (${err instanceof Error ? err.message : 'failed'}), falling back to public CSV`,
          );
        }
      }

      if (obs.length === 0) {
        try {
          obs = await this.fetchFromCsv(spec.id, startDate);
          sourceLabel = 'FRED CSV (no key)';
          csvFallbackUsed = true;
        } catch (err) {
          errorMsg = err instanceof Error ? err.message : 'FRED request failed';
          warnings.push(`${spec.id}: ${errorMsg}`);
        }
      }

      const series = this.transformObservations(obs, spec.transform);
      if (series.length > 0) {
        successCount += 1;
        const latest = series[series.length - 1];
        const previous = series.length >= 2 ? series[series.length - 2] : null;
        const change =
          previous != null ? Math.round((latest.value - previous.value) * 1000) / 1000 : null;

        indicators.push({
          id: spec.id,
          name: spec.name,
          shortName: spec.shortName,
          unit: spec.unit,
          frequency: spec.frequency,
          latestValue: latest.value,
          previousValue: previous ? previous.value : null,
          change,
          latestDate: latest.date,
          previousDate: previous ? previous.date : null,
          sparkline: downsample(series, 24),
          source: sourceLabel,
        });
      } else {
        indicators.push({
          id: spec.id,
          name: spec.name,
          shortName: spec.shortName,
          unit: spec.unit,
          frequency: spec.frequency,
          latestValue: null,
          previousValue: null,
          change: null,
          latestDate: null,
          previousDate: null,
          sparkline: [],
          source: usedApi ? 'FRED API' : 'FRED CSV',
          error: errorMsg ?? 'No observations returned',
        });
      }
    }

    const fredMode: EcoResponse['fredMode'] =
      successCount === 0
        ? 'degraded'
        : apiSuccess && !csvFallbackUsed
          ? 'api'
          : 'csv';

    if (!usedApi) {
      warnings.unshift(
        'No FRED API key configured — using FRED public CSV fallback. Add a free FRED key in SET for official JSON API access.',
      );
    }

    return {
      indicators,
      fredMode,
      calendarPlaceholder: true,
      calendarNote:
        'Economic Calendar Placeholder — no verified free, keyless real-time release calendar API is bundled in MVP. Track key CPI/FOMC/NFP dates via BLS, BEA, and Federal Reserve release schedules.',
      updatedAt: new Date().toISOString(),
      warnings,
    };
  }

  private async fetchFromApi(
    seriesId: string,
    apiKey: string,
    observationStart: string,
  ): Promise<RawObservation[]> {
    const url = new URL('https://api.stlouisfed.org/fred/series/observations');
    url.searchParams.set('series_id', seriesId);
    url.searchParams.set('api_key', apiKey);
    url.searchParams.set('file_type', 'json');
    url.searchParams.set('observation_start', observationStart);

    const text = await this.limiter.schedule(() =>
      fetchTextWithRetry(url.toString(), { timeoutMs: 10000, retries: 1 }),
    );
    const json = JSON.parse(text) as FredApiPayload;
    const parsed: RawObservation[] = [];
    for (const row of json.observations ?? []) {
      if (!row.date || !row.value || row.value === '.') continue;
      const num = Number(row.value);
      if (Number.isFinite(num)) {
        parsed.push({ date: row.date, value: num });
      }
    }
    return parsed;
  }

  private async fetchFromCsv(
    seriesId: string,
    observationStart: string,
  ): Promise<RawObservation[]> {
    const url = new URL('https://fred.stlouisfed.org/graph/fredgraph.csv');
    url.searchParams.set('id', seriesId);
    url.searchParams.set('cosd', observationStart);

    const csv = await this.limiter.schedule(() =>
      fetchTextWithRetry(url.toString(), { timeoutMs: 10000, retries: 2 }),
    );

    const lines = csv.split(/\r?\n/).slice(1);
    const parsed: RawObservation[] = [];
    for (const line of lines) {
      if (!line.trim()) continue;
      const [date, rawVal] = line.split(',');
      if (!date || !rawVal || rawVal.trim() === '.') continue;
      const num = Number(rawVal.trim());
      if (Number.isFinite(num)) {
        parsed.push({ date: date.trim(), value: num });
      }
    }
    return parsed;
  }

  private transformObservations(
    obs: RawObservation[],
    transform: FredSeriesSpec['transform'],
  ): SparklinePoint[] {
    if (transform === 'level') {
      return obs.map((o) => ({
        date: o.date,
        value: Math.round(o.value * 100) / 100,
      }));
    }

    // YoY percentage change for monthly index series (requires >= 13 monthly points)
    const out: SparklinePoint[] = [];
    for (let i = 12; i < obs.length; i += 1) {
      const prev = obs[i - 12].value;
      const curr = obs[i].value;
      if (prev > 0) {
        const yoy = ((curr - prev) / prev) * 100;
        out.push({
          date: obs[i].date,
          value: Math.round(yoy * 100) / 100,
        });
      }
    }
    return out;
  }
}

function yearsAgoIso(years: number): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() - years);
  return d.toISOString().slice(0, 10);
}

function downsample(points: SparklinePoint[], maxPoints: number): SparklinePoint[] {
  if (points.length <= maxPoints) return points;
  const result: SparklinePoint[] = [];
  const step = (points.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i += 1) {
    result.push(points[Math.round(i * step)]);
  }
  return result;
}
