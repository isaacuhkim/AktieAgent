import Parser from 'rss-parser';
import crypto from 'node:crypto';
import type { NewsItem, NewsResponse } from '../types/index.js';
import type { NewsDataProvider } from './interfaces.js';
import { fetchTextWithRetry, ProviderRateLimiter } from '../utils/http.js';

interface FeedSource {
  name: string;
  url: string;
}

export const NEWS_FEEDS: FeedSource[] = [
  {
    name: 'Yahoo Finance',
    url: 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=%5EGSPC&region=US&lang=en-US',
  },
  {
    name: 'CNBC Markets',
    url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664',
  },
  {
    name: 'MarketWatch',
    url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories',
  },
  {
    name: 'BBC Business',
    url: 'https://feeds.bbci.co.uk/news/business/rss.xml',
  },
];

const COMPANY_ALIASES: Record<string, string[]> = {
  AAPL: ['apple', 'iphone', 'tim cook'],
  MSFT: ['microsoft', 'azure', 'satya nadella'],
  NVDA: ['nvidia', 'jensen huang'],
  AMZN: ['amazon', 'aws'],
  GOOGL: ['google', 'alphabet'],
  GOOG: ['google', 'alphabet'],
  META: ['meta platforms', 'facebook', 'instagram'],
  TSLA: ['tesla', 'elon musk'],
  JPM: ['jpmorgan', 'jp morgan', 'jamie dimon'],
  XOM: ['exxon', 'exxonmobil'],
  SPY: ['s&p 500', 'sp500'],
  QQQ: ['nasdaq', 'nasdaq 100'],
  TLT: ['treasury', 'bond yield', '20-year'],
};

export class RssNewsProvider implements NewsDataProvider {
  readonly name = 'rss-news';
  private readonly parser = new Parser();
  private readonly limiter = new ProviderRateLimiter(100);

  async getNews(trackSymbols: string[]): Promise<NewsResponse> {
    const cleanSymbols = Array.from(
      new Set(trackSymbols.map((s) => s.trim().toUpperCase()).filter(Boolean)),
    );
    const warnings: string[] = [];
    const activeSources: string[] = [];
    const rawItems: NewsItem[] = [];

    const results = await Promise.allSettled(
      NEWS_FEEDS.map(async (feed) => {
        const xml = await this.limiter.schedule(() =>
          fetchTextWithRetry(feed.url, { timeoutMs: 9000, retries: 1 }),
        );
        const parsed = await this.parser.parseString(xml);
        return { feed, items: parsed.items ?? [] };
      }),
    );

    for (let i = 0; i < results.length; i += 1) {
      const outcome = results[i];
      const feed = NEWS_FEEDS[i];
      if (outcome.status === 'rejected') {
        warnings.push(`${feed.name}: ${outcome.reason instanceof Error ? outcome.reason.message : 'unavailable'}`);
        continue;
      }

      activeSources.push(feed.name);
      for (const entry of outcome.value.items.slice(0, 25)) {
        const title = (entry.title ?? '').trim();
        const link = (entry.link ?? '').trim();
        if (!title || !link || !/^https?:\/\//i.test(link)) continue;

        const publishedDate = entry.isoDate
          ? new Date(entry.isoDate)
          : entry.pubDate
            ? new Date(entry.pubDate)
            : new Date();
        const publishedAt = Number.isNaN(publishedDate.getTime())
          ? new Date().toISOString()
          : publishedDate.toISOString();

        const summary = (entry.contentSnippet ?? entry.content ?? '')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 240);

        const matchedSymbols = matchSymbols(`${title} ${summary}`, cleanSymbols);
        rawItems.push({
          id: hashId(`${feed.name}:${link}:${title}`),
          title,
          link,
          source: feed.name,
          publishedAt,
          summary: summary || undefined,
          matchedSymbols,
        });
      }
    }

    const deduped = deduplicateNews(rawItems);
    deduped.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));

    return {
      items: deduped.slice(0, 80),
      sources: activeSources,
      availableSymbols: cleanSymbols,
      updatedAt: new Date().toISOString(),
      warnings,
    };
  }
}

function matchSymbols(text: string, symbols: string[]): string[] {
  const lower = text.toLowerCase();
  const matched: string[] = [];

  for (const sym of symbols) {
    if (sym.startsWith('^') || sym.includes('=')) continue;
    const escaped = sym.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const tickerRegex = new RegExp(`(?:\\$|\\b)${escaped}\\b`, 'i');
    const aliases = COMPANY_ALIASES[sym] ?? [];
    const aliasHit = aliases.some((alias) => lower.includes(alias));
    // Require uppercase ticker match in original text for short <=3 char symbols to avoid false positives
    const tickerHit =
      sym.length <= 3
        ? new RegExp(`(?:\\$|\\b)${escaped}\\b`).test(text)
        : tickerRegex.test(text);

    if (tickerHit || aliasHit) {
      matched.push(sym);
    }
  }

  return matched;
}

function deduplicateNews(items: NewsItem[]): NewsItem[] {
  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();
  const out: NewsItem[] = [];

  for (const item of items) {
    const normUrl = item.link.split('?')[0].toLowerCase();
    const normTitle = item.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

    if (seenUrls.has(normUrl) || seenTitles.has(normTitle)) {
      continue;
    }
    seenUrls.add(normUrl);
    seenTitles.add(normTitle);
    out.push(item);
  }

  return out;
}

function hashId(value: string): string {
  return crypto.createHash('sha1').update(value).digest('hex').slice(0, 12);
}
