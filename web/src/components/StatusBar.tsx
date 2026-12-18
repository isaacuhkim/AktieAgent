import type { HealthResponse } from '@core/types/index';
import { formatTime } from '../lib/api';

interface StatusBarProps {
  health: HealthResponse | null;
  online: boolean;
  lastGlobalRefresh: string | null;
  autoRefreshSeconds: number;
  appVersion: string | null;
}

export function StatusBar({
  health,
  online,
  lastGlobalRefresh,
  autoRefreshSeconds,
  appVersion,
}: StatusBarProps) {
  const statusClass = !online ? 'offline' : health?.status === 'degraded' ? 'degraded' : 'ok';
  const statusLabel = !online
    ? 'DISCONNECTED'
    : health?.status === 'degraded'
      ? 'DEGRADED'
      : 'CONNECTED';

  return (
    <footer className="statusbar">
      <div className="status-group">
        <span>
          <span className={`status-dot ${statusClass}`} />
          <strong>{statusLabel}</strong>
        </span>
        <span>MODE: {(health?.mode ?? 'web').toUpperCase()}</span>
        {appVersion && <span>v{appVersion}</span>}
        {health?.isDemoPortfolio && <span className="badge badge-cyan">DEMO PORTFOLIO</span>}
        <span>LAST REFRESH: {formatTime(lastGlobalRefresh)}</span>
        <span>AUTO: {autoRefreshSeconds > 0 ? `${autoRefreshSeconds}s` : 'OFF'}</span>
      </div>
      <div className="disclaimer">
        Data may be delayed or inaccurate. Not investment advice.
      </div>
    </footer>
  );
}
