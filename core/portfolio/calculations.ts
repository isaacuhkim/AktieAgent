import type { HoldingInput, MarketQuote, PortfolioHoldingRow, PortfolioSummary } from '../types/index.js';

export function normalizeSymbol(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9.^=-]/g, '');
}

export function validateHoldingInput(input: HoldingInput): HoldingInput {
  const symbol = normalizeSymbol(input.symbol);
  if (!symbol || symbol.length > 15) {
    throw new Error('Invalid ticker symbol');
  }
  const shares = Number(input.shares);
  const avgCost = Number(input.avgCost);
  if (!Number.isFinite(shares) || shares <= 0) {
    throw new Error(`Shares must be a positive number for ${symbol}`);
  }
  if (!Number.isFinite(avgCost) || avgCost < 0) {
    throw new Error(`Average cost must be zero or positive for ${symbol}`);
  }
  const notes = typeof input.notes === 'string' ? input.notes.trim().slice(0, 120) : undefined;
  return {
    symbol,
    shares: roundTo(shares, 6),
    avgCost: roundTo(avgCost, 4),
    ...(notes ? { notes } : {}),
  };
}

export function calculatePortfolio(
  holdings: HoldingInput[],
  quotesBySymbol: Map<string, MarketQuote>,
  isDemo: boolean,
  warnings: string[] = [],
  updatedAt = new Date().toISOString(),
): PortfolioSummary {
  const rowsWithoutWeights = holdings.map((h) => {
    const symbol = normalizeSymbol(h.symbol);
    const quote = quotesBySymbol.get(symbol);
    const hasLivePrice = quote != null && quote.price != null && Number.isFinite(quote.price);
    const effectivePrice = hasLivePrice ? quote.price! : h.avgCost;
    const costBasis = h.shares * h.avgCost;
    const marketValue = h.shares * effectivePrice;
    const totalPnl = marketValue - costBasis;
    const totalPnlPercent = costBasis > 0 ? (totalPnl / costBasis) * 100 : 0;
    const dayChangePerShare = hasLivePrice && quote.change != null ? quote.change : 0;
    const dayPnl = h.shares * dayChangePerShare;

    return {
      symbol,
      shares: h.shares,
      avgCost: h.avgCost,
      notes: h.notes,
      lastPrice: hasLivePrice ? quote.price! : null,
      dayChange: hasLivePrice ? quote.change : null,
      dayChangePercent: hasLivePrice ? quote.changePercent : null,
      marketValue: roundTo(marketValue, 2),
      costBasis: roundTo(costBasis, 2),
      totalPnl: roundTo(totalPnl, 2),
      totalPnlPercent: roundTo(totalPnlPercent, 2),
      dayPnl: roundTo(dayPnl, 2),
      weight: 0,
      priceUnavailable: !hasLivePrice,
    } satisfies PortfolioHoldingRow;
  });

  const totalValue = rowsWithoutWeights.reduce((acc, row) => acc + row.marketValue, 0);
  const totalCost = rowsWithoutWeights.reduce((acc, row) => acc + row.costBasis, 0);
  const totalPnl = totalValue - totalCost;
  const totalPnlPercent = totalCost > 0 ? (totalPnl / totalCost) * 100 : 0;
  const dayChange = rowsWithoutWeights.reduce((acc, row) => acc + row.dayPnl, 0);
  const prevTotalValue = totalValue - dayChange;
  const dayChangePercent = prevTotalValue > 0 ? (dayChange / prevTotalValue) * 100 : 0;

  const rows: PortfolioHoldingRow[] = rowsWithoutWeights.map((row) => ({
    ...row,
    weight: totalValue > 0 ? roundTo((row.marketValue / totalValue) * 100, 2) : 0,
  }));

  rows.sort((a, b) => b.marketValue - a.marketValue);

  return {
    isDemo,
    totalValue: roundTo(totalValue, 2),
    totalCost: roundTo(totalCost, 2),
    totalPnl: roundTo(totalPnl, 2),
    totalPnlPercent: roundTo(totalPnlPercent, 2),
    dayChange: roundTo(dayChange, 2),
    dayChangePercent: roundTo(dayChangePercent, 2),
    holdings: rows,
    updatedAt,
    warnings,
  };
}

