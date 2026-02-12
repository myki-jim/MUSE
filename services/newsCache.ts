import { fetchGeneralNews, NewsItem } from './finnhub';
import { storage, STORAGE_KEYS } from './storage';

export interface CachedNewsItem {
  id: number;
  url: string;
  headline: string;
  summary: string;
  source: string;
  datetime: number;
  firstSeenAt: number;
  lastSeenAt: number;
  content?: string;
  contentFetchedAt?: number;
}

const ONE_MONTH_MS = 30 * 24 * 60 * 60 * 1000;

const keyOf = (n: { id: number; url: string }) => `${n.id}|${n.url}`;

const fetchArticleContent = async (url: string): Promise<string | null> => {
  // Best effort: many sites block direct CORS, so we use jina AI reader proxy.
  try {
    const proxy = `https://r.jina.ai/http://${url.replace(/^https?:\/\//, '')}`;
    const response = await fetch(proxy);
    if (!response.ok) return null;
    const text = await response.text();
    const cleaned = text.replace(/\s+/g, ' ').trim();
    if (!cleaned) return null;
    return cleaned.slice(0, 4000);
  } catch {
    return null;
  }
};

export const getCachedNews = (): CachedNewsItem[] => {
  const now = Date.now();
  const all = storage.get<CachedNewsItem[]>(STORAGE_KEYS.newsCache, []);
  return all.filter((n) => now - n.datetime * 1000 <= ONE_MONTH_MS);
};

export const getRelevantCachedNews = (symbols: string[], limit = 8): CachedNewsItem[] => {
  const upperSymbols = symbols.map((s) => s.toUpperCase());
  return getCachedNews()
    .filter((n) => {
      const text = `${n.headline} ${n.summary}`.toUpperCase();
      return upperSymbols.some((s) => text.includes(s));
    })
    .sort((a, b) => b.datetime - a.datetime)
    .slice(0, limit);
};

export const syncNewsCache = async (options?: { maxContentFetch?: number }) => {
  const maxContentFetch = options?.maxContentFetch ?? 3;
  const now = Date.now();

  const incoming = await fetchGeneralNews(100);
  const existing = getCachedNews();

  const map = new Map<string, CachedNewsItem>();
  for (const item of existing) {
    map.set(keyOf(item), item);
  }

  for (const n of incoming) {
    const key = keyOf(n);
    const prev = map.get(key);
    if (prev) {
      map.set(key, {
        ...prev,
        headline: n.headline || prev.headline,
        summary: n.summary || prev.summary,
        source: n.source || prev.source,
        datetime: n.datetime || prev.datetime,
        lastSeenAt: now,
      });
    } else {
      map.set(key, {
        id: n.id,
        url: n.url,
        headline: n.headline,
        summary: n.summary,
        source: n.source,
        datetime: n.datetime,
        firstSeenAt: now,
        lastSeenAt: now,
      });
    }
  }

  let merged = Array.from(map.values())
    .filter((n) => now - n.datetime * 1000 <= ONE_MONTH_MS)
    .sort((a, b) => b.datetime - a.datetime);

  const needContent = merged.filter((n) => !n.content && n.url).slice(0, maxContentFetch);
  for (const target of needContent) {
    const content = await fetchArticleContent(target.url);
    if (!content) continue;
    merged = merged.map((n) =>
      n.id === target.id && n.url === target.url
        ? { ...n, content, contentFetchedAt: Date.now() }
        : n,
    );
  }

  storage.set(STORAGE_KEYS.newsCache, merged);
  storage.set(STORAGE_KEYS.newsCacheMeta, {
    updatedAt: now,
    total: merged.length,
    lastTopHeadline: merged[0]?.headline || '',
  });

  return merged;
};
