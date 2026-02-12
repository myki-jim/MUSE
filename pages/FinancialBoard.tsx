import React, { useEffect, useRef, useState } from 'react';
import { Newspaper, TrendingUp, Clock, Globe, RefreshCw, Database } from 'lucide-react';
import { CachedNewsItem, getCachedNews, syncNewsCache } from '../services/newsCache';
import { storage, STORAGE_KEYS } from '../services/storage';

const TradingViewHeatmap = () => {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!container.current) return;

    container.current.innerHTML = '';

    const widgetContainer = document.createElement('div');
    widgetContainer.className = 'tradingview-widget-container__widget';
    widgetContainer.style.width = '100%';
    widgetContainer.style.height = '100%';
    container.current.appendChild(widgetContainer);

    const script = document.createElement('script');
    script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-stock-heatmap.js';
    script.type = 'text/javascript';
    script.async = true;
    script.innerHTML = JSON.stringify({
      exchanges: [],
      dataSource: 'SPX500',
      grouping: 'sector',
      blockSize: 'market_cap_basic',
      blockColor: 'change',
      locale: 'zh_CN',
      symbolUrl: '',
      colorTheme: 'dark',
      hasTopBar: true,
      isTransparent: true,
      width: '100%',
      height: '100%',
    });

    container.current.appendChild(script);
  }, []);

  return (
    <div className="h-full w-full bg-surface border border-slate-700 rounded-xl overflow-hidden relative shadow-lg">
      <div className="tradingview-widget-container h-full w-full" ref={container}></div>
    </div>
  );
};

const NewsFeed = () => {
  const [news, setNews] = useState<CachedNewsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);

  const loadFromCache = () => {
    setNews(getCachedNews().slice(0, 40));
    const meta = storage.get<{ updatedAt?: number }>(STORAGE_KEYS.newsCacheMeta, {});
    setUpdatedAt(meta.updatedAt || null);
  };

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      loadFromCache();
      await syncNewsCache({ maxContentFetch: 8 });
      loadFromCache();
      setLoading(false);
    };
    load();

    const onUpdate = () => loadFromCache();
    window.addEventListener('muse:news-cache-updated', onUpdate);
    return () => window.removeEventListener('muse:news-cache-updated', onUpdate);
  }, []);

  const manualSync = async () => {
    setSyncing(true);
    try {
      await syncNewsCache({ maxContentFetch: 12 });
      loadFromCache();
    } finally {
      setSyncing(false);
    }
  };

  const formatTime = (timestamp: number) => {
    const date = new Date(timestamp * 1000);
    const now = new Date();
    const diffInHours = Math.abs(now.getTime() - date.getTime()) / 36e5;

    if (diffInHours < 1) {
      return `${Math.floor(diffInHours * 60)} 分钟前`;
    }
    if (diffInHours < 24) {
      return `${Math.floor(diffInHours)} 小时前`;
    }
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  };

  return (
    <div className="flex flex-col h-full bg-surface border border-slate-700 rounded-xl overflow-hidden shadow-lg">
      <div className="p-4 border-b border-slate-700 bg-slate-800/50 backdrop-blur-md flex items-center justify-between">
        <h3 className="text-white font-bold flex items-center gap-2">
          <Newspaper size={18} className="text-primary" />
          全球市场快讯
        </h3>
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-slate-500 flex items-center gap-1 bg-slate-800 px-2 py-1 rounded border border-slate-700">
            <Database size={10} />
            {news.length} 条 / 30天
          </span>
          <button
            className="text-[10px] text-slate-300 flex items-center gap-1 bg-slate-800 px-2 py-1 rounded border border-slate-700 hover:bg-slate-700"
            onClick={manualSync}
            disabled={syncing}
          >
            <RefreshCw size={10} className={syncing ? 'animate-spin' : ''} />
            {syncing ? '同步中' : '同步'}
          </button>
        </div>
      </div>
      <div className="px-4 py-1.5 text-[10px] text-slate-500 border-b border-slate-800">
        本地增量缓存（标题+链接+摘要+可抓取正文）{updatedAt ? ` · 更新于 ${new Date(updatedAt).toLocaleString()}` : ''}
      </div>

      <div className="flex-1 overflow-y-auto p-0 scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-slate-900">
        {loading ? (
          <div className="flex items-center justify-center h-40">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
          </div>
        ) : (
          <div className="divide-y divide-slate-700/50">
            {news.map((item) => (
              <a key={item.id} href={item.url} target="_blank" rel="noopener noreferrer" className="block p-4 hover:bg-slate-700/30 transition-all group">
                <div className="flex gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-primary bg-primary/10 px-1.5 py-0.5 rounded">{item.source}</span>
                      <span className="text-[10px] text-slate-500 flex items-center gap-1">
                        <Clock size={10} />
                        {formatTime(item.datetime)}
                      </span>
                    </div>
                    <h4 className="text-sm font-semibold text-slate-200 group-hover:text-white leading-snug line-clamp-2 mb-1">{item.headline}</h4>
                    <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed">{item.summary}</p>
                    {item.content ? <p className="text-[10px] text-slate-500 mt-1">已抓取正文</p> : null}
                  </div>
                </div>
              </a>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

const FinancialBoard = () => {
  return (
    <div className="h-[calc(100vh-100px)] flex flex-col gap-4 max-w-[1920px] mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 px-1">
        <div>
          <h1 className="text-2xl font-black text-white tracking-tight flex items-center gap-2">
            金融全景看板 <span className="text-slate-500 font-medium text-lg">/ OpenStock View</span>
          </h1>
          <p className="text-slate-400 text-sm mt-1">基于 S&P 500 的实时热力图与 AI 聚合新闻流</p>
        </div>
        <div className="flex gap-3">
          <div className="flex items-center gap-2 px-3 py-1.5 bg-surface border border-slate-700 rounded-lg text-xs text-slate-300">
            <Globe size={14} className="text-primary" />
            <span>SPX500 Data Source</span>
          </div>
          <div className="flex items-center gap-2 px-3 py-1.5 bg-surface border border-slate-700 rounded-lg text-xs text-slate-300">
            <TrendingUp size={14} className="text-accent" />
            <span>Finnhub News API</span>
          </div>
        </div>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 xl:col-span-9 h-[600px] lg:h-full min-h-[500px]">
          <TradingViewHeatmap />
        </div>
        <div className="lg:col-span-4 xl:col-span-3 h-[500px] lg:h-full flex flex-col">
          <NewsFeed />
        </div>
      </div>
    </div>
  );
};

export default FinancialBoard;
