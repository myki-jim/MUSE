const API_KEY = import.meta.env.VITE_FINNHUB_API_KEY || 'd5lf6e9r01qgqufm626gd5lf6e9r01qgqufm6270';

const BASE_URL = 'https://finnhub.io/api/v1';

export interface Quote {
  c: number; // current price
  d: number; // change
  dp: number; // percent change
  h: number; // high price of the day
  l: number; // low price of the day
  o: number; // open price
  pc: number; // previous close price
}

export interface CandleResponse {
  c: number[];
  h: number[];
  l: number[];
  o: number[];
  t: number[];
  v: number[];
  s: 'ok' | string;
}

export interface NewsItem {
  category: string;
  datetime: number;
  headline: string;
  id: number;
  image: string;
  related: string;
  source: string;
  summary: string;
  url: string;
}

export interface CompanyProfile {
  marketCapitalization?: number;
  name?: string;
  ticker?: string;
  finnhubIndustry?: string;
}

export interface SymbolSearchResult {
  description: string;
  displaySymbol: string;
  symbol: string;
  type: string;
}

const cache = {
  quotes: new Map<string, {data: Quote; ts: number}>(),
  candles: new Map<string, {data: number[]; ts: number}>(),
  profile: new Map<string, {data: CompanyProfile; ts: number}>(),
};

const CACHE_MS = {
  quote: 20_000,
  candle: 10 * 60_000,
  profile: 24 * 60 * 60_000,
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const withToken = (url: string) => `${url}${url.includes('?') ? '&' : '?'}token=${API_KEY}`;

async function safeFetchJson<T>(url: string): Promise<T | null> {
  try {
    const response = await fetch(withToken(url));
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch (error) {
    console.error('finnhub request failed:', error);
    return null;
  }
}

export const fetchQuote = async (symbol: string): Promise<Quote | null> => {
  const key = symbol.toUpperCase();
  const cached = cache.quotes.get(key);
  if (cached && Date.now() - cached.ts < CACHE_MS.quote) return cached.data;

  const quote = await safeFetchJson<Quote>(`${BASE_URL}/quote?symbol=${encodeURIComponent(key)}`);
  if (!quote || typeof quote.c !== 'number') return null;

  cache.quotes.set(key, {data: quote, ts: Date.now()});
  return quote;
};

export const fetchQuotes = async (symbols: string[], delayMs = 80): Promise<Record<string, Quote>> => {
  const out: Record<string, Quote> = {};
  for (const symbol of symbols) {
    const quote = await fetchQuote(symbol);
    if (quote) out[symbol] = quote;
    if (delayMs > 0) await sleep(delayMs);
  }
  return out;
};

export const fetchDailyCloseSeries = async (symbol: string, days = 30): Promise<number[]> => {
  const key = `${symbol.toUpperCase()}_${days}`;
  const cached = cache.candles.get(key);
  if (cached && Date.now() - cached.ts < CACHE_MS.candle) return cached.data;

  const now = Math.floor(Date.now() / 1000);
  const from = now - days * 24 * 60 * 60;
  const data = await safeFetchJson<CandleResponse>(
    `${BASE_URL}/stock/candle?symbol=${encodeURIComponent(symbol)}&resolution=D&from=${from}&to=${now}`,
  );

  if (!data || data.s !== 'ok' || !Array.isArray(data.c) || data.c.length === 0) return [];

  cache.candles.set(key, {data: data.c, ts: Date.now()});
  return data.c;
};

export const fetchGeneralNews = async (limit = 20): Promise<NewsItem[]> => {
  const data = await safeFetchJson<NewsItem[]>(`${BASE_URL}/news?category=general`);
  if (!Array.isArray(data)) return [];
  return data.slice(0, limit);
};

export const fetchCompanyProfile = async (symbol: string): Promise<CompanyProfile | null> => {
  const key = symbol.toUpperCase();
  const cached = cache.profile.get(key);
  if (cached && Date.now() - cached.ts < CACHE_MS.profile) return cached.data;

  const data = await safeFetchJson<CompanyProfile>(`${BASE_URL}/stock/profile2?symbol=${encodeURIComponent(key)}`);
  if (!data) return null;
  cache.profile.set(key, {data, ts: Date.now()});
  return data;
};

export const fetchMarketStatus = async () => {
  const now = new Date();
  const day = now.getDay();
  const hour = now.getUTCHours();
  return day >= 1 && day <= 5 && hour >= 13 && hour < 20;
};

export const fetchSymbolSearch = async (query: string, limit = 12): Promise<SymbolSearchResult[]> => {
  const q = query.trim();
  if (!q) return [];
  const data = await safeFetchJson<{ count?: number; result?: SymbolSearchResult[] }>(
    `${BASE_URL}/search?q=${encodeURIComponent(q)}`,
  );
  if (!data?.result || !Array.isArray(data.result)) return [];
  return data.result
    .filter((r) => r && r.symbol)
    .slice(0, limit);
};
