import { useEffect, useState } from 'react';
import type { SettingsResponse } from '@core/types/index';
import { api } from '../lib/api';
import { Panel } from './Panel';

interface SettingsViewProps {
  settings: SettingsResponse | null;
  onSettingsUpdated: (next: SettingsResponse) => void;
  onRefreshAll: () => void;
}

const REFRESH_OPTIONS = [
  { label: 'Manual only (Off)', value: 0 },
  { label: 'Every 30 seconds', value: 30 },
  { label: 'Every 60 seconds', value: 60 },
  { label: 'Every 5 minutes', value: 300 },
  { label: 'Every 10 minutes', value: 600 },
];

export function SettingsView({
  settings,
  onSettingsUpdated,
  onRefreshAll,
}: SettingsViewProps) {
  const [autoRefresh, setAutoRefresh] = useState<number>(settings?.autoRefreshSeconds ?? 0);
  const [watchlistText, setWatchlistText] = useState<string>(
    (settings?.watchlist ?? []).join(', '),
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isElectron = Boolean(window.terminalApi?.isElectron);
  const [safeStorageAvailable, setSafeStorageAvailable] = useState(false);
  const [fredInput, setFredInput] = useState('');
  const [fredSavedMsg, setFredSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (settings) {
      setAutoRefresh(settings.autoRefreshSeconds);
      setWatchlistText(settings.watchlist.join(', '));
    }
  }, [settings]);

  useEffect(() => {
    if (!isElectron || !window.terminalApi) return;
    window.terminalApi.safeStorage
      .isAvailable()
      .then((avail) => setSafeStorageAvailable(avail))
      .catch(() => setSafeStorageAvailable(false));
  }, [isElectron]);

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const symbols = watchlistText
        .split(/[\s,]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      const updated = await api.saveSettings({
        autoRefreshSeconds: autoRefresh,
        watchlist: symbols,
      });
      onSettingsUpdated(updated);
      setMessage('Settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveFredKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!window.terminalApi) return;
    setFredSavedMsg(null);
    try {
      const ok = await window.terminalApi.safeStorage.set('FRED_API_KEY', fredInput.trim());
      if (!ok) {
        setFredSavedMsg('OS keychain encryption is unavailable in this session.');
        return;
      }
      setFredInput('');
      await api.clearCache();
      const updated = await api.getSettings();
      onSettingsUpdated(updated);
      setFredSavedMsg(
        updated.fredKeyConfigured
          ? 'FRED API key encrypted & saved in OS safeStorage.'
          : 'FRED API key cleared.',
      );
      onRefreshAll();
    } catch (err) {
      setFredSavedMsg(err instanceof Error ? err.message : 'Failed to store key');
    }
  };

  const handleClearFredKey = async () => {
    if (!window.terminalApi) return;
    await window.terminalApi.safeStorage.set('FRED_API_KEY', '');
    await api.clearCache();
    const updated = await api.getSettings();
    onSettingsUpdated(updated);
    setFredSavedMsg('FRED API key removed. ECO will use public FRED CSV fallback.');
    onRefreshAll();
  };

  return (
    <div className="grid-2">
      <Panel
        code="SET"
        title="Terminal Preferences"
        updatedAt={new Date().toISOString()}
        error={error}
      >
        <form className="stack-v" onSubmit={handleSavePrefs}>
          <div className="field">
            <label htmlFor="auto-refresh">Auto-Refresh Interval</label>
            <select
              id="auto-refresh"
              className="select"
              value={autoRefresh}
              onChange={(e) => setAutoRefresh(Number(e.target.value))}
            >
              {REFRESH_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="watchlist-input">Market Watchlist Symbols (comma-separated)</label>
            <textarea
              id="watchlist-input"
              className="textarea"
              rows={3}
              value={watchlistText}
              onChange={(e) => setWatchlistText(e.target.value)}
              placeholder="AAPL, MSFT, NVDA, SPY, QQQ"
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="submit" className="btn btn-amber" disabled={saving}>
              {saving ? 'SAVING...' : 'SAVE PREFERENCES'}
            </button>
            {message && <span className="pos">{message}</span>}
          </div>
        </form>
      </Panel>

      <Panel
        code="KEY"
        title="API Keys & Data Privacy"
        updatedAt={new Date().toISOString()}
        badge={
          settings?.fredKeyConfigured ? (
            <span className="badge badge-green">FRED KEY SET</span>
          ) : (
            <span className="badge badge-amber">FRED CSV FALLBACK</span>
          )
        }
      >
        <div className="stack-v">
          <p className="muted" style={{ margin: 0 }}>
            FRED official JSON API uses a free key from St. Louis Fed. Without a key, ECO
            automatically uses FRED&apos;s public CSV endpoint. Keys are never bundled, logged, or
            returned to the browser.
          </p>

          {isElectron ? (
            <form className="stack-v" onSubmit={handleSaveFredKey}>
              <div>
                OS Encryption (<code>safeStorage</code>):{' '}
                <strong className={safeStorageAvailable ? 'pos' : 'neg'}>
                  {safeStorageAvailable ? 'AVAILABLE' : 'UNAVAILABLE'}
                </strong>
              </div>
              <div className="field">
                <label htmlFor="fred-key">FRED API Key (32-char alphanumeric)</label>
                <input
                  id="fred-key"
                  type="password"
                  className="input"
                  value={fredInput}
                  onChange={(e) => setFredInput(e.target.value)}
                  placeholder={
                    settings?.fredKeyConfigured
                      ? '•••••••• (enter new key to replace)'
                      : 'Enter free FRED API key'
                  }
                  autoComplete="off"
                />
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <button
                  type="submit"
                  className="btn btn-amber"
                  disabled={!safeStorageAvailable || !fredInput.trim()}
                >
                  ENCRYPT &amp; SAVE KEY
                </button>
                {settings?.fredKeyConfigured && (
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={handleClearFredKey}
                  >
                    CLEAR KEY
                  </button>
                )}
              </div>
              {fredSavedMsg && <div className="amber">{fredSavedMsg}</div>}
            </form>
          ) : (
            <div className="panel-banner demo" style={{ border: '1px solid var(--border)' }}>
              <strong>Web / Docker Mode:</strong> Supply <code>FRED_API_KEY</code> via container
              environment variables (e.g. <code>docker compose</code> or <code>-e FRED_API_KEY=...</code>).
              Keys are read server-side only and never exposed to the client.
            </div>
          )}

          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
            <div className="amber" style={{ fontWeight: 600, marginBottom: 4 }}>
              KEYBOARD SHORTCUTS
            </div>
            <div className="muted">
              <code>Ctrl/Cmd + K</code> Focus Command Bar &nbsp;|&nbsp; <code>1-7</code> Switch Tabs
              &nbsp;|&nbsp; <code>R</code> Refresh All &nbsp;|&nbsp; <code>ESC</code> Close Menu
            </div>
          </div>
        </div>
      </Panel>
    </div>
  );
}
