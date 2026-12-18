import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHoldingsCsv, serializeHoldingsCsv } from '../core/portfolio/calculations.js';

test('parseHoldingsCsv parses standard headered CSV with quoted notes and currency formatting', () => {
  const csv = [
    'symbol,shares,avgCost,notes',
    'aapl,10,$180.50,"Core, long-term"',
    'MSFT,5,"400.25",Cloud',
  ].join('\n');

  const result = parseHoldingsCsv(csv);
  assert.equal(result.errors.length, 0);
  assert.equal(result.holdings.length, 2);
  assert.deepEqual(result.holdings[0], {
    symbol: 'AAPL',
    shares: 10,
    avgCost: 180.5,
    notes: 'Core, long-term',
  });
  assert.deepEqual(result.holdings[1], {
    symbol: 'MSFT',
    shares: 5,
    avgCost: 400.25,
    notes: 'Cloud',
  });
});

test('parseHoldingsCsv combines duplicate symbols using weighted average cost and collects row errors', () => {
  const csv = [
    'ticker,qty,cost',
    'NVDA,10,100',
    'NVDA,30,140',
    'BAD,-5,10',
  ].join('\n');

  const result = parseHoldingsCsv(csv);
  assert.equal(result.holdings.length, 1);
  assert.equal(result.holdings[0].symbol, 'NVDA');
  assert.equal(result.holdings[0].shares, 40);
  assert.equal(result.holdings[0].avgCost, 130);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /Row 4/);
});

test('serializeHoldingsCsv round-trips cleanly through parseHoldingsCsv', () => {
  const original = [
    { symbol: 'JPM', shares: 12.5, avgCost: 195.25, notes: 'Bank "tier 1"' },
    { symbol: 'XOM', shares: 8, avgCost: 112.0 },
  ];
  const csv = serializeHoldingsCsv(original);
  const parsed = parseHoldingsCsv(csv);
  assert.equal(parsed.errors.length, 0);
  assert.deepEqual(parsed.holdings, original);
});
