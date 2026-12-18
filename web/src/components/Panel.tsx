import type { ReactNode } from 'react';
import { formatTime } from '../lib/api';

interface PanelProps {
  code: string;
  title: string;
  updatedAt?: string | null;
  loading?: boolean;
  error?: string | null;
  warnings?: string[];
  badge?: ReactNode;
  actions?: ReactNode;
  onRefresh?: () => void;
  children: ReactNode;
}

export function Panel({
  code,
  title,
  updatedAt,
  loading,
  error,
  warnings,
  badge,
  actions,
  onRefresh,
  children,
}: PanelProps) {
  return (
    <section className="panel">
      <header className="panel-header">
        <div className="panel-title-group">
          <span className="panel-code">{code}</span>
          <span className="panel-title">{title}</span>
          {badge}
        </div>
        <div className="panel-meta">
          {actions}
          <span className="panel-ts" title={updatedAt ?? undefined}>
            {loading ? 'LOADING...' : `UPD ${formatTime(updatedAt)}`}
          </span>
          {onRefresh && (
            <button
              type="button"
              className="btn btn-xs"
              onClick={onRefresh}
              disabled={loading}
              title={`Refresh ${code}`}
            >
              {loading ? '...' : 'REF'}
            </button>
          )}
        </div>
      </header>
      {error && <div className="panel-banner err">ERROR: {error}</div>}
      {!error && warnings && warnings.length > 0 && (
        <div className="panel-banner warn">{warnings[0]}</div>
      )}
      <div className="panel-body">{children}</div>
    </section>
  );
}
