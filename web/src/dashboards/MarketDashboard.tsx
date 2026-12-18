import { useCallback, useEffect, useState } from 'react';
import type { ChartRange, MarketChartResponse, MarketQuote, MarketSnapshot } from '@core/types/index';
import {
  api,
  deltaClass,
  formatCompact,
  formatNum,
  formatSigned,
} from '../lib/api';
import { Panel } from '../components/Panel';
import { PriceLineChart } from '../components/Charts';

interface MarketDashboardProps {
  refreshToken: number;
}

const RANGES: ChartRange[] = ['1M', '3M', '6M', '1Y'];

export function MarketDashboard({ refreshToken }: MarketDashboardProps) {
  const [snapshot, setSnapshot] = useState<MarketSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedSymbol, setSelectedSymbol] = useState('^GSPC');
  const [selectedLabel, setSelectedLabel] = useState('S&P 500');
  const [range, setRange] = useState<ChartRange>('3M');
  const [chart, setChart] = useState<MarketChartResponse | null>(null);
  const [chartLoading, setChartLoading] = useState(true);

  const loadMarket = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getMarket(forceRefresh);
      setSnapshot(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Market data unavailable');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadChart = useCallback(
    async (sym: string, rng: ChartRange, forceRefresh = false) => {
      setChartLoading(true);
      try {
        const res = await api.getChart(sym, rng, forceRefresh);
        setChart(res);
      } catch (err) {
        setChart({
          symbol: sym,
          range: rng,
          points: [],
          updatedAt: new Date().toISOString(),
          source: 'yahoo-finance2',
          error: err instanceof Error ? err.message : 'Chart fetch failed',
        });
      } finally {
        setChartLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadMarket(refreshToken > 0);
  }, [loadMarket, refreshToken]);

  useEffect(() => {
    void loadChart(selectedSymbol, range, refreshToken > 0);
  }, [loadChart, selectedSymbol, range, refreshToken]);

  const handleSelectQuote = (q: MarketQuote) => {
    setSelectedSymbol(q.symbol);
    setSelectedLabel(q.name || q.symbol);
  };

  return (
    <div className="stack-v">
      <Panel
        code="IDX"
        title="Major Indices & Macro Benchmarks"
        updatedAt={snapshot?.updatedAt}
        loading={loading}
        error={error}
        warnings={snapshot?.warnings}
        badge={<span className="badge">{snapshot?.source ?? 'yahoo-finance2'}</span>}
        onRefresh={() => void loadMarket(true)}
      >
        <div className="stack-v">
          <div className="ticker-strip">
            {(snapshot?.indices ?? []).map((q) => (
              <button
                key={q.symbol}
                type="button"
                className={`ticker-card ${selectedSymbol === q.symbol ? 'selected' : ''}`}
                onClick={() => handleSelectQuote(q)}
              >
                <div className="ticker-card-head">
                  <span className="ticker-label">{q.name}</span>
                  <span className="ticker-sym">{q.symbol}</span>
                </div>
                <div className="ticker-price">{formatNum(q.price)}</div>
                <div className={`ticker-chg ${deltaClass(q.changePercent)}`}>
                  {formatSigned(q.change)} ({formatSigned(q.changePercent, 2, '%')})
                </div>
              </button>
            ))}
          </div>

          <div className="ticker-strip">
            {(snapshot?.macro ?? []).map((q) => (
              <button
                key={q.symbol}
                type="button"
                className={`ticker-card ${selectedSymbol === q.symbol ? 'selected' : ''}`}
                onClick={() => handleSelectQuote(q)}
              >
                <div className="ticker-card-head">
                  <span className="ticker-label">{q.name}</span>
                  <span className="ticker-sym">{q.symbol}</span>
                </div>
                <div className="ticker-price">
                  {formatNum(q.price)}
                  {q.symbol === '^TNX' ? '%' : ''}
                </div>
                <div className={`ticker-chg ${deltaClass(q.changePercent)}`}>
                  {formatSigned(q.change)} ({formatSigned(q.changePercent, 2, '%')})
                </div>
              </button>
            ))}
          </div>
        </div>
      </Panel>

      <div className="grid-mkt">
        <Panel
          code="WATCH"
          title="Watchlist (click row to chart)"
          updatedAt={snapshot?.updatedAt}
          loading={loading}
          onRefresh={() => void loadMarket(true)}
        >
          <table className="data-table">
            <thead>
              <tr>
                <th>Symbol</th>
                <th>Name</th>
                <th className="num">Last</th>
                <th className="num">Chg</th>
                <th className="num">Chg %</th>
                <th className="num">Volume</th>
              </tr>
            </thead>
            <tbody>
              {(snapshot?.watchlist ?? []).length === 0 ? (
                <tr>
                  <td colSpan={6} className="muted" style={{ textAlign: 'center', padding: 14 }}>
                    {loading ? 'Fetching quotes...' : 'No watchlist symbols configured (edit in SET).'}
                  </td>
                </tr>
              ) : (
                (snapshot?.watchlist ?? []).map((q) => (
                  <tr
                    key={q.symbol}
                    className={`clickable ${selectedSymbol === q.symbol ? 'selected' : ''}`}
                    onClick={() => handleSelectQuote(q)}
                  >
                    <td>
                      <strong className="amber">{q.symbol}</strong>
                    </td>
                    <td className="muted">{q.name.slice(0, 26)}</td>
                    <td className="num">{formatNum(q.price)}</td>
                    <td className={`num ${deltaClass(q.change)}`}>{formatSigned(q.change)}</td>
                    <td className={`num ${deltaClass(q.changePercent)}`}>
                      {formatSigned(q.changePercent, 2, '%')}
                    </td>
                    <td className="num muted">{formatCompact(q.volume)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </Panel>

        <Panel
          code="CHART"
          title={`${selectedLabel} (${selectedSymbol})`}
          updatedAt={chart?.updatedAt}
          loading={chartLoading}
          error={chart?.error}
          actions={
            <div style={{ display: 'flex', gap: 3 }}>
              {RANGES.map((r) => (
                <button
                  key={r}
                  type="button"
                  className={`btn btn-xs ${range === r ? 'btn-amber' : ''}`}
                  onClick={() => setRange(r)}
                >
                  {r}
                </button>
              ))}
            </div>
          }
          onRefresh={() => void loadChart(selectedSymbol, range, true)}
        >
          {chart && chart.points.length > 0 ? (
            <div className="stack-v">
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                <span>
                  LAST:{' '}
                  <strong className="amber">
                    {formatNum(chart.points[chart.points.length - 1].close)}
                  </strong>{' '}
                  {chart.currency ?? ''}
                </span>
                <span className="muted">{chart.points.length} sessions ({range})</span>
              </div>
              <PriceLineChart points={chart.points} height={210} />
            </div>
          ) : (
            <div className="muted" style={{ padding: 20, textAlign: 'center' }}>
              {chartLoading ? 'Loading chart...' : 'No chart data available for this symbol.'}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
