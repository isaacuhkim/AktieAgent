import { useCallback, useEffect, useState } from 'react';
import type { DailyBriefResponse, DashboardId } from '@core/types/index';
import {
  api,
  deltaClass,
  formatCurrency,
  formatNum,
  formatRelativeTime,
  formatSigned,
  formatTime,
  openExternalLink,
} from '../lib/api';
import { Panel } from '../components/Panel';

interface DailyBriefDashboardProps {
  refreshToken: number;
  onNavigate: (id: DashboardId) => void;
}

export function DailyBriefDashboard({
  refreshToken,
  onNavigate,
}: DailyBriefDashboardProps) {
  const [data, setData] = useState<DailyBriefResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDaily(forceRefresh);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to compose daily brief');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(refreshToken > 0);
  }, [load, refreshToken]);

  return (
    <div className="stack-v">
      <Panel
        code="DAILY"
        title="Desk Daily Brief"
        updatedAt={data?.generatedAt}
        loading={loading}
        error={error}
        warnings={data?.warnings}
        badge={
          <span className="badge badge-amber">
            GENERATED {formatTime(data?.generatedAt)}
          </span>
        }
        onRefresh={() => void load(true)}
      >
        <div className="ticker-strip">
          {(data?.marketSnapshot ?? []).map((q) => (
            <button
              key={q.symbol}
              type="button"
              className="ticker-card"
              onClick={() => onNavigate('MKT')}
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
                {formatSigned(q.changePercent, 2, '%')}
              </div>
            </button>
          ))}
        </div>
      </Panel>

      <div className="grid-daily">
        <Panel
          code="PORT"
          title="Portfolio Snapshot & Top Movers"
          updatedAt={data?.generatedAt}
          badge={data?.isDemoPortfolio ? <span className="badge badge-cyan">DEMO</span> : undefined}
          actions={
            <button type="button" className="btn btn-xs" onClick={() => onNavigate('PORT')}>
              OPEN PORT
            </button>
          }
        >
          {data && (
            <div className="stack-v">
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                <div>
                  <div className="muted" style={{ fontSize: 10 }}>TOTAL VALUE</div>
                  <strong>{formatCurrency(data.portfolioTotals.totalValue)}</strong>
                </div>
                <div>
                  <div className="muted" style={{ fontSize: 10 }}>DAY CHG</div>
                  <strong className={deltaClass(data.portfolioTotals.dayChange)}>
                    {formatCurrency(data.portfolioTotals.dayChange, true)} (
                    {formatSigned(data.portfolioTotals.dayChangePercent, 2, '%')})
                  </strong>
                </div>
                <div>
                  <div className="muted" style={{ fontSize: 10 }}>UNREALIZED P/L</div>
                  <strong className={deltaClass(data.portfolioTotals.totalPnl)}>
                    {formatCurrency(data.portfolioTotals.totalPnl, true)} (
                    {formatSigned(data.portfolioTotals.totalPnlPercent, 2, '%')})
                  </strong>
                </div>
              </div>

              <table className="data-table">
                <thead>
                  <tr>
                    <th>Symbol</th>
                    <th className="num">Last</th>
                    <th className="num">Day %</th>
                    <th className="num">Mkt Value</th>
                    <th className="num">P/L %</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topMovers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="muted" style={{ textAlign: 'center' }}>
                        No holdings.
                      </td>
                    </tr>
                  ) : (
                    data.topMovers.map((h) => (
                      <tr key={h.symbol}>
                        <td>
                          <strong className="amber">{h.symbol}</strong>
                        </td>
                        <td className="num">{formatCurrency(h.lastPrice)}</td>
                        <td className={`num ${deltaClass(h.dayChangePercent)}`}>
                          {formatSigned(h.dayChangePercent, 2, '%')}
                        </td>
                        <td className="num">{formatCurrency(h.marketValue)}</td>
                        <td className={`num ${deltaClass(h.totalPnlPercent)}`}>
                          {formatSigned(h.totalPnlPercent, 2, '%')}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel
          code="ECO"
          title="Key Economic Indicators"
          updatedAt={data?.generatedAt}
          actions={
            <button type="button" className="btn btn-xs" onClick={() => onNavigate('ECO')}>
              OPEN ECO
            </button>
          }
        >
          <table className="data-table">
            <thead>
              <tr>
                <th>Indicator</th>
                <th className="num">Latest</th>
                <th className="num">Prev</th>
                <th className="num">Delta</th>
                <th>As Of</th>
              </tr>
            </thead>
            <tbody>
              {(data?.ecoHighlights ?? []).map((ind) => (
                <tr key={ind.id}>
                  <td>
                    <strong className="amber">{ind.shortName}</strong>
                  </td>
                  <td className="num">
                    {ind.latestValue != null ? `${formatNum(ind.latestValue)}${ind.unit}` : '—'}
                  </td>
                  <td className="num muted">
                    {ind.previousValue != null ? `${formatNum(ind.previousValue)}${ind.unit}` : '—'}
                  </td>
                  <td className={`num ${deltaClass(ind.change)}`}>
                    {ind.change != null ? formatSigned(ind.change, 2, ind.unit) : '—'}
                  </td>
                  <td className="muted">{ind.latestDate ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        <Panel
          code="NEWS"
          title="Top 5 Financial Headlines"
          updatedAt={data?.generatedAt}
          actions={
            <button type="button" className="btn btn-xs" onClick={() => onNavigate('NEWS')}>
              OPEN NEWS
            </button>
          }
        >
          <div className="headline-list">
            {(data?.topNews ?? []).length === 0 ? (
              <div className="muted">{loading ? 'Loading...' : 'No news items available.'}</div>
            ) : (
              (data?.topNews ?? []).map((item) => (
                <article key={item.id} className="headline-row">
                  <button
                    type="button"
                    className="headline-link"
                    onClick={() => openExternalLink(item.link)}
                  >
                    {item.title}
                  </button>
                  <div className="headline-meta">
                    <span className="badge">{item.source}</span>
                    <span>{formatRelativeTime(item.publishedAt)}</span>
                  </div>
                </article>
              ))
            )}
          </div>
        </Panel>

        <Panel
          code="GEO"
          title="Top 5 Geopolitics Headlines"
          updatedAt={data?.generatedAt}
          actions={
            <button type="button" className="btn btn-xs" onClick={() => onNavigate('GEO')}>
              OPEN GEO
            </button>
          }
        >
          <div className="headline-list">
            {(data?.topGeo ?? []).length === 0 ? (
              <div className="muted">{loading ? 'Loading...' : 'No geopolitics items available.'}</div>
            ) : (
              (data?.topGeo ?? []).map((item) => (
                <article key={item.id} className="headline-row">
                  <button
                    type="button"
                    className="headline-link"
                    onClick={() => openExternalLink(item.link)}
                  >
                    {item.title}
                  </button>
                  <div className="headline-meta">
                    <span className="badge badge-amber">{item.region}</span>
                    <span className="badge">{item.source}</span>
                    <span>{formatRelativeTime(item.publishedAt)}</span>
                  </div>
                </article>
              ))
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
