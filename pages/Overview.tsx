import React, { useState, useEffect } from 'react';
import { Zap, RefreshCw } from 'lucide-react';
import { PieChart, Pie, Cell } from 'recharts';
import { fetchQuotes, fetchMarketStatus } from '../services/finnhub';
import { storage, STORAGE_KEYS } from '../services/storage';
import { runOverviewInsightJob } from '../services/overviewInsights';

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

const sectorMap: Record<string, string> = {
  AAPL: '信息技术',
  MSFT: '信息技术',
  NVDA: '信息技术',
  AMD: '信息技术',
  INTC: '信息技术',
  TSM: '信息技术',
  AMZN: '可选消费',
  TSLA: '可选消费',
  JPM: '金融',
  XOM: '能源',
  JNJ: '医疗健康',
};

const Overview = () => {
  const [loading, setLoading] = useState(true);
  const [isMarketOpen, setIsMarketOpen] = useState(false);
  const [marketData, setMarketData] = useState([
    { symbol: 'TSLA', score: 0, price: 0 },
    { symbol: 'AMZN', score: 0, price: 0 },
    { symbol: 'META', score: 0, price: 0 },
    { symbol: 'GOOG', score: 0, price: 0 },
    { symbol: 'NFLX', score: 0, price: 0 },
    { symbol: 'BRK.B', score: 0, price: 0 },
    { symbol: 'NVDA', score: 0, price: 0 },
    { symbol: 'AAPL', score: 0, price: 0 },
  ]);

  const [riskScore, setRiskScore] = useState(0);
  const [riskDelta, setRiskDelta] = useState(0);
  const [alphaChange, setAlphaChange] = useState(0);
  const [benchmarkChange, setBenchmarkChange] = useState(0);
  const [totalAssets, setTotalAssets] = useState(0);
  const [marginUsage, setMarginUsage] = useState(0);
  const [sectorDistribution, setSectorDistribution] = useState<Record<string, number>>({});
  const [recommendations, setRecommendations] = useState<{ title: string; detail: string; type: 'high' | 'growth'; symbol: string }[]>([]);
  const [aiInsightUpdatedAt, setAiInsightUpdatedAt] = useState<string>('');

  const loadMarketData = async () => {
    setLoading(true);

    const holdings = storage.get<HoldingConfig[]>(STORAGE_KEYS.holdings, defaultHoldings);
    const watchSymbols = ['TSLA', 'AMZN', 'META', 'GOOG', 'NFLX', 'BRK.B', 'NVDA', 'AAPL'];
    const symbols = [...new Set([...holdings.map((h) => h.symbol), ...watchSymbols, 'SPY'])];

    const quotes = await fetchQuotes(symbols, 60);
    const marketOpen = await fetchMarketStatus();
    setIsMarketOpen(marketOpen);

    const heat = watchSymbols.map((symbol) => {
      const q = quotes[symbol];
      return {
        symbol,
        score: q?.dp ?? 0,
        price: q?.c ?? 0,
      };
    });
    setMarketData(heat);

    const base = holdings.map((h) => {
      const q = quotes[h.symbol];
      const price = q?.c ?? h.avgCost;
      const dp = q?.dp ?? 0;
      const marketValue = price * h.shares;
      return { ...h, dp, marketValue };
    });

    const totalValue = base.reduce((sum, h) => sum + h.marketValue, 0);
    setTotalAssets(totalValue);

    const absAvgDp = base.length ? base.reduce((sum, h) => sum + Math.abs(h.dp), 0) / base.length : 0;
    const normalizedRisk = Math.min(10, Number((2 + absAvgDp * 1.1).toFixed(1)));
    setRiskScore(normalizedRisk);
    setRiskDelta(Number((absAvgDp * 0.2).toFixed(1)));

    const spyDp = quotes.SPY?.dp ?? 0;
    const portfolioDpWeighted = totalValue > 0 ? base.reduce((sum, h) => sum + h.dp * (h.marketValue / totalValue), 0) : 0;
    setBenchmarkChange(spyDp);
    setAlphaChange(portfolioDpWeighted - spyDp);

    const sectorTotals: Record<string, number> = {};
    for (const h of base) {
      const sector = sectorMap[h.symbol] || '其他';
      sectorTotals[sector] = (sectorTotals[sector] || 0) + h.marketValue;
    }

    const sectorPct: Record<string, number> = {};
    Object.entries(sectorTotals).forEach(([k, v]) => {
      sectorPct[k] = totalValue > 0 ? Number(((v / totalValue) * 100).toFixed(1)) : 0;
    });
    setSectorDistribution(sectorPct);

    const cachedInsights = storage.get<{ updatedAt: number; recommendations: { title: string; detail: string; type: 'high' | 'growth'; symbol: string }[] } | null>(
      STORAGE_KEYS.overviewInsights,
      null,
    );

    if (cachedInsights?.recommendations?.length) {
      setRecommendations(cachedInsights.recommendations.slice(0, 2));
      setAiInsightUpdatedAt(new Date(cachedInsights.updatedAt).toLocaleTimeString());
    }

    const leverageCap = 1_200_000;
    setMarginUsage(totalValue > 0 ? Math.min(100, Number(((totalValue / leverageCap) * 100).toFixed(0))) : 0);

    setLoading(false);
  };

  useEffect(() => {
    loadMarketData();

    const onInsightUpdate = () => {
      const cachedInsights = storage.get<{ updatedAt: number; recommendations: { title: string; detail: string; type: 'high' | 'growth'; symbol: string }[] } | null>(
        STORAGE_KEYS.overviewInsights,
        null,
      );
      if (cachedInsights?.recommendations?.length) {
        setRecommendations(cachedInsights.recommendations.slice(0, 2));
        setAiInsightUpdatedAt(new Date(cachedInsights.updatedAt).toLocaleTimeString());
      }
    };

    window.addEventListener('muse:overview-insights-updated', onInsightUpdate as EventListener);
    return () => {
      window.removeEventListener('muse:overview-insights-updated', onInsightUpdate as EventListener);
    };
  }, []);

  const refreshAll = async () => {
    await loadMarketData();
    await runOverviewInsightJob();
  };

  const riskData = [
    { name: 'Exposure', value: riskScore * 10, color: '#f59e0b' },
    { name: 'Safe', value: 100 - riskScore * 10, color: '#1e293b' },
  ];

  const topSectors = Object.entries(sectorDistribution)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className={`flex w-2 h-2 rounded-full animate-pulse ${isMarketOpen ? 'bg-accent' : 'bg-slate-500'}`}></span>
            <p className="text-slate-400 text-sm font-medium">
              市场状态: <span className={`font-bold tracking-wider ${isMarketOpen ? 'text-accent' : 'text-slate-300'}`}>{isMarketOpen ? '美股交易时段' : '美股休市时段'}</span>
            </p>
          </div>
          {aiInsightUpdatedAt ? <p className="text-[11px] text-slate-500">AI 建议更新于 {aiInsightUpdatedAt}</p> : null}
        </div>
        <button onClick={refreshAll} className="flex items-center gap-2 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white text-sm font-bold rounded-lg transition-colors border border-slate-700">
          {loading ? <RefreshCw size={16} className="animate-spin" /> : <Zap size={16} className="text-yellow-400" />}
          <span>刷新实时数据</span>
        </button>
      </div>

      <div className="grid grid-cols-12 gap-6">
        <div className="col-span-12 lg:col-span-8 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-slate-800/50 border border-slate-700 rounded-xl p-6 flex flex-col items-center justify-center relative overflow-hidden">
              <p className="text-slate-400 text-xs font-bold uppercase tracking-widest mb-4">风险敞口 (Risk)</p>
              <div className="relative h-32 w-32 flex items-center justify-center">
                <PieChart width={128} height={128}>
                  <Pie data={riskData} cx="50%" cy="50%" innerRadius={40} outerRadius={55} startAngle={180} endAngle={0} paddingAngle={5} dataKey="value" stroke="none">
                    {riskData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                </PieChart>
                <div className="absolute inset-0 flex flex-col items-center justify-center pt-8">
                  <span className="text-3xl font-black text-white">{riskScore.toFixed(1)}</span>
                  <span className="text-[10px] text-warning uppercase font-bold">实时波动估算</span>
                </div>
              </div>
              <p className="text-danger text-sm font-bold mt-[-20px]">+{riskDelta.toFixed(1)} 日内</p>
            </div>

            <div className="bg-slate-800/50 border border-slate-700 rounded-xl p-6 flex flex-col justify-between">
              <div className="space-y-1">
                <p className="text-slate-400 text-xs font-bold uppercase tracking-widest">Alpha 变动</p>
                <h3 className={`text-3xl font-bold ${alphaChange >= 0 ? 'text-accent' : 'text-danger'}`}>{alphaChange >= 0 ? '+' : ''}{alphaChange.toFixed(2)}%</h3>
              </div>
              <div className="mt-4 pt-4 border-t border-slate-700/50">
                <p className="text-slate-500 text-xs mb-1">基准 (SPY)</p>
                <p className="text-sm font-semibold text-slate-300">{benchmarkChange >= 0 ? '+' : ''}{benchmarkChange.toFixed(2)}%</p>
              </div>
            </div>

            <div className="bg-slate-800/50 border border-slate-700 rounded-xl p-6 flex flex-col justify-between">
              <div className="space-y-1">
                <p className="text-slate-400 text-xs font-bold uppercase tracking-widest">总持仓市值</p>
                <h3 className="text-3xl font-bold text-white">${totalAssets.toLocaleString(undefined, { maximumFractionDigits: 0 })}</h3>
              </div>
              <div className="mt-4 pt-4 border-t border-slate-700/50">
                <p className="text-slate-500 text-xs mb-2">保证金使用率</p>
                <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden">
                  <div className="h-full bg-primary rounded-full" style={{ width: `${marginUsage}%` }}></div>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-slate-800/50 border border-slate-700 rounded-xl p-6 h-80">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-white">投资组合板块分布</h3>
              <span className="text-xs text-slate-400 flex items-center gap-1">
                <span className="w-1.5 h-1.5 bg-accent rounded-full"></span> 实时计算
              </span>
            </div>
            <div className="grid grid-cols-3 gap-3 h-60">
              {topSectors.map(([sector, pct], idx) => (
                <div key={sector} className={`rounded-lg p-4 flex flex-col justify-between border ${idx === 0 ? 'bg-primary/20 border-primary/30' : 'bg-slate-700 border-slate-600'}`}>
                  <span className={`text-xs font-black uppercase ${idx === 0 ? 'text-primary' : 'text-slate-300'}`}>{sector}</span>
                  <span className="text-2xl font-black text-white">{pct}%</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="col-span-12 lg:col-span-4 space-y-6">
          <div className="bg-slate-800/50 border border-slate-700 rounded-xl p-6">
            <h3 className="text-lg font-bold mb-4 text-white">实时建议 (AI Signals)</h3>
            <div className="space-y-4">
              {recommendations.map((rec) => (
                <div key={rec.symbol + rec.title} className="relative group overflow-hidden rounded-lg">
                  <div className={`absolute inset-0 rounded-lg ${rec.type === 'high' ? 'bg-danger/10 border border-danger/30' : 'bg-primary/10 border border-primary/30'}`}></div>
                  <div className="relative p-4">
                    <div className="flex items-start justify-between">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className={`w-1.5 h-1.5 rounded-full ${rec.type === 'high' ? 'bg-danger' : 'bg-primary'}`}></span>
                          <span className={`text-[10px] font-black uppercase tracking-tighter ${rec.type === 'high' ? 'text-danger' : 'text-primary'}`}>{rec.type === 'high' ? '风险关注' : '趋势跟踪'}</span>
                        </div>
                        <h4 className="font-bold text-white uppercase text-sm">{rec.title}</h4>
                        <p className="text-xs text-slate-400">{rec.detail}</p>
                      </div>
                      <button className={`text-xs px-3 py-1.5 rounded font-black text-white transition-colors ${rec.type === 'high' ? 'bg-danger hover:bg-red-600' : 'bg-primary hover:bg-blue-600'}`}>查看</button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-slate-800/50 border border-slate-700 rounded-xl p-6">
            <h3 className="text-lg font-bold mb-4 text-white flex items-center justify-between">
              <span>市场概览 (Real-time)</span>
              {loading && <RefreshCw size={12} className="animate-spin text-slate-500" />}
            </h3>
            <div className="grid grid-cols-4 gap-2">
              {marketData.map((stock) => {
                let bgClass = 'bg-slate-700';
                let textClass = 'text-slate-400';

                if (stock.score > 2) {
                  bgClass = 'bg-accent/90';
                  textClass = 'text-slate-900';
                } else if (stock.score > 0) {
                  bgClass = 'bg-accent/50';
                  textClass = 'text-white';
                } else if (stock.score < -2) {
                  bgClass = 'bg-danger/80';
                  textClass = 'text-white';
                } else if (stock.score < 0) {
                  bgClass = 'bg-danger/40';
                  textClass = 'text-white';
                }

                return (
                  <div key={stock.symbol} onClick={() => window.open(`https://finance.yahoo.com/quote/${stock.symbol}`, '_blank')} className={`aspect-square ${bgClass} rounded flex flex-col items-center justify-center cursor-pointer transition-all relative group overflow-hidden hover:scale-105 hover:shadow-lg hover:z-10`} title={`${stock.symbol}: ${stock.score.toFixed(2)}%`}>
                    <span className={`text-[10px] font-bold ${textClass}`}>{stock.symbol}</span>
                    <span className={`text-[9px] ${textClass} opacity-80 scale-75`}>{stock.score > 0 ? '+' : ''}{stock.score.toFixed(1)}%</span>
                  </div>
                );
              })}
            </div>
            <div className="mt-4 flex items-center justify-between text-[10px] text-slate-500 font-bold uppercase">
              <span>跌 (Bear)</span>
              <div className="flex-1 mx-4 h-1 bg-gradient-to-r from-danger via-slate-700 to-accent rounded-full"></div>
              <span>涨 (Bull)</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Overview;
