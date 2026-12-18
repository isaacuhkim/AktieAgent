import Parser from 'rss-parser';
import crypto from 'node:crypto';
import type { GeoItem, GeoRegion, GeoResponse, GeoTopic } from '../types/index.js';
import type { GeopoliticsDataProvider } from './interfaces.js';
import { fetchTextWithRetry, ProviderRateLimiter } from '../utils/http.js';

const GDELT_ENDPOINT = 'https://api.gdeltproject.org/api/v2/doc/doc';
const GEO_FALLBACK_FEEDS = [
  { name: 'BBC World', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
  {
    name: 'CNBC World',
    url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100727362',
  },
];

const TOPIC_RULES: Array<{ topic: GeoTopic; keywords: string[] }> = [
  {
    topic: 'sanctions',
    keywords: ['sanction', 'embargo', 'export control', 'asset freeze', 'blacklist', 'ofac'],
  },
  {
    topic: 'conflicts',
    keywords: [
      'war',
      'conflict',
      'strike',
      'missile',
      'military',
      'ceasefire',
      'troops',
      'nato',
      'invasion',
      'drone',
      'navy',
      'defense',
      'border clash',
    ],
  },
  {
    topic: 'trade',
    keywords: [
      'tariff',
      'trade war',
      'customs',
      'import duty',
      'wto',
      'supply chain',
      'semiconductor ban',
      'trade deal',
      'export ban',
    ],
  },
  {
    topic: 'central-banks',
    keywords: [
      'central bank',
      'federal reserve',
      'ecb',
      'bank of japan',
      'boj',
      'pboc',
      'bank of england',
      'interest rate',
      'monetary policy',
      'imf',
    ],
  },
  {
    topic: 'energy',
    keywords: [
      'opec',
      'crude oil',
      'oil price',
      'natural gas',
      'lng',
      'pipeline',
      'energy crisis',
      'strait of hormuz',
      'red sea',
      'shipping lane',
    ],
  },
];

const REGION_RULES: Array<{ region: GeoRegion; keywords: string[] }> = [
  {
    region: 'North America',
    keywords: ['united states', 'u.s.', 'washington', 'white house', 'canada', 'mexico', 'pentagon', 'federal reserve'],
  },
  {
    region: 'Europe',
    keywords: [
      'europe',
      'eu ',
      'european union',
      'ukraine',
      'russia',
      'moscow',
      'kyiv',
      'nato',
      'germany',
      'france',
      'britain',
      'uk ',
      'london',
      'brussels',
      'ecb',
    ],
  },
  {
    region: 'Asia-Pacific',
    keywords: [
      'china',
      'beijing',
      'taiwan',
      'japan',
      'tokyo',
      'korea',
      'seoul',
      'pyongyang',
      'india',
      'australia',
      'south china sea',
      'asean',
      'pboc',
      'boj',
    ],
  },
  {
    region: 'Middle East',
    keywords: [
      'iran',
      'israel',
      'gaza',
      'saudi',
      'syria',
      'yemen',
      'houthi',
      'red sea',
      'hormuz',
      'lebanon',
      'iraq',
      'middle east',
      'qatar',
      'uae',
      'opec',
    ],
  },
  {
    region: 'Latin America',
    keywords: ['brazil', 'argentina', 'venezuela', 'chile', 'colombia', 'peru', 'latin america', 'panama canal'],
  },
  {
    region: 'Africa',
    keywords: ['africa', 'egypt', 'suez', 'south africa', 'nigeria', 'sudan', 'ethiopia', 'sahel', 'kenya'],
  },
];

export const ALL_REGIONS: GeoRegion[] = [
  'North America',
  'Europe',
  'Asia-Pacific',
  'Middle East',
  'Latin America',
  'Africa',
  'Global',
];

interface GdeltArticle {
  url?: string;
  title?: string;
  seendate?: string;
  domain?: string;
  sourcecountry?: string;
}

interface GdeltResponse {
  articles?: GdeltArticle[];
}

export class GdeltGeoProvider implements GeopoliticsDataProvider {
  readonly name = 'GDELT + World RSS';
  private readonly parser = new Parser();
  private readonly limiter = new ProviderRateLimiter(300);

  async getGeopolitics(): Promise<GeoResponse> {
    const warnings: string[] = [];
    let items: GeoItem[] = [];
    let providerLabel = 'GDELT DOC 2.0';

    try {
      const gdeltItems = await this.fetchGdelt();
      items.push(...gdeltItems);
    } catch (err) {
      warnings.push(
        `GDELT DOC 2.0 unavailable (${err instanceof Error ? err.message : 'failed'}), using World RSS fallback`,
      );
    }

    // Supplement or fall back to world-news RSS filtered for geopolitical/macro topics
    if (items.length < 15) {
      try {
        const rssItems = await this.fetchFallbackRss(warnings);
        if (items.length === 0) {
          providerLabel = 'World News RSS (GDELT fallback)';
        } else {
          providerLabel = 'GDELT DOC 2.0 + World RSS';
        }
        items.push(...rssItems);
      } catch (err) {
        warnings.push(`World RSS fallback failed: ${err instanceof Error ? err.message : 'error'}`);
      }
    }

    items = deduplicateGeo(items);
    items.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
    items = items.slice(0, 60);

    const byRegion = emptyRegionMap();
    for (const item of items) {
      byRegion[item.region].push(item);
    }

    return {
      items,
      byRegion,
      provider: providerLabel,
      updatedAt: new Date().toISOString(),
      warnings,
    };
  }

  private async fetchGdelt(): Promise<GeoItem[]> {
    const url = new URL(GDELT_ENDPOINT);
    url.searchParams.set(
      'query',
      '(sanctions OR tariffs OR "central bank" OR OPEC OR NATO OR "trade war" OR ceasefire OR "oil supply") sourcelang:english',
    );
    url.searchParams.set('mode', 'ArtList');
    url.searchParams.set('format', 'json');
    url.searchParams.set('maxrecords', '60');
    url.searchParams.set('timespan', '3d');
    url.searchParams.set('sort', 'DateDesc');

    const text = await this.limiter.schedule(() =>
      fetchTextWithRetry(url.toString(), { timeoutMs: 10000, retries: 1 }),
    );
    const data = JSON.parse(text) as GdeltResponse;
    const out: GeoItem[] = [];

    for (const art of data.articles ?? []) {
      const title = (art.title ?? '').trim();
      const link = (art.url ?? '').trim();
      if (!title || !link || !/^https?:\/\//i.test(link)) continue;

      const topics = classifyTopics(title);
      const region = classifyRegion(`${title} ${art.sourcecountry ?? ''}`);
      out.push({
        id: hashId(`gdelt:${link}:${title}`),
        title,
        link,
        source: art.domain || 'GDELT',
        publishedAt: parseGdeltDate(art.seendate),
        region,
        topics: topics.length > 0 ? topics : ['macro'],
        country: art.sourcecountry || undefined,
      });
    }

    return out;
  }

  private async fetchFallbackRss(warnings: string[]): Promise<GeoItem[]> {
    const out: GeoItem[] = [];
    const results = await Promise.allSettled(
      GEO_FALLBACK_FEEDS.map(async (feed) => {
        const xml = await this.limiter.schedule(() =>
          fetchTextWithRetry(feed.url, { timeoutMs: 9000, retries: 1 }),
        );
        const parsed = await this.parser.parseString(xml);
        return { feed, items: parsed.items ?? [] };
      }),
    );

    for (let i = 0; i < results.length; i += 1) {
      const outcome = results[i];
      const feed = GEO_FALLBACK_FEEDS[i];
      if (outcome.status === 'rejected') {
        warnings.push(`${feed.name}: ${outcome.reason instanceof Error ? outcome.reason.message : 'unavailable'}`);
        continue;
      }

      for (const entry of outcome.value.items) {
        const title = (entry.title ?? '').trim();
        const link = (entry.link ?? '').trim();
        const snippet = (entry.contentSnippet ?? '').trim();
        if (!title || !link || !/^https?:\/\//i.test(link)) continue;

        const combined = `${title} ${snippet}`;
        const topics = classifyTopics(combined);
        if (topics.length === 0) continue;

        const d = entry.isoDate
          ? new Date(entry.isoDate)
          : entry.pubDate
            ? new Date(entry.pubDate)
            : new Date();
        out.push({
          id: hashId(`rssgeo:${link}:${title}`),
          title,
          link,
          source: feed.name,
          publishedAt: Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString(),
          region: classifyRegion(combined),
          topics,
        });
      }
    }

    return out;
  }
}

export function classifyTopics(text: string): GeoTopic[] {
  const lower = text.toLowerCase();
  const matched: GeoTopic[] = [];
  for (const rule of TOPIC_RULES) {
    if (rule.keywords.some((kw) => lower.includes(kw))) {
      matched.push(rule.topic);
    }
  }
  return matched;
}

export function classifyRegion(text: string): GeoRegion {
  const lower = ` ${text.toLowerCase()} `;
  for (const rule of REGION_RULES) {
    if (rule.keywords.some((kw) => lower.includes(kw))) {
      return rule.region;
    }
  }
  return 'Global';
}

function parseGdeltDate(raw?: string): string {
  if (!raw) return new Date().toISOString();
  // Format: YYYYMMDDTHHMMSSZ
  const m = raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
  if (!m) return new Date().toISOString();
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.000Z`;
}

function emptyRegionMap(): Record<GeoRegion, GeoItem[]> {
  return {
    'North America': [],
    Europe: [],
    'Asia-Pacific': [],
    'Middle East': [],
    'Latin America': [],
    Africa: [],
    Global: [],
  };
}

function deduplicateGeo(items: GeoItem[]): GeoItem[] {
  const seenTitles = new Set<string>();
  const out: GeoItem[] = [];
  for (const item of items) {
    const key = item.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    if (seenTitles.has(key)) continue;
    seenTitles.add(key);
    out.push(item);
  }
  return out;
}

function hashId(value: string): string {
  return crypto.createHash('sha1').update(value).digest('hex').slice(0, 12);
}
