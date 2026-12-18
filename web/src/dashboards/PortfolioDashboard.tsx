import { useCallback, useEffect, useState } from 'react';
import type { PortfolioHoldingRow, PortfolioSummary } from '@core/types/index';
import {
  api,
  deltaClass,
  formatCurrency,
  formatNum,
  formatSigned,
} from '../lib/api';
import { Panel } from '../components/Panel';
import { AllocationChart } from '../components/Charts';

interface PortfolioDashboardProps {
  refreshToken: number;
  onPortfolioChanged: () => void;
}

export function PortfolioDashboard({
  refreshToken,
  onPortfolioChanged,
}: PortfolioDashboardProps) {
  const [data, setData] = useState<PortfolioSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [symbol, setSymbol] = useState('');
  const [shares, setShares] = useState('');
  const [avgCost, setAvgCost] = useState('');
  const [notes, setNotes] = useState('');
  const [editingSymbol, setEditingSymbol] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [showCsv, setShowCsv] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvMode, setCsvMode] = useState<'replace' | 'merge'>('replace');
  const [csvMsg, setCsvMsg] = useState<string | null>(null);

  const load = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const summary = await api.getPortfolio(forceRefresh);
      setData(summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load portfolio');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(refreshToken > 0);
  }, [load, refreshToken]);

  const resetForm = () => {
    setSymbol('');
    setShares('');
    setAvgCost('');
    setNotes('');
    setEditingSymbol(null);
    setFormError(null);
  };

  const handleEdit = (row: PortfolioHoldingRow) => {
    setEditingSymbol(row.symbol);
    setSymbol(row.symbol);
    setShares(String(row.shares));
    setAvgCost(String(row.avgCost));
    setNotes(row.notes ?? '');
    setFormError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    try {
      const payload = {
        symbol: symbol.trim().toUpperCase(),
        shares: Number(shares),
        avgCost: Number(avgCost),
        notes: notes.trim() || undefined,
      };
      const updated = editingSymbol
        ? await api.updateHolding(editingSymbol, payload)
        : await api.addHolding(payload);
      setData(updated);
      resetForm();
      onPortfolioChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (sym: string) => {
    setSubmitting(true);
    try {
      const updated = await api.deleteHolding(sym);
      setData(updated);
      if (editingSymbol === sym) resetForm();
      onPortfolioChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleImportCsv = async () => {
    setCsvMsg(null);
    setSubmitting(true);
    try {
      const result = await api.importPortfolioCsv(csvText, csvMode);
      setData(result.summary);
      setCsvMsg(
        `Imported ${result.importedCount} holding(s)${
          result.errors.length > 0 ? ` (${result.errors.length} row warning(s))` : ''
        }.`,
      );
      setCsvText('');
      onPortfolioChanged();
    } catch (err) {
      setCsvMsg(`Import error: ${err instanceof Error ? err.message : 'Invalid CSV'}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportCsv = () => {
    const a = document.createElement('a');
    a.href = '/api/portfolio/export';
    a.download = 'portfolio.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div className="stack-v">
      {data?.isDemo && (
        <div className="panel-banner demo" style={{ border: '1px solid var(--accent-cyan)' }}>
          <strong>DEMO MODE:</strong> Loaded sample portfolio from{' '}
          <code>data/sample/portfolio.example.json</code>. No real portfolio file has been written
          yet — add, edit, delete, or import holdings to save to <code>DATA_DIR/portfolio.json</code>.
        </div>
      )}

      <div className="ticker-strip">
        <div className="ticker-card" style={{ cursor: 'default' }}>
          <div className="ticker-card-head">
            <span className="ticker-label">Total Value</span>
            <span className="ticker-sym">USD</span>
          </div>
          <div className="ticker-price">{formatCurrency(data?.totalValue)}</div>
          <div className="ticker-chg muted">Cost {formatCurrency(data?.totalCost)}</div>
        </div>

        <div className="ticker-card" style={{ cursor: 'default' }}>
          <div className="ticker-card-head">
            <span className="ticker-label">Day Change</span>
            <span className="ticker-sym">1D</span>
          </div>
          <div className={`ticker-price ${deltaClass(data?.dayChange)}`}>
            {formatCurrency(data?.dayChange, true)}
          </div>
          <div className={`ticker-chg ${deltaClass(data?.dayChangePercent)}`}>
            {formatSigned(data?.dayChangePercent, 2, '%')}
          </div>
        </div>

        <div className="ticker-card" style={{ cursor: 'default' }}>
          <div className="ticker-card-head">
            <span className="ticker-label">Unrealized P/L</span>
            <span className="ticker-sym">TOTAL</span>
          </div>
          <div className={`ticker-price ${deltaClass(data?.totalPnl)}`}>
            {formatCurrency(data?.totalPnl, true)}
          </div>
          <div className={`ticker-chg ${deltaClass(data?.totalPnlPercent)}`}>
            {formatSigned(data?.totalPnlPercent, 2, '%')}
          </div>
        </div>

        <div className="ticker-card" style={{ cursor: 'default' }}>
          <div className="ticker-card-head">
            <span className="ticker-label">Positions</span>
            <span className="ticker-sym">COUNT</span>
          </div>
          <div className="ticker-price">{data?.holdings.length ?? 0}</div>
          <div className="ticker-chg muted">
            {data?.isDemo ? 'Sample Mode' : 'Saved Locally'}
          </div>
        </div>
      </div>

      <div className="grid-port">
        <Panel
          code="PORT"
          title="Portfolio Holdings"
          updatedAt={data?.updatedAt}
          loading={loading}
          error={error}
          warnings={data?.warnings}
          badge={data?.isDemo ? <span className="badge badge-cyan">DEMO</span> : undefined}
          actions={
            <>
              <button
                type="button"
                className="btn btn-xs"
                onClick={() => setShowCsv((v) => !v)}
              >
                {showCsv ? 'HIDE CSV' : 'IMPORT CSV'}
              </button>
              <button type="button" className="btn btn-xs" onClick={handleExportCsv}>
                EXPORT CSV
              </button>
            </>
          }
          onRefresh={() => void load(true)}
        >
          <form className="inline-form" onSubmit={handleSubmit} style={{ marginBottom: 10 }}>
            <div className="field">
              <label htmlFor="port-sym">Symbol</label>
              <input
                id="port-sym"
                className="input"
                style={{ width: 82, textTransform: 'uppercase' }}
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                placeholder="AAPL"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="port-shares">Shares</label>
              <input
                id="port-shares"
                className="input"
                type="number"
                step="any"
                min="0.000001"
                style={{ width: 86 }}
                value={shares}
                onChange={(e) => setShares(e.target.value)}
                placeholder="10"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="port-cost">Avg Cost</label>
              <input
                id="port-cost"
                className="input"
                type="number"
                step="any"
                min="0"
                style={{ width: 92 }}
                value={avgCost}
                onChange={(e) => setAvgCost(e.target.value)}
                placeholder="180.00"
                required
              />
            </div>
            <div className="field" style={{ flex: 1, minWidth: 120 }}>
              <label htmlFor="port-notes">Notes (optional)</label>
              <input
                id="port-notes"
                className="input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Thesis / sleeve"
              />
            </div>
            <button type="submit" className="btn btn-amber" disabled={submitting}>
              {editingSymbol ? `UPDATE ${editingSymbol}` : 'ADD HOLDING'}
            </button>
            {editingSymbol && (
              <button type="button" className="btn" onClick={resetForm}>
                CANCEL
              </button>
            )}
          </form>
          {formError && <div className="neg" style={{ marginBottom: 8 }}>{formError}</div>}

          {showCsv && (
            <div
              className="stack-v"
              style={{
                padding: 8,
                marginBottom: 10,
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-strong)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <span className="amber">CSV IMPORT (columns: symbol,shares,avgCost,notes)</span>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <select
                    className="select"
                    value={csvMode}
                    onChange={(e) => setCsvMode(e.target.value as 'replace' | 'merge')}
                  >
                    <option value="replace">Replace portfolio</option>
                    <option value="merge">Merge / upsert</option>
                  </select>
                  <input type="file" accept=".csv,text/csv" onChange={handleCsvFile} />
                </div>
              </div>
              <textarea
                className="textarea"
                rows={4}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder={'symbol,shares,avgCost,notes\nAAPL,10,185.50,Core tech\nMSFT,5,410.00,Cloud'}
              />
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn btn-amber"
                  disabled={submitting || !csvText.trim()}
                  onClick={() => void handleImportCsv()}
                >
                  RUN IMPORT
                </button>
                {csvMsg && <span className="amber">{csvMsg}</span>}
              </div>
            </div>
          )}

          <table className="data-table">
            <thead>
              <tr>
                <th>Symbol</th>
                <th className="num">Shares</th>
                <th className="num">Avg Cost</th>
                <th className="num">Last</th>
                <th className="num">Mkt Value</th>
                <th className="num">P/L $</th>
                <th className="num">P/L %</th>
                <th className="num">Weight</th>
                <th className="num">Actions</th>
              </tr>
            </thead>
            <tbody>
              {(data?.holdings ?? []).length === 0 ? (
                <tr>
                  <td colSpan={9} className="muted" style={{ textAlign: 'center', padding: 16 }}>
                    {loading ? 'Loading portfolio...' : 'No holdings. Add a position or import CSV.'}
                  </td>
                </tr>
              ) : (
                (data?.holdings ?? []).map((row) => (
                  <tr key={row.symbol}>
                    <td>
                      <strong className="amber">{row.symbol}</strong>
                      {row.notes && (
                        <div className="muted" style={{ fontSize: 10 }}>
                          {row.notes}
                        </div>
                      )}
                    </td>
                    <td className="num">{formatNum(row.shares, row.shares % 1 === 0 ? 0 : 4)}</td>
                    <td className="num">{formatCurrency(row.avgCost)}</td>
                    <td className="num">
                      {row.priceUnavailable ? (
                        <span className="muted" title="Live quote unavailable">
                          N/A
                        </span>
                      ) : (
                        <>
                          <div>{formatCurrency(row.lastPrice)}</div>
                          <div className={deltaClass(row.dayChangePercent)} style={{ fontSize: 10 }}>
                            {formatSigned(row.dayChangePercent, 2, '%')}
                          </div>
                        </>
                      )}
                    </td>
                    <td className="num">{formatCurrency(row.marketValue)}</td>
                    <td className={`num ${deltaClass(row.totalPnl)}`}>
                      {formatCurrency(row.totalPnl, true)}
                    </td>
                    <td className={`num ${deltaClass(row.totalPnlPercent)}`}>
                      {formatSigned(row.totalPnlPercent, 2, '%')}
                    </td>
                    <td className="num">{formatNum(row.weight, 1)}%</td>
                    <td className="num">
                      <button
                        type="button"
                        className="btn btn-xs"
                        style={{ marginRight: 4 }}
                        onClick={() => handleEdit(row)}
                      >
                        EDIT
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs btn-danger"
                        onClick={() => void handleDelete(row.symbol)}
                        disabled={submitting}
                      >
                        DEL
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </Panel>

        <Panel
          code="ALLOC"
          title="Weight Allocation"
          updatedAt={data?.updatedAt}
          loading={loading}
        >
          <AllocationChart
            items={(data?.holdings ?? []).map((h) => ({
              symbol: h.symbol,
              weight: h.weight,
              marketValue: h.marketValue,
            }))}
          />
        </Panel>
      </div>
    </div>
  );
}
