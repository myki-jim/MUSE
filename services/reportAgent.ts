import { chatWithSiliconFlow, isAiConfigured, streamChatWithSiliconFlow } from './ai';
import { fetchDailyCloseSeries, fetchQuotes } from './finnhub';
import { getCachedNews, getRelevantCachedNews, syncNewsCache } from './newsCache';
import { storage, STORAGE_KEYS } from './storage';

interface HoldingConfig {
  symbol: string;
  name: string;
  shares: number;
  avgCost: number;
}

const defaultHoldings: HoldingConfig[] = [
  { symbol: 'NVDA', name: 'NVIDIA Corp.', shares: 150, avgCost: 420.5 },
  { symbol: 'MSFT', name: 'Microsoft Corp.', shares: 200, avgCost: 310.2 },
  { symbol: 'AAPL', name: 'Apple Inc.', shares: 350, avgCost: 165.0 },
  { symbol: 'TSM', name: 'Taiwan Semiconductor', shares: 500, avgCost: 110.0 },
  { symbol: 'AMD', name: 'Advanced Micro Devices', shares: 400, avgCost: 95.5 },
  { symbol: 'INTC', name: 'Intel Corp.', shares: 1000, avgCost: 45.2 },
];

export interface DeepResearchReport {
  title: string;
  reportMarkdown: string;
  generatedAt: string;
}

interface ParsedReportJson {
  title?: string;
  report_markdown?: string;
}

const REPORT_SYSTEM_PROMPT = `你是机构投研总监。你将基于实时组合数据、新闻和政治/地缘线索生成“深度投研报告”。
你必须只输出 JSON（不要 markdown 代码块，不要额外解释）：
{
  "title": "string",
  "report_markdown": "string"
}

强制要求：
1) 全中文，深度风格；
2) 只使用输入数据，不编造价格、涨跌、仓位、新闻原文；
3) report_markdown 必须包含并按顺序出现：
   - # 执行摘要
   - ## 组合全景与仓位合理性评估
   - ## 持仓逐项诊断（现价、日涨跌、仓位、近30日表现）
   - ## 宏观与政治/地缘风险映射
   - ## 新闻驱动因子与原文引用
   - ## 再平衡与风控执行清单
   - ## 未来一周观察清单
4) 在“新闻驱动因子与原文引用”中，至少引用 3 条输入中的原文片段，格式：
   > 「原文片段」
   来源：[媒体名](url)
5) 在“再平衡与风控执行清单”中给出至少 5 条可执行动作，且每条带有明确触发条件；
6) 报告必须明确评价当前仓位分布是否合理，并给出定量依据（例如集中度、单票权重、行业敞口）。`;

const extractJson = (text: string): ParsedReportJson | null => {
  const tryParse = (candidate: string) => {
    try {
      return JSON.parse(candidate) as ParsedReportJson;
    } catch {
      return null;
    }
  };

  const direct = tryParse(text.trim());
  if (direct) return direct;

  const fenced = text.match(/```json\s*([\s\S]*?)\s*```/i)?.[1];
  if (fenced) {
    const parsed = tryParse(fenced.trim());
    if (parsed) return parsed;
  }

  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start !== -1 && end > start) {
    return tryParse(text.slice(start, end + 1));
  }

  return null;
};

const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const inlineMd = (line: string) => {
  let out = esc(line);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  return out;
};

