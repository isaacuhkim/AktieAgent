import { useEffect, useRef, useState } from 'react';
import type { DashboardId } from '@core/types/index';

export interface CommandEntry {
  id: DashboardId;
  label: string;
  shortcut: string;
  description: string;
}

export const COMMANDS: CommandEntry[] = [
  { id: 'MKT', label: 'Market', shortcut: '1', description: 'Indices, macro, watchlist & chart' },
  { id: 'ECO', label: 'Economic', shortcut: '2', description: 'US macro indicators (FRED) & calendar' },
  { id: 'PORT', label: 'Portfolio', shortcut: '3', description: 'Holdings, P/L, allocation & CSV' },
  { id: 'NEWS', label: 'News', shortcut: '4', description: 'Aggregated financial RSS headlines' },
  { id: 'GEO', label: 'Geopolitics', shortcut: '5', description: 'GDELT & global macro headlines by region' },
  { id: 'DAILY', label: 'Daily Brief', shortcut: '6', description: 'Unified desk snapshot across modules' },
  { id: 'SET', label: 'Settings', shortcut: '7', description: 'Auto-refresh, watchlist & API keys' },
];

interface CommandBarProps {
  active: DashboardId;
  onSelect: (id: DashboardId) => void;
  onRefreshAll: () => void;
  refreshingAll: boolean;
  isDemoPortfolio: boolean;
}

export function CommandBar({
  active,
  onSelect,
  onRefreshAll,
  refreshingAll,
  isDemoPortfolio,
}: CommandBarProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
        setOpen(true);
        return;
      }

      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        if (e.key === 'Escape') {
          setOpen(false);
          inputRef.current?.blur();
        }
        return;
      }

      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const match = COMMANDS.find((c) => c.shortcut === e.key);
        if (match) {
          e.preventDefault();
          onSelect(match.id);
        } else if (e.key.toLowerCase() === 'r') {
          e.preventDefault();
          onRefreshAll();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onSelect, onRefreshAll]);

  const trimmed = query.trim().toUpperCase();
  const filtered = trimmed
    ? COMMANDS.filter(
        (c) =>
          c.id.includes(trimmed) ||
          c.label.toUpperCase().includes(trimmed) ||
          c.description.toUpperCase().includes(trimmed),
      )
    : COMMANDS;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (trimmed === 'REFRESH' || trimmed === 'REF') {
      onRefreshAll();
      setQuery('');
      setOpen(false);
      inputRef.current?.blur();
      return;
    }
    const exact = COMMANDS.find((c) => c.id === trimmed);
    const target = exact ?? filtered[0];
    if (target) {
      onSelect(target.id);
      setQuery('');
      setOpen(false);
      inputRef.current?.blur();
    }
  };

  return (
    <header className="topbar">
      <div className="brand-tag" title="Financial Terminal MVP">
        <span>TERM</span>
        {isDemoPortfolio && <span className="badge badge-cyan">DEMO</span>}
      </div>

      <form className="command-form" onSubmit={handleSubmit}>
        <span className="command-prefix">&gt;</span>
        <input
          ref={inputRef}
          className="command-input"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          placeholder="CMD: MKT, PORT, ECO..."
          aria-label="Command bar"
        />
        <span className="command-kbd">⌘K</span>
        {open && filtered.length > 0 && (
          <div className="command-suggestions">
            {filtered.map((cmd) => (
              <button
                key={cmd.id}
                type="button"
                className="command-suggestion-item"
                onMouseDown={() => {
                  onSelect(cmd.id);
                  setQuery('');
                  setOpen(false);
                }}
              >
                <span>
                  <strong className="amber">{cmd.id}</strong> — {cmd.label}
                </span>
                <span className="muted">[{cmd.shortcut}]</span>
              </button>
            ))}
          </div>
        )}
      </form>

      <nav className="nav-tabs" aria-label="Dashboards">
        {COMMANDS.map((cmd) => (
          <button
            key={cmd.id}
            type="button"
            className={`nav-tab ${active === cmd.id ? 'active' : ''}`}
            onClick={() => onSelect(cmd.id)}
            title={`${cmd.label} (Key ${cmd.shortcut})`}
          >
            <span className="nav-tab-key">{cmd.shortcut}</span>
            <span>{cmd.id}</span>
          </button>
        ))}
      </nav>

      <div className="topbar-actions">
        <button
          type="button"
          className="btn btn-amber"
          onClick={onRefreshAll}
          disabled={refreshingAll}
          title="Clear server cache and refresh active data (Shortcut: R)"
        >
          {refreshingAll ? 'REFRESHING...' : 'REFRESH ALL'}
        </button>
      </div>
    </header>
  );
}
