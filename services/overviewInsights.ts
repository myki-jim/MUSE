import { chatWithSiliconFlow, isAiConfigured } from './ai';
import { fetchQuotes } from './finnhub';
import { getRelevantCachedNews } from './newsCache';
import { storage, STORAGE_KEYS } from './storage';

interface HoldingConfig {
  symbol: string;
  name: string;
  shares: number;
  avgCost: number;
}

interface OverviewRec {
  title: string;
  detail: string;
  type: 'high' | 'growth';
  symbol: string;
}

const defaultHoldings: HoldingConfig[] = [
  { symbol: 'NVDA', name: 'NVIDIA Corp.', shares: 150, avgCost: 420.5 },
  { symbol: 'MSFT', name: 'Microsoft Corp.', shares: 200, avgCost: 310.2 },
  { symbol: 'AAPL', name: 'Apple Inc.', shares: 350, avgCost: 165.0 },
  { symbol: 'TSM', name: 'Taiwan Semiconductor', shares: 500, avgCost: 110.0 },
  { symbol: 'AMD', name: 'Advanced Micro Devices', shares: 400, avgCost: 95.5 },
  { symbol: 'INTC', name: 'Intel Corp.', shares: 1000, avgCost: 45.2 },
];

const OVERVIEW_PROMPT = `你是投研助手。输出必须是 JSON：
{
  "recommendations": [
    {"title": "string", "detail": "string", "type": "high|growth", "symbol": "string"}
  ]
}
要求：
1) recommendations 固定输出2条；
2) 第一条 type=high，强调风险；第二条 type=growth，强调机会；
3) 必须引用输入中的实时行情数值；
4) 如果有新闻，detail 里需提到来源名；
5) 中文简洁，不要输出多余内容。`;

const extractJson = (text: string) => {
  const direct = text.trim();
  try {
    return JSON.parse(direct);
  } catch {
    const fenced = text.match(/```json\s*([\s\S]*?)\s*```/i)?.[1];
    if (fenced) {
      try {
        return JSON.parse(fenced);
      } catch {
        return null;
      }
    }
    const s = text.indexOf('{');
    const e = text.lastIndexOf('}');
    if (s !== -1 && e > s) {
      try {
        return JSON.parse(text.slice(s, e + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
};

const fallbackRecommendations = (rows: { symbol: string; dp: number }[]): OverviewRec[] => {
  const sorted = [...rows].sort((a, b) => a.dp - b.dp);
  const worst = sorted[0];
  const best = sorted[sorted.length - 1];
  return [
    {
      type: 'high',
      symbol: worst?.symbol || 'N/A',
      title: `关注 ${worst?.symbol || '标的'}`,
      detail: `当前日内波动 ${(worst?.dp ?? 0).toFixed(2)}%，建议检查风险敞口。`,
    },
    {
      type: 'growth',
      symbol: best?.symbol || 'N/A',
      title: `跟踪 ${best?.symbol || '标的'}`,
      detail: `当前日内表现 ${(best?.dp ?? 0).toFixed(2)}%，可结合趋势继续观察。`,
    },
  ];
};

export const runOverviewInsightJob = async () => {
  const holdings = storage.get<HoldingConfig[]>(STORAGE_KEYS.holdings, defaultHoldings);
  const quotes = await fetchQuotes([...new Set([...holdings.map((h) => h.symbol), 'SPY'])], 60);

  const rows = holdings.map((h) => ({
    symbol: h.symbol,
    value: (quotes[h.symbol]?.c ?? h.avgCost) * h.shares,
    dp: quotes[h.symbol]?.dp ?? 0,
  }));

  const total = rows.reduce((s, r) => s + r.value, 0);
  const news = getRelevantCachedNews(holdings.map((h) => h.symbol), 6).map((n) => ({
    source: n.source,
    headline: n.headline,
    quote: (n.content || n.summary || '').slice(0, 180),
  }));

  let recommendations: OverviewRec[] = fallbackRecommendations(rows);

  if (isAiConfigured()) {
    const context = {
      totalValue: total,
      spyDp: quotes.SPY?.dp ?? 0,
      holdings: rows,
      news,
    };

    try {
      const response = await chatWithSiliconFlow([
        { role: 'system', content: OVERVIEW_PROMPT },
        { role: 'user', content: `请基于以下上下文生成建议：${JSON.stringify(context)}` },
      ]);
      const parsed = extractJson(response.content || '');
      const aiRecs = parsed?.recommendations;
      if (Array.isArray(aiRecs) && aiRecs.length >= 2) {
        recommendations = aiRecs.slice(0, 2).map((r: any, idx: number) => ({
          title: String(r.title || (idx === 0 ? '风险提示' : '机会提示')),
          detail: String(r.detail || ''),
          symbol: String(r.symbol || 'N/A'),
          type: idx === 0 ? 'high' : 'growth',
        }));
      }
    } catch {
      // Keep fallback recommendations.
    }
  }

  const payload = {
    updatedAt: Date.now(),
    recommendations,
  };

  storage.set(STORAGE_KEYS.overviewInsights, payload);
  window.dispatchEvent(new Event('muse:overview-insights-updated'));
  return payload;
};
