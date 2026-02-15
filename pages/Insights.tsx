import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw, TrendingUp, FileText, Share2, PlusSquare, Download, Eye, BrainCircuit } from 'lucide-react';
import { fetchGeneralNews, fetchQuotes, NewsItem } from '../services/finnhub';
import { chatWithSiliconFlow, isAiConfigured, streamChatWithSiliconFlow } from '../services/ai';
import { getCachedNews, syncNewsCache } from '../services/newsCache';
import StreamParagraph from '../components/StreamParagraph';

interface InsightStep {
  step: string;
  evidence: string;
  impact: string;
}

interface InsightAction {
  action: string;
  trigger: string;
}

interface LlmInsight {
  summary: string;
  confidence: number;
  chain: InsightStep[];
  actions: InsightAction[];
  risks: string[];
  references: Array<{ source: string; quote: string }>;
}

interface InsightStreamState {
  newsId: number | null;
  status: string;
  reasoning: string;
  content: string;
  chunkCount: number;
}

const INSIGHT_PROMPT = `你是实时投研分析师。请基于输入新闻、相关新闻原文片段、相关标的实时涨跌，输出严格JSON：
{
  "summary":"string",
  "confidence": number,
  "chain":[
    {"step":"string","evidence":"string","impact":"string"}
  ],
  "actions":[
    {"action":"string","trigger":"string"}
  ],
  "risks":["string"],
  "references":[
    {"source":"string","quote":"string"}
  ]
}
要求：
1) 全中文，禁止编造输入不存在的事实；
2) chain 至少 4 条；
3) actions 至少 3 条，每条必须有 trigger；
4) confidence 在 0-100；
5) references 至少 2 条，quote 只能来自输入的新闻摘要/正文片段；
6) 输出仅JSON。`;

const extractJson = (text: string): LlmInsight | null => {
  const parse = (s: string) => {
    try {
      return JSON.parse(s) as LlmInsight;
    } catch {
      return null;
    }
  };
  const direct = parse(text.trim());
  if (direct) return direct;
  const fenced = text.match(/```json\s*([\s\S]*?)\s*```/i)?.[1];
  if (fenced) return parse(fenced.trim());
  const s = text.indexOf('{');
  const e = text.lastIndexOf('}');
  if (s !== -1 && e > s) return parse(text.slice(s, e + 1));
  return null;
};

const fallbackInsight = (news: NewsItem, quotes: Record<string, { dp: number }>, references: Array<{ source: string; quote: string }>): LlmInsight => {
  const symbols = Object.keys(quotes);
  const top = symbols
    .map((s) => ({ symbol: s, dp: quotes[s]?.dp ?? 0 }))
    .sort((a, b) => Math.abs(b.dp) - Math.abs(a.dp))[0];
  return {
    summary: `${news.source} 事件已触发相关资产波动，需结合仓位与风险预算跟踪二次扩散。`,
    confidence: 68,
    chain: [
      { step: '事件识别', evidence: news.headline, impact: '形成初始信息冲击' },
      { step: '标的映射', evidence: symbols.join(', ') || '无明确相关标的', impact: '影响范围初步确定' },
      { step: '价格反馈', evidence: top ? `${top.symbol} 当日变动 ${top.dp.toFixed(2)}%` : '暂无显著价格反馈', impact: '市场已给出方向性反应' },
      { step: '执行结论', evidence: news.summary || '摘要不足', impact: '建议进入观察+条件触发执行' },
    ],
    actions: [
      { action: '提高事件相关标的监控频率', trigger: '相关标的单日波动超过2%' },
      { action: '收缩高波动仓位', trigger: '事件负面扩散且组合回撤超过阈值' },
      { action: '保留增配弹性', trigger: '二次确认利好并放量突破关键位' },
    ],
    risks: ['信息不完整风险', '事件反转风险', '跨市场联动风险'],
    references,
  };
};