const markdownToHtml = (markdown: string) => {
  const lines = markdown.split('\n');
  const html: string[] = [];
  let inUl = false;
  let inOl = false;
  let inQuote = false;
  let inCode = false;
  let inTable = false;
  let codeLang = '';

  const closeUl = () => {
    if (inUl) {
      html.push('</ul>');
      inUl = false;
    }
  };
  const closeOl = () => {
    if (inOl) {
      html.push('</ol>');
      inOl = false;
    }
  };
  const closeQuote = () => {
    if (inQuote) {
      html.push('</blockquote>');
      inQuote = false;
    }
  };
  const closeTable = () => {
    if (inTable) {
      html.push('</tbody></table>');
      inTable = false;
    }
  };

  const closeBlocks = () => {
    closeUl();
    closeOl();
    closeQuote();
    closeTable();
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    const trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      if (!inCode) {
        closeBlocks();
        inCode = true;
        codeLang = trimmed.slice(3).trim();
        html.push(`<pre><code${codeLang ? ` class="language-${esc(codeLang)}"` : ''}>`);
      } else {
        html.push('</code></pre>');
        inCode = false;
        codeLang = '';
      }
      continue;
    }

    if (inCode) {
      html.push(`${esc(line)}\n`);
      continue;
    }

    if (!line.trim()) {
      closeBlocks();
      continue;
    }

    if (/^\|.*\|$/.test(trimmed)) {
      const parts = trimmed
        .split('|')
        .slice(1, -1)
        .map((c) => c.trim());
      const isSep = parts.every((c) => /^:?-{3,}:?$/.test(c));
      if (isSep) continue;
      if (!inTable) {
        closeBlocks();
        inTable = true;
        html.push('<table><tbody>');
      }
      const tag = html[html.length - 1] === '<table><tbody>' ? 'th' : 'td';
      html.push(`<tr>${parts.map((p) => `<${tag}>${inlineMd(p)}</${tag}>`).join('')}</tr>`);
      continue;
    }
    closeTable();

    if (trimmed.startsWith('# ')) {
      closeBlocks();
      html.push(`<h1>${inlineMd(trimmed.slice(2))}</h1>`);
      continue;
    }
    if (trimmed.startsWith('## ')) {
      closeBlocks();
      html.push(`<h2>${inlineMd(trimmed.slice(3))}</h2>`);
      continue;
    }
    if (trimmed.startsWith('### ')) {
      closeBlocks();
      html.push(`<h3>${inlineMd(trimmed.slice(4))}</h3>`);
      continue;
    }
    if (/^[-*]\s+/.test(trimmed)) {
      closeOl();
      closeQuote();
      if (!inUl) {
        html.push('<ul>');
        inUl = true;
      }
      html.push(`<li>${inlineMd(trimmed.replace(/^[-*]\s+/, ''))}</li>`);
      continue;
    }
    if (/^\d+\.\s+/.test(trimmed)) {
      closeUl();
      closeQuote();
      if (!inOl) {
        html.push('<ol>');
        inOl = true;
      }
      html.push(`<li>${inlineMd(trimmed.replace(/^\d+\.\s+/, ''))}</li>`);
      continue;
    }
    if (trimmed.startsWith('>')) {
      closeUl();
      closeOl();
      if (!inQuote) {
        html.push('<blockquote>');
        inQuote = true;
      }
      html.push(`<p>${inlineMd(trimmed.slice(1).trim())}</p>`);
      continue;
    }
    closeUl();
    closeOl();
    closeQuote();
    html.push(`<p>${inlineMd(trimmed)}</p>`);
  }

  if (inCode) html.push('</code></pre>');
  closeBlocks();
  return html.join('\n');
};

