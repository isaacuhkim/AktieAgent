export interface RetryOptions {
  retries?: number;
  baseDelayMs?: number;
  timeoutMs?: number;
  headers?: Record<string, string>;
}

export class ProviderRateLimiter {
  private lastCallAt = 0;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly minIntervalMs: number) {}

  schedule<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      const elapsed = Date.now() - this.lastCallAt;
      if (elapsed < this.minIntervalMs) {
        await delay(this.minIntervalMs - elapsed);
      }
      this.lastCallAt = Date.now();
      return fn();
    });
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withRetry<T>(
  operation: () => Promise<T>,
  retries = 2,
  baseDelayMs = 400,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        const backoff = baseDelayMs * Math.pow(2, attempt);
        await delay(backoff);
      }
    }
  }
  throw lastError;
}

export async function fetchTextWithRetry(
  url: string,
  options: RetryOptions = {},
): Promise<string> {
  const { retries = 2, baseDelayMs = 450, timeoutMs = 10000, headers } = options;
  return withRetry(async () => {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'StockTerminal/0.1 (+https://localhost)',
        Accept: 'application/json, text/csv, application/xml, text/xml, */*',
        ...headers,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
    }
    return res.text();
  }, retries, baseDelayMs);
}