export interface CsvParseResult {
  holdings: HoldingInput[];
  errors: string[];
}

export function parseHoldingsCsv(csvText: string): CsvParseResult {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    return { holdings: [], errors: ['CSV input is empty'] };
  }

  const firstCells = splitCsvLine(lines[0]).map((c) => c.toLowerCase().trim());
  const hasHeader =
    firstCells.some((c) => ['symbol', 'ticker'].includes(c)) ||
    firstCells.some((c) => ['shares', 'qty', 'quantity'].includes(c));

  let symbolIdx = 0;
  let sharesIdx = 1;
  let avgCostIdx = 2;
  let notesIdx = 3;
  let startRow = 0;

  if (hasHeader) {
    startRow = 1;
    symbolIdx = firstCells.findIndex((c) => ['symbol', 'ticker'].includes(c));
    sharesIdx = firstCells.findIndex((c) => ['shares', 'qty', 'quantity'].includes(c));
    avgCostIdx = firstCells.findIndex((c) =>
      ['avgcost', 'avg_cost', 'cost', 'average_cost', 'price', 'cost_basis'].includes(c),
    );
    notesIdx = firstCells.findIndex((c) => ['notes', 'note', 'memo'].includes(c));

    if (symbolIdx < 0 || sharesIdx < 0 || avgCostIdx < 0) {
      return {
        holdings: [],
        errors: ['CSV header must include symbol, shares, and avgCost columns'],
      };
    }
  }

  const bySymbol = new Map<string, HoldingInput>();
  const errors: string[] = [];

  for (let i = startRow; i < lines.length; i += 1) {
    const cells = splitCsvLine(lines[i]);
    const rawSymbol = cells[symbolIdx] ?? '';
    const rawShares = (cells[sharesIdx] ?? '').replace(/[$,]/g, '').trim();
    const rawCost = (cells[avgCostIdx] ?? '').replace(/[$,]/g, '').trim();
    const rawNotes = notesIdx >= 0 ? (cells[notesIdx] ?? '').trim() : undefined;

    try {
      const parsed = validateHoldingInput({
        symbol: rawSymbol,
        shares: Number(rawShares),
        avgCost: Number(rawCost),
        notes: rawNotes || undefined,
      });

      const existing = bySymbol.get(parsed.symbol);
      if (existing) {
        // Combine duplicate rows by weighted average cost
        const combinedShares = existing.shares + parsed.shares;
        const weightedCost =
          (existing.shares * existing.avgCost + parsed.shares * parsed.avgCost) / combinedShares;
        bySymbol.set(parsed.symbol, {
          symbol: parsed.symbol,
          shares: roundTo(combinedShares, 6),
          avgCost: roundTo(weightedCost, 4),
          notes: parsed.notes || existing.notes,
        });
      } else {
        bySymbol.set(parsed.symbol, parsed);
      }
    } catch (err) {
      errors.push(`Row ${i + 1}: ${err instanceof Error ? err.message : 'Invalid row'}`);
    }
  }

  return { holdings: Array.from(bySymbol.values()), errors };
}

export function serializeHoldingsCsv(holdings: HoldingInput[]): string {
  const header = 'symbol,shares,avgCost,notes';
  const rows = holdings.map((h) => {
    const escapedNotes = h.notes ? `"${h.notes.replace(/"/g, '""')}"` : '';
    return `${h.symbol},${h.shares},${h.avgCost},${escapedNotes}`;
  });
  return [header, ...rows].join('\n') + '\n';
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function roundTo(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}