export const buildReportEmailHtml = (title: string, reportMarkdown: string, generatedAt: string) => {
  const body = markdownToHtml(reportMarkdown);
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(title)}</title>
  <style>
    body{margin:0;padding:0;background:#0d1117;color:#c9d1d9;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
    .wrap{max-width:920px;margin:0 auto;padding:24px}
    .card{background:#0d1117;border:1px solid #30363d;border-radius:12px;padding:24px}
    .meta{font-size:12px;color:#8b949e;margin-bottom:14px}
    .md{max-width:78ch;margin:0 auto;color:#c9d1d9;line-height:1.65;font-size:14px}
    .md h1,.md h2,.md h3{color:#f0f6fc;line-height:1.25;font-weight:600}
    .md h1{font-size:2em;padding-bottom:.3em;border-bottom:1px solid #30363d;margin:1.25em 0 .5em}
    .md h2{font-size:1.5em;padding-bottom:.3em;border-bottom:1px solid #30363d;margin:1.25em 0 .5em}
    .md h3{font-size:1.25em;margin:1.1em 0 .45em}
    .md p{margin:.65em 0}
    .md a{color:#58a6ff;text-decoration:none}
    .md a:hover{text-decoration:underline}
    .md ul,.md ol{padding-left:2em;margin:.6em 0}
    .md li{margin:.25em 0}
    .md blockquote{margin:.8em 0;padding:0 1em;color:#8b949e;border-left:.25em solid #30363d}
    .md table{width:100%;border-collapse:collapse;margin:.8em 0;display:block;overflow:auto}
    .md th,.md td{border:1px solid #30363d;padding:6px 12px}
    .md th{background:#161b22;font-weight:600}
    .md tr:nth-child(2n){background:#0d1117}
    .md pre{background:#161b22;border:1px solid #30363d;border-radius:6px;padding:12px;overflow:auto;margin:.8em 0}
    .md code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:85%}
    .md :not(pre)>code{background:rgba(110,118,129,.4);border-radius:6px;padding:.18em .35em}
    .footer{margin-top:18px;font-size:11px;color:#8b949e}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="meta">MUSE 深度投研报告 · 生成时间 ${esc(new Date(generatedAt).toLocaleString())}</div>
      <article class="md">${body}</article>
      <div class="footer">此邮件由 MUSE 系统自动发送。仅用于内部投研研判，不构成投资建议。</div>
    </div>
  </div>
</body>
</html>`;
};

interface GenerateReportOptions {
  onProgress?: (text: string) => void;
  onReasoningChunk?: (text: string) => void;
  onContentChunk?: (text: string) => void;
}

export const generateDeepResearchReport = async (options?: GenerateReportOptions): Promise<DeepResearchReport> => {
  if (!isAiConfigured()) {
    throw new Error('未配置 AI，无法生成深度报告');
  }

  options?.onProgress?.('正在同步最近30天新闻与正文缓存...');
  await syncNewsCache({ maxContentFetch: 12 });

  const holdings = storage.get<HoldingConfig[]>(STORAGE_KEYS.holdings, defaultHoldings);
  const symbols = holdings.map((h) => h.symbol);
  options?.onProgress?.('正在拉取实时持仓行情与基准指数...');
  const quotes = await fetchQuotes([...new Set([...symbols, 'SPY', 'QQQ'])], 70);

  const rows: Array<{
    symbol: string;
    name: string;
    shares: number;
    avgCost: number;
    price: number;
    dayChangePercent: number;
    value: number;
    weight: number;
    return30d: number;
    range30d: { high: number; low: number };
  }> = [];

  let totalValue = 0;
  options?.onProgress?.('正在计算各持仓权重、涨跌与30日区间...');
  for (const h of holdings) {
    const price = quotes[h.symbol]?.c ?? h.avgCost;
    const dp = quotes[h.symbol]?.dp ?? 0;
    const closes = await fetchDailyCloseSeries(h.symbol, 30);
    const first = closes[0] ?? price;
    const last = closes[closes.length - 1] ?? price;
    const high = closes.length ? Math.max(...closes) : price;
    const low = closes.length ? Math.min(...closes) : price;
    const value = price * h.shares;
    totalValue += value;

    rows.push({
      symbol: h.symbol,
      name: h.name,
      shares: h.shares,
      avgCost: h.avgCost,
      price,
      dayChangePercent: dp,
      value,
      weight: 0,
      return30d: first > 0 ? ((last - first) / first) * 100 : 0,
      range30d: { high, low },
    });
  }

  const weighted = rows.map((r) => ({ ...r, weight: totalValue > 0 ? (r.value / totalValue) * 100 : 0 }));
  const hhi = weighted.reduce((sum, r) => sum + (r.weight / 100) * (r.weight / 100), 0);
  const topHolding = [...weighted].sort((a, b) => b.weight - a.weight)[0];

  const relevantNews = getRelevantCachedNews(symbols, 12);
  const allNews = getCachedNews().slice(0, 40);
  const policyKeywords = ['tariff', 'election', 'sanction', 'geopolitic', 'fed', 'rate', 'policy', 'government', '监管', '制裁', '关税', '政策', '地缘', '央行', '利率'];
  const policyNews = allNews
    .filter((n) => {
      const text = `${n.headline} ${n.summary} ${n.content || ''}`.toLowerCase();
      return policyKeywords.some((k) => text.includes(k));
    })
    .slice(0, 10);

  const newsForPrompt = (relevantNews.length ? relevantNews : allNews.slice(0, 12)).map((n) => ({
    source: n.source,
    url: n.url,
    headline: n.headline,
    quote_text: (n.content || n.summary || n.headline || '').slice(0, 280),
    datetime: n.datetime,
  }));

  const promptContext = {
    generated_at: new Date().toISOString(),
    benchmark: {
      SPY_day_change_percent: quotes.SPY?.dp ?? null,
      QQQ_day_change_percent: quotes.QQQ?.dp ?? null,
    },
    portfolio: {
      total_value: Number(totalValue.toFixed(2)),
      holdings_count: weighted.length,
      concentration_hhi: Number(hhi.toFixed(4)),
      top_holding: topHolding
        ? {
            symbol: topHolding.symbol,
            weight: Number(topHolding.weight.toFixed(1)),
            day_change_percent: Number(topHolding.dayChangePercent.toFixed(2)),
          }
        : null,
      holdings: weighted.map((r) => ({
        symbol: r.symbol,
        name: r.name,
        shares: r.shares,
        avg_cost: Number(r.avgCost.toFixed(2)),
        price: Number(r.price.toFixed(2)),
        day_change_percent: Number(r.dayChangePercent.toFixed(2)),
        value: Number(r.value.toFixed(2)),
        weight: Number(r.weight.toFixed(1)),
        return_30d_percent: Number(r.return30d.toFixed(2)),
        range_30d: {
          high: Number(r.range30d.high.toFixed(2)),
          low: Number(r.range30d.low.toFixed(2)),
        },
      })),
    },
    policy_news: policyNews.map((n) => ({
      source: n.source,
      url: n.url,
      headline: n.headline,
      quote_text: (n.content || n.summary || n.headline || '').slice(0, 280),
      datetime: n.datetime,
    })),
    news_snippets: newsForPrompt,
  };

  options?.onProgress?.('正在调用 AI 生成深度投研报告...');
  let aiContent = '';
  try {
    const streamed = await streamChatWithSiliconFlow(
      [
        { role: 'system', content: REPORT_SYSTEM_PROMPT },
        { role: 'user', content: `请生成深度投研报告：\n${JSON.stringify(promptContext)}` },
      ],
      {
        onReasoningChunk: (chunk) => options?.onReasoningChunk?.(chunk),
        onContentChunk: (chunk) => options?.onContentChunk?.(chunk),
      },
    );
    aiContent = streamed.content || '';
  } catch {
    const response = await chatWithSiliconFlow([
      { role: 'system', content: REPORT_SYSTEM_PROMPT },
      { role: 'user', content: `请生成深度投研报告：\n${JSON.stringify(promptContext)}` },
    ]);
    aiContent = response.content || '';
  }

  options?.onProgress?.('正在校验报告结构并落地...');
  const parsed = extractJson(aiContent);
  if (!parsed?.report_markdown) {
    throw new Error('AI 未返回有效报告结构');
  }

  return {
    title: parsed.title || '深度投研报告',
    reportMarkdown: parsed.report_markdown,
    generatedAt: new Date().toISOString(),
  };
};
