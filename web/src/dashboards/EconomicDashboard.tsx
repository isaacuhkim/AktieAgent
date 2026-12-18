import { useCallback, useEffect, useState } from 'react';
import type { EcoResponse } from '@core/types/index';
import { api, deltaClass, formatNum, formatSigned } from '../lib/api';
import { Panel } from '../components/Panel';
import { Sparkline } from '../components/Charts';

interface EconomicDashboardProps {
  refreshToken: number;
}

export function EconomicDashboard({ refreshToken }: EconomicDashboardProps) {
  const [data, setData] = useState<EcoResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getEconomic(forceRefresh);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load economic indicators');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(refreshToken > 0);
  }, [load, refreshToken]);

  const modeBadge =
    data?.fredMode === 'api' ? (
      <span className="badge badge-green">FRED API</span>
    ) : data?.fredMode === 'csv' ? (
      <span className="badge badge-amber">FRED PUBLIC CSV</span>
    ) : (
      <span className="badge badge-red">DEGRADED</span>
    );

  return (
    <div className="stack-v">
      <Panel
        code="ECO"
        title="US Macroeconomic Indicators (FRED)"
        updatedAt={data?.updatedAt}
        loading={loading}
        error={error}
        warnings={data?.warnings}
        badge={modeBadge}
        onRefresh={() => void load(true)}
      >
        <table className="data-table">
          <thead>
            <tr>
              <th>Series</th>
              <th>Indicator</th>
              <th>Freq</th>
              <th className="num">Latest</th>
              <th className="num">Previous</th>
              <th className="num">Delta</th>
              <th>As Of</th>
              <th>Trend</th>
            </tr>
          </thead>
          <tbody>
            {(data?.indicators ?? []).length === 0 ? (
              <tr>
                <td colSpan={8} className="muted" style={{ textAlign: 'center', padding: 16 }}>
                  {loading ? 'Fetching FRED series...' : 'No economic indicators available.'}
                </td>
              </tr>
            ) : (
              (data?.indicators ?? []).map((ind) => (
                <tr key={ind.id}>
                  <td>
                    <strong className="amber">{ind.id}</strong>
                  </td>
                  <td>
                    <div>{ind.name}</div>
                    {ind.error && (
                      <div className="neg" style={{ fontSize: 10 }}>
                        {ind.error}
                      </div>
                    )}
                  </td>
                  <td className="muted">{ind.frequency}</td>
                  <td className="num">
                    <strong>
                      {ind.latestValue != null ? `${formatNum(ind.latestValue)}${ind.unit}` : '—'}
                    </strong>
                  </td>
                  <td className="num muted">
                    {ind.previousValue != null ? `${formatNum(ind.previousValue)}${ind.unit}` : '—'}
                  </td>
                  <td className={`num ${deltaClass(ind.change)}`}>
                    {ind.change != null ? formatSigned(ind.change, 2, ind.unit) : '—'}
                  </td>
                  <td className="muted">{ind.latestDate ?? '—'}</td>
                  <td>
                    <Sparkline points={ind.sparkline} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Panel>

      <Panel
        code="CAL"
        title="Upcoming US Economic Calendar"
        updatedAt={data?.updatedAt}
        badge={<span className="badge badge-amber">PLACEHOLDER</span>}
      >
        <div className="stack-v">
          <p className="muted" style={{ margin: 0 }}>
            {data?.calendarNote ??
              'Economic Calendar Placeholder — no verified free, keyless real-time economic calendar API is configured in this MVP.'}
          </p>
          <table className="data-table">
            <thead>
              <tr>
                <th>Recurring US Release</th>
                <th>Agency</th>
                <th>Typical Schedule</th>
                <th>Primary Impact</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="amber">Employment Situation (NFP / UNRATE)</td>
                <td>BLS</td>
                <td>First Friday of month, 08:30 ET</td>
                <td>Rates, USD, Equities</td>
              </tr>
              <tr>
                <td className="amber">Consumer Price Index (CPI)</td>
                <td>BLS</td>
                <td>Mid-month (~10th–14th), 08:30 ET</td>
                <td>Yields, Inflation Expectations</td>
              </tr>
              <tr>
                <td className="amber">Personal Income &amp; Outlays (Core PCE)</td>
                <td>BEA</td>
                <td>Last week of month, 08:30 ET</td>
                <td>Fed Policy Path</td>
              </tr>
              <tr>
                <td className="amber">FOMC Rate Decision &amp; Statement</td>
                <td>Federal Reserve</td>
                <td>8 scheduled meetings / year, 14:00 ET</td>
                <td>Cross-Asset Volatility</td>
              </tr>
              <tr>
                <td className="amber">GDP Advance / Second / Third Estimate</td>
                <td>BEA</td>
                <td>Last Thursday of month, 08:30 ET</td>
                <td>Growth Regime</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
