import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw, TrendingUp, FileText, Share2, PlusSquare, Download, Eye } from 'lucide-react';
import { fetchGeneralNews, fetchQuotes, NewsItem } from '../services/finnhub';

const Insights = () => {
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<NewsItem[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [relatedQuotes, setRelatedQuotes] = useState<Record<string, { dp: number }>>({});

  const active = useMemo(() => items.find((i) => i.id === activeId) || items[0], [items, activeId]);

  const load = async () => {
    setLoading(true);
    const news = await fetchGeneralNews(15);
    setItems(news);
    setActiveId(news[0]?.id ?? null);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!active) return;
    const symbols = (active.related || '')
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
      .slice(0, 4);
    if (!symbols.length) return;

    fetchQuotes(symbols, 70).then((quotes) => {
      const out: Record<string, { dp: number }> = {};
      symbols.forEach((s) => {
        out[s] = { dp: quotes[s]?.dp ?? 0 };
      });
      setRelatedQuotes(out);
    });
  }, [active?.id]);

  const formatTime = (unix: number) => {
    const d = new Date(unix * 1000);
    return `${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  const relatedSymbols = Object.keys(relatedQuotes);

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
          <p className="text-slate-400 text-sm">全球市场事件抓取与影响映射（实时）</p>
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
                  <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4">影响路径可视化 (Impact Path)</h4>
                  <div className="bg-slate-900/50 rounded-xl border border-slate-700 h-64 relative overflow-hidden flex items-center justify-center">
                    <div className="relative w-full h-full max-w-2xl mx-auto flex items-center justify-center">
                      <div className="absolute left-10 top-1/2 -translate-y-1/2">
                        <div className="bg-slate-800 border border-slate-600 p-3 rounded-lg text-center w-28">
                          <div className="text-white font-bold">{relatedSymbols[0] || 'N/A'}</div>
                          <div className="text-accent text-xs font-bold">{relatedSymbols[0] ? `${relatedQuotes[relatedSymbols[0]].dp.toFixed(2)}%` : '--'}</div>
                        </div>
                      </div>

                      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10">
                        <div className="bg-primary p-5 rounded-xl text-center shadow-xl shadow-primary/30 w-44">
                          <div className="text-white font-black text-base">核心事件</div>
                          <div className="text-white/80 text-xs mt-1 line-clamp-2">{active.source}</div>
                        </div>
                      </div>

                      <div className="absolute right-10 top-[20%]">
                        <div className="bg-slate-800 border border-slate-600 p-3 rounded-lg text-center w-28">
                          <div className="text-white font-bold">{relatedSymbols[1] || 'N/A'}</div>
                          <div className="text-accent text-xs font-bold">{relatedSymbols[1] ? `${relatedQuotes[relatedSymbols[1]].dp.toFixed(2)}%` : '--'}</div>
                        </div>
                      </div>

                      <div className="absolute right-10 bottom-[20%]">
                        <div className="bg-slate-800 border border-slate-600 p-3 rounded-lg text-center w-28">
                          <div className="text-white font-bold">{relatedSymbols[2] || 'N/A'}</div>
                          <div className="text-slate-400 text-xs font-bold">{relatedSymbols[2] ? `${relatedQuotes[relatedSymbols[2]].dp.toFixed(2)}%` : '--'}</div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div className="space-y-4">
                    <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest">执行摘要 (Executive Summary)</h4>
                    <p className="text-slate-300 text-sm leading-relaxed">{active.summary || '暂无摘要内容'}</p>
                    <div className="flex gap-4 mt-2">
                      <div className="bg-slate-900 border border-slate-700 p-3 rounded-lg flex-1">
                        <div className="text-[10px] text-slate-500 uppercase font-bold">相关标的数</div>
                        <div className="text-white font-bold">{relatedSymbols.length || 0}</div>
                      </div>
                      <div className="bg-slate-900 border border-slate-700 p-3 rounded-lg flex-1">
                        <div className="text-[10px] text-slate-500 uppercase font-bold">确信度分数</div>
                        <div className="text-primary font-bold">{Math.max(5, Math.min(9.5, 7 + relatedSymbols.length * 0.4)).toFixed(1)}/10</div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest">相关链接 (Research)</h4>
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