const Insights = () => {
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<NewsItem[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [relatedQuotes, setRelatedQuotes] = useState<Record<string, { dp: number }>>({});
  const [insightMap, setInsightMap] = useState<Record<number, LlmInsight>>({});
  const [insightLoading, setInsightLoading] = useState(false);
  const [streamState, setStreamState] = useState<InsightStreamState>({
    newsId: null,
    status: '',
    reasoning: '',
    content: '',
    chunkCount: 0,
  });

  const active = useMemo(() => items.find((i) => i.id === activeId) || items[0], [items, activeId]);

  const load = async () => {
    setLoading(true);
    await syncNewsCache({ maxContentFetch: 8 });
    const news = await fetchGeneralNews(20);
    setItems(news);
    setActiveId(news[0]?.id ?? null);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const formatTime = (unix: number) => {
    const d = new Date(unix * 1000);
    return `${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  useEffect(() => {
    const run = async () => {
      if (!active) return;
      const symbols = (active.related || '')
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
        .slice(0, 6);
      const quotesRaw = symbols.length ? await fetchQuotes(symbols, 60) : {};
      const quoteMap: Record<string, { dp: number }> = {};
      symbols.forEach((s) => {
        quoteMap[s] = { dp: quotesRaw[s]?.dp ?? 0 };
      });
      setRelatedQuotes(quoteMap);

      if (insightMap[active.id]) return;
      setInsightLoading(true);

      const cache = getCachedNews();
      const relatedSnippets = cache
        .filter((n) => {
          const text = `${n.headline} ${n.summary} ${n.content || ''}`.toUpperCase();
          return symbols.some((s) => text.includes(s)) || n.source === active.source;
        })
        .slice(0, 6)
        .map((n) => ({
          source: n.source,
          quote: (n.content || n.summary || n.headline || '').slice(0, 180),
          url: n.url,
        }));

      const references = relatedSnippets.slice(0, 3).map((r) => ({ source: r.source, quote: r.quote }));

      if (!isAiConfigured()) {
        setInsightMap((prev) => ({ ...prev, [active.id]: fallbackInsight(active, quoteMap, references) }));
        setInsightLoading(false);
        return;
      }

      try {
        const input = {
          news: {
            source: active.source,
            headline: active.headline,
            summary: active.summary,
            url: active.url,
            datetime: active.datetime,
          },
          related_symbols_quotes: quoteMap,
          news_snippets: relatedSnippets,
        };
        setStreamState({
          newsId: active.id,
          status: '正在向模型发送实时上下文...',
          reasoning: '',
          content: '',
          chunkCount: 0,
        });

        let rawContent = '';
        try {
          const streamed = await streamChatWithSiliconFlow(
            [
              { role: 'system', content: INSIGHT_PROMPT },
              { role: 'user', content: `请生成线索链条分析：${JSON.stringify(input)}` },
            ],
            {
              onReasoningChunk: (chunk) => {
                setStreamState((prev) => ({
                  ...prev,
                  status: `LLM 正在推理中 · 已接收 ${prev.chunkCount + 1} 个片段`,
                  chunkCount: prev.chunkCount + 1,
                  reasoning: prev.reasoning + chunk,
                }));
              },
              onContentChunk: (chunk) => {
                setStreamState((prev) => ({
                  ...prev,
                  status: `LLM 正在组织链条 · 已接收 ${prev.chunkCount + 1} 个片段`,
                  chunkCount: prev.chunkCount + 1,
                  content: prev.content + chunk,
                }));
              },
            },
          );
          rawContent = streamed.content || '';
        } catch {
          setStreamState((prev) => ({ ...prev, status: '流式回退中，获取完整结果...' }));
          const resp = await chatWithSiliconFlow([
            { role: 'system', content: INSIGHT_PROMPT },
            { role: 'user', content: `请生成线索链条分析：${JSON.stringify(input)}` },
          ]);
          rawContent = resp.content || '';
        }

        setStreamState((prev) => ({ ...prev, status: '正在解析结构化结果...' }));
        const parsed = extractJson(rawContent);
        const safe = parsed || fallbackInsight(active, quoteMap, references);
        setInsightMap((prev) => ({
          ...prev,
          [active.id]: {
            ...safe,
            confidence: Math.max(0, Math.min(100, Number(safe.confidence || 0))),
            chain: (safe.chain || []).slice(0, 8),
            actions: (safe.actions || []).slice(0, 5),
            references: (safe.references || references).slice(0, 4),
          },
        }));
        setStreamState((prev) => ({ ...prev, status: '链条生成完成' }));
      } catch {
        setInsightMap((prev) => ({ ...prev, [active.id]: fallbackInsight(active, quoteMap, references) }));
      } finally {
        setInsightLoading(false);
      }
    };
    run();
  }, [active?.id]);

  const relatedSymbols = Object.keys(relatedQuotes);
  const activeInsight = active ? insightMap[active.id] : null;

  return (
    <div className="space-y-6 max-w-[1600px] mx-auto">
      <div className="flex flex-wrap justify-between items-end gap-3 pb-4 border-b border-slate-800">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2 text-sm mb-1 text-slate-500">
            <span>智能中枢</span>
            <span>/</span>
            <span className="text-white">实时洞察</span>
          </div>
          <h1 className="text-white text-3xl font-black leading-tight tracking-tight">实时智能洞察 (Real-time Insights)</h1>
          <p className="text-slate-400 text-sm">新闻事件 → 线索链条 → 执行动作（LLM实时生成）</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 bg-accent/10 text-accent px-3 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider animate-pulse">
            <span className="w-2 h-2 bg-accent rounded-full"></span>
            实时流开启
          </div>
          <button onClick={load} className="flex items-center justify-center gap-2 rounded-lg h-9 px-4 bg-primary text-white text-sm font-bold hover:bg-primary/90 transition-all shadow-lg shadow-primary/20">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>刷新</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-4 flex flex-col bg-surface rounded-xl border border-slate-700 overflow-hidden h-[calc(100vh-280px)]">
          <div className="p-4 border-b border-slate-700 flex justify-between items-center bg-slate-800/50">
            <h3 className="font-bold text-lg flex items-center gap-2 text-white">
              <TrendingUp size={18} className="text-primary" />
              信号时间轴
            </h3>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {items.map((item) => (
              <button key={item.id} onClick={() => setActiveId(item.id)} className={`w-full text-left p-4 rounded-xl transition-colors border ${active?.id === item.id ? 'bg-primary/10 border-primary/30' : 'bg-surface border-slate-700 hover:border-slate-500'}`}>
                <div className="flex justify-between items-start mb-1">
                  <h4 className="text-slate-200 font-bold text-sm line-clamp-2">{item.headline}</h4>
                  <span className="text-[10px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded font-bold uppercase">{item.source}</span>
                </div>
                <p className="text-slate-400 text-xs mb-2">{formatTime(item.datetime)} • {item.category}</p>
                <div className="flex gap-2">
                  <span className="text-[10px] bg-accent/10 text-accent px-2 py-0.5 rounded font-bold uppercase">Live</span>
                  <span className="text-[10px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded font-bold uppercase">News</span>
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="xl:col-span-8 flex flex-col gap-6">
          <div className="bg-surface rounded-xl border border-slate-700 p-6">
            {active ? (
              <>
                <div className="flex flex-col sm:flex-row justify-between items-start gap-4 border-b border-slate-700 pb-6 mb-6">
                  <div className="flex items-start gap-4">
                    <div className="w-12 h-12 bg-white rounded-xl p-2 flex items-center justify-center overflow-hidden">
                      {active.image ? <img src={active.image} alt="news" className="w-full h-full object-cover" /> : null}
                    </div>
                    <div>
                      <h2 className="text-2xl font-bold text-white mb-1">{active.headline}</h2>
                      <p className="text-slate-400 text-xs">发布时间: {formatTime(active.datetime)} • 来源: {active.source}</p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button className="flex items-center gap-2 bg-slate-700 hover:bg-slate-600 text-white px-3 py-2 rounded-lg text-xs font-bold transition-colors">
                      <Share2 size={16} /> 分享
                    </button>
                    <button className="flex items-center gap-2 bg-primary hover:bg-blue-600 text-white px-3 py-2 rounded-lg text-xs font-bold transition-colors shadow-lg shadow-primary/20">
                      <PlusSquare size={16} /> 保存至组合
                    </button>
                  </div>
                </div>

                <div className="mb-8">
                  <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4">线索链条 (LLM Chain)</h4>
                  <div className="bg-slate-900/50 rounded-xl border border-slate-700 p-4 space-y-3">
                    {insightLoading ? (
                      <div className="space-y-3">
                        <div className="text-slate-400 text-sm flex items-center gap-2"><RefreshCw size={14} className="animate-spin" /> {streamState.status || '正在生成线索链条...'}</div>
                        <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3">
                          <div className="text-[11px] text-slate-500 mb-2">思考过程（流式）</div>
                          {streamState.reasoning ? (
                            <StreamParagraph text={streamState.reasoning} isStreaming className="m-0 text-xs text-slate-300 whitespace-pre-wrap" />
                          ) : (
                            <div className="text-xs text-slate-500">等待推理片段...</div>
                          )}
                        </div>
                        <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3">
                          <div className="text-[11px] text-slate-500 mb-2">正文输出（流式）</div>
                          {streamState.content ? (
                            <StreamParagraph text={streamState.content} isStreaming className="m-0 text-xs text-slate-300 whitespace-pre-wrap" />
                          ) : (
                            <div className="text-xs text-slate-500">等待正文片段...</div>
                          )}
                        </div>
                      </div>
                    ) : activeInsight ? (
                      <>
                        <div className="flex items-center justify-between">
                          <div className="text-sm text-slate-200 flex items-center gap-2"><BrainCircuit size={15} className="text-primary" /> {activeInsight.summary}</div>
                          <div className="text-xs text-primary font-bold">置信度 {activeInsight.confidence}%</div>
                        </div>
                        <div className="space-y-2">
                          {activeInsight.chain.map((c, idx) => (
                            <div key={`${idx}-${c.step}`} className="rounded-lg border border-slate-700 bg-slate-800/40 p-3">
                              <div className="text-xs text-primary font-bold mb-1">链条 {idx + 1} · {c.step}</div>
                              <div className="text-xs text-slate-300">证据：{c.evidence}</div>
                              <div className="text-xs text-slate-400 mt-1">影响：{c.impact}</div>
                            </div>
                          ))}
                        </div>
                      </>
                    ) : (
                      <div className="text-slate-500 text-sm">暂无链条</div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div className="space-y-4">
                    <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest">执行建议 (LLM Actions)</h4>
                    <div className="space-y-2">
                      {(activeInsight?.actions || []).map((a, idx) => (
                        <div key={`${idx}-${a.action}`} className="rounded-lg border border-slate-700 bg-slate-900 p-3">
                          <div className="text-sm text-white">{a.action}</div>
                          <div className="text-xs text-slate-500 mt-1">触发条件：{a.trigger}</div>
                        </div>
                      ))}
                      {!activeInsight?.actions?.length ? <div className="text-slate-500 text-sm">暂无动作建议</div> : null}
                    </div>
                    <div className="flex gap-4 mt-2">
                      <div className="bg-slate-900 border border-slate-700 p-3 rounded-lg flex-1">
                        <div className="text-[10px] text-slate-500 uppercase font-bold">相关标的数</div>
                        <div className="text-white font-bold">{relatedSymbols.length || 0}</div>
                      </div>
                      <div className="bg-slate-900 border border-slate-700 p-3 rounded-lg flex-1">
                        <div className="text-[10px] text-slate-500 uppercase font-bold">风险数</div>
                        <div className="text-warning font-bold">{activeInsight?.risks?.length || 0}</div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest">证据与链接 (Research)</h4>
                    {(activeInsight?.references || []).map((r, idx) => (
                      <div key={`${idx}-${r.source}`} className="p-3 bg-slate-800 rounded-lg border border-slate-700">
                        <p className="text-xs text-white font-semibold">{r.source}</p>
                        <p className="text-[11px] text-slate-400 mt-1 line-clamp-3">{r.quote}</p>
                      </div>
                    ))}
                    <a href={active.url} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between p-3 bg-slate-800 hover:bg-slate-700 transition-colors rounded-lg border border-slate-700 cursor-pointer group">
                      <div className="flex items-center gap-3">
                        <FileText size={18} className="text-danger" />
                        <div>
                          <p className="text-xs font-bold text-slate-200 group-hover:text-white">原始新闻链接</p>
                          <p className="text-[10px] text-slate-500">{active.source}</p>
                        </div>
                      </div>
                      <Download size={16} className="text-slate-500 group-hover:text-primary transition-colors" />
                    </a>
                    <a href={`https://finance.yahoo.com/quote/${relatedSymbols[0] || 'SPY'}`} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between p-3 bg-slate-800 hover:bg-slate-700 transition-colors rounded-lg border border-slate-700 cursor-pointer group">
                      <div className="flex items-center gap-3">
                        <FileText size={18} className="text-primary" />
                        <div>
                          <p className="text-xs font-bold text-slate-200 group-hover:text-white">相关标的行情页</p>
                          <p className="text-[10px] text-slate-500">Yahoo Finance</p>
                        </div>
                      </div>
                      <Eye size={16} className="text-slate-500 group-hover:text-primary transition-colors" />
                    </a>
                  </div>
                </div>
              </>
            ) : (
              <div className="text-slate-400">暂无数据</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Insights;
