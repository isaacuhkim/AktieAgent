import { useCallback, useEffect, useState } from 'react';
import type { NewsResponse } from '@core/types/index';
import { api, formatRelativeTime, openExternalLink } from '../lib/api';
import { Panel } from '../components/Panel';

interface NewsDashboardProps {
  refreshToken: number;
}

export function NewsDashboard({ refreshToken }: NewsDashboardProps) {
  const [data, setData] = useState<NewsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [symbolFilter, setSymbolFilter] = useState<string>('');
  const [searchText, setSearchText] = useState('');

  const load = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getNews(undefined, forceRefresh);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load news feeds');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(refreshToken > 0);
  }, [load, refreshToken]);

  const items = (data?.items ?? []).filter((item) => {
    if (symbolFilter && !item.matchedSymbols.includes(symbolFilter)) return false;
    if (searchText.trim()) {
      const q = searchText.trim().toLowerCase();
      return (
        item.title.toLowerCase().includes(q) ||
        item.source.toLowerCase().includes(q) ||
        (item.summary ?? '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const symbolsWithHits = (data?.availableSymbols ?? []).filter((sym) =>
    (data?.items ?? []).some((i) => i.matchedSymbols.includes(sym)),
  );

  return (
    <Panel
      code="NEWS"
      title="Financial News Wire (Aggregated RSS)"
      updatedAt={data?.updatedAt}
      loading={loading}
      error={error}
      warnings={data?.warnings}
      badge={<span className="badge">{items.length} HEADLINES</span>}
      onRefresh={() => void load(true)}
    >
      <div className="filter-bar">
        <button
          type="button"
          className={`btn btn-xs ${symbolFilter === '' ? 'btn-amber' : ''}`}
          onClick={() => setSymbolFilter('')}
        >
          ALL
        </button>
        {symbolsWithHits.map((sym) => (
          <button
            key={sym}
            type="button"
            className={`btn btn-xs ${symbolFilter === sym ? 'btn-amber' : ''}`}
            onClick={() => setSymbolFilter(symbolFilter === sym ? '' : sym)}
          >
            ${sym}
          </button>
        ))}
        <input
          className="input"
          style={{ marginLeft: 'auto', minWidth: 190 }}
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          placeholder="Filter headlines..."
          aria-label="Filter news headlines"
        />
      </div>

      {data?.sources && data.sources.length > 0 && (
        <div className="muted" style={{ fontSize: 10, marginBottom: 6 }}>
          SOURCES: {data.sources.join(' · ')}
        </div>
      )}

      <div className="headline-list">
        {items.length === 0 ? (
          <div className="muted" style={{ padding: 16, textAlign: 'center' }}>
            {loading ? 'Fetching RSS feeds...' : 'No headlines match the active filter.'}
          </div>
        ) : (
          items.map((item) => (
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
                {item.matchedSymbols.map((sym) => (
                  <span key={sym} className="badge badge-amber">
                    {sym}
                  </span>
                ))}
              </div>
            </article>
          ))
        )}
      </div>
    </Panel>
  );
}
