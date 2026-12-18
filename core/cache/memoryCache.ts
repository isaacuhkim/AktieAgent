interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  storedAt: number;
}

export interface CacheStats {
  size: number;
  hits: number;
  misses: number;
}

export class MemoryCache {
  private readonly store = new Map<string, CacheEntry<unknown>>();
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly now: () => number;
  private hits = 0;
  private misses = 0;

  constructor(nowFn: () => number = () => Date.now()) {
    this.now = nowFn;
  }

  get<T>(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses += 1;
      return undefined;
    }
    if (this.now() >= entry.expiresAt) {
      this.store.delete(key);
      this.misses += 1;
      return undefined;
    }
    this.hits += 1;
    return entry.value as T;
  }

  getStale<T>(key: string): T | undefined {
    const entry = this.store.get(key);
    return entry ? (entry.value as T) : undefined;
  }

  set<T>(key: string, value: T, ttlMs: number): void {
    const current = this.now();
    this.store.set(key, {
      value,
      storedAt: current,
      expiresAt: current + Math.max(0, ttlMs),
    });
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  deleteByPrefix(prefix: string): void {
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
      }
    }
  }

  clear(): void {
    this.store.clear();
  }

  stats(): CacheStats {
    return {
      size: this.store.size,
      hits: this.hits,
      misses: this.misses,
    };
  }

  async getOrFetch<T>(
    key: string,
    ttlMs: number,
    fetcher: () => Promise<T>,
    options?: { forceRefresh?: boolean; staleOnError?: boolean },
  ): Promise<T> {
    const staleSnapshot = options?.staleOnError ? this.getStale<T>(key) : undefined;

    if (!options?.forceRefresh) {
      const cached = this.get<T>(key);
      if (cached !== undefined) {
        return cached;
      }
    }

    const existing = this.inFlight.get(key);
    if (existing) {
      return existing as Promise<T>;
    }

    const task = (async () => {
      try {
        const result = await fetcher();
        this.set(key, result, ttlMs);
        return result;
      } catch (err) {
        if (options?.staleOnError && staleSnapshot !== undefined) {
          return staleSnapshot;
        }
        throw err;
      } finally {
        this.inFlight.delete(key);
      }
    })();

    this.inFlight.set(key, task);
    return task;
  }
}
