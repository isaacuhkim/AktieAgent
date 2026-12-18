import { useCallback, useEffect, useState } from 'react';
import type { GeoRegion, GeoResponse, GeoTopic } from '@core/types/index';
import { api, formatRelativeTime, openExternalLink } from '../lib/api';
import { Panel } from '../components/Panel';

interface GeopoliticsDashboardProps {
  refreshToken: number;
}

const REGIONS: GeoRegion[] = [
  'North America',
  'Europe',
  'Asia-Pacific',
  'Middle East',
  'Latin America',
  'Africa',
  'Global',
];

const TOPICS: Array<{ id: GeoTopic; label: string }> = [
  { id: 'sanctions', label: 'SANCTIONS' },
  { id: 'conflicts', label: 'CONFLICTS' },
  { id: 'trade', label: 'TRADE/TARIFFS' },
  { id: 'central-banks', label: 'CENTRAL BANKS' },
  { id: 'energy', label: 'ENERGY' },
  { id: 'macro', label: 'MACRO' },
];

export function GeopoliticsDashboard({ refreshToken }: GeopoliticsDashboardProps) {
  const [data, setData] = useState<GeoResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [topicFilter, setTopicFilter] = useState<GeoTopic | ''>('');

  const load = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getGeo(forceRefresh);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load geopolitics feed');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(refreshToken > 0);
  }, [load, refreshToken]);

  const filterItems = (items = data?.items ?? []) =>
    topicFilter ? items.filter((item) => item.topics.includes(topicFilter)) : items;

  const activeRegions = REGIONS.filter(
    (region) => filterItems(data?.byRegion?.[region] ?? []).length > 0,
  );

  return (
    <div className="stack-v">
      <Panel
        code="GEO"
        title="Geopolitics & Macro Risk Monitor"
        updatedAt={data?.updatedAt}
        loading={loading}
        error={error}
        warnings={data?.warnings}
        badge={<span className="badge">{data?.provider ?? 'GDELT DOC 2.0'}</span>}
        onRefresh={() => void load(true)}
      >
        <div className="filter-bar" style={{ marginBottom: 0 }}>
          <button
            type="button"
            className={`btn btn-xs ${topicFilter === '' ? 'btn-amber' : ''}`}
            onClick={() => setTopicFilter('')}
          >
            ALL TOPICS ({data?.items.length ?? 0})
          </button>
          {TOPICS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`btn btn-xs ${topicFilter === t.id ? 'btn-amber' : ''}`}
              onClick={() => setTopicFilter(topicFilter === t.id ? '' : t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </Panel>

      {activeRegions.length === 0 ? (
        <Panel code="REG" title="Regional Breakdown" updatedAt={data?.updatedAt} loading={loading}>
          <div className="muted" style={{ padding: 16, textAlign: 'center' }}>
            {loading
              ? 'Loading geopolitical headlines...'
              : 'No geopolitical headlines available for this filter.'}
          </div>
        </Panel>
      ) : (
        <div className="grid-2">
          {activeRegions.map((region) => {
            const regionItems = filterItems(data?.byRegion?.[region] ?? []).slice(0, 10);
            return (
              <Panel
                key={region}
                code={region.slice(0, 4).toUpperCase()}
                title={region}
                updatedAt={data?.updatedAt}
                badge={<span className="badge">{regionItems.length}</span>}
              >
                <div className="headline-list">
                  {regionItems.map((item) => (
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
                        {item.topics.map((topic) => (
                          <span key={topic} className="badge badge-amber">
                            {topic}
                          </span>
                        ))}
                      </div>
                    </article>
                  ))}
                </div>
              </Panel>
            );
          })}
        </div>
      )}
    </div>
  );
}
