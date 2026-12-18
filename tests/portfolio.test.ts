import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { calculatePortfolio } from '../core/portfolio/calculations.js';
import { PortfolioStore } from '../core/portfolio/storage.js';
import type { MarketQuote } from '../core/types/index.js';

test('calculatePortfolio computes market value, P/L, day change, and weights accurately', () => {
  const quotes = new Map<string, MarketQuote>([
    [
      'AAPL',
      {
        symbol: 'AAPL',
        name: 'Apple',
        price: 200,
        change: 4,
        changePercent: 2.04,
        volume: 1000,
        updatedAt: '2026-01-01T00:00:00.000Z',
        category: 'watchlist',
      },
    ],
    [
      'MSFT',
      {
        symbol: 'MSFT',
        name: 'Microsoft',
        price: 300,
        change: -10,
        changePercent: -3.23,
        volume: 2000,
        updatedAt: '2026-01-01T00:00:00.000Z',
        category: 'watchlist',
      },
    ],
  ]);

  const summary = calculatePortfolio(
    [
      { symbol: 'AAPL', shares: 10, avgCost: 150 },
      { symbol: 'MSFT', shares: 5, avgCost: 320 },
    ],
    quotes,
    false,
  );

  // AAPL: cost 1500, value 2000, pnl +500 (+33.33%), dayPnl +40
  // MSFT: cost 1600, value 1500, pnl -100 (-6.25%), dayPnl -50
  // Total: cost 3100, value 3500, pnl +400 (+12.90%), dayChange -10
  assert.equal(summary.totalCost, 3100);
  assert.equal(summary.totalValue, 3500);
  assert.equal(summary.totalPnl, 400);
  assert.equal(summary.totalPnlPercent, 12.9);
  assert.equal(summary.dayChange, -10);
  assert.equal(summary.isDemo, false);

  const aapl = summary.holdings.find((h) => h.symbol === 'AAPL')!;
  const msft = summary.holdings.find((h) => h.symbol === 'MSFT')!;
  assert.equal(aapl.marketValue, 2000);
  assert.equal(aapl.totalPnl, 500);
  assert.equal(aapl.weight, 57.14);
  assert.equal(msft.totalPnl, -100);
  assert.equal(msft.weight, 42.86);
});

test('calculatePortfolio degrades gracefully to cost basis when live price is missing', () => {
  const summary = calculatePortfolio(
    [{ symbol: 'TLT', shares: 20, avgCost: 95 }],
    new Map(),
    true,
  );

  assert.equal(summary.isDemo, true);
  assert.equal(summary.totalValue, 1900);
  assert.equal(summary.totalPnl, 0);
  assert.equal(summary.holdings[0].priceUnavailable, true);
  assert.equal(summary.holdings[0].lastPrice, null);
});

test('PortfolioStore loads sample demo data without creating DATA_DIR/portfolio.json until edited', () => {
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stock-term-test-'));
  const sampleDir = path.resolve('data/sample');

  try {
    const store = new PortfolioStore(tmpDataDir, sampleDir);
    const initial = store.load();
    assert.equal(initial.isDemo, true);
    assert.ok(initial.holdings.length > 0);
    assert.equal(fs.existsSync(path.join(tmpDataDir, 'portfolio.json')), false);

    store.upsert({ symbol: 'SPY', shares: 2, avgCost: 500 });
    assert.equal(fs.existsSync(path.join(tmpDataDir, 'portfolio.json')), true);

    const afterEdit = store.load();
    assert.equal(afterEdit.isDemo, false);
    assert.ok(afterEdit.holdings.some((h) => h.symbol === 'SPY'));
  } finally {
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  }
});
