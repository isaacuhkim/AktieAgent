import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryCache } from '../core/cache/memoryCache.js';

test('MemoryCache returns value before TTL and expires after TTL', () => {
  let now = 1000;
  const cache = new MemoryCache(() => now);

  cache.set('mkt:spy', { price: 500 }, 5000);
  assert.deepEqual(cache.get('mkt:spy'), { price: 500 });

  now += 4999;
  assert.deepEqual(cache.get('mkt:spy'), { price: 500 });

  now += 1;
  assert.equal(cache.get('mkt:spy'), undefined);
});

test('MemoryCache.getOrFetch deduplicates in-flight calls and supports forceRefresh', async () => {
  let now = 10_000;
  let calls = 0;
  const cache = new MemoryCache(() => now);

  const fetcher = async () => {
    calls += 1;
    return `result-${calls}`;
  };

  const [a, b] = await Promise.all([
    cache.getOrFetch('eco', 60_000, fetcher),
    cache.getOrFetch('eco', 60_000, fetcher),
  ]);
  assert.equal(a, 'result-1');
  assert.equal(b, 'result-1');
  assert.equal(calls, 1);

  const cached = await cache.getOrFetch('eco', 60_000, fetcher);
  assert.equal(cached, 'result-1');
  assert.equal(calls, 1);

  const forced = await cache.getOrFetch('eco', 60_000, fetcher, { forceRefresh: true });
  assert.equal(forced, 'result-2');
  assert.equal(calls, 2);

  now += 61_000;
  const afterTtl = await cache.getOrFetch('eco', 60_000, fetcher);
  assert.equal(afterTtl, 'result-3');
  assert.equal(calls, 3);
});

test('MemoryCache.getOrFetch falls back to stale entry on error when staleOnError is enabled', async () => {
  let now = 1000;
  const cache = new MemoryCache(() => now);
  cache.set('news', ['headline-1'], 1000);

  now += 5000;
  const result = await cache.getOrFetch(
    'news',
    1000,
    async () => {
      throw new Error('upstream timeout');
    },
    { staleOnError: true },
  );

  assert.deepEqual(result, ['headline-1']);
});
