import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUp, ArrowDown, Wallet, PieChart, Download, RefreshCw, MoreHorizontal, Search, Sparkles } from 'lucide-react';
import { AreaChart, Area, ResponsiveContainer } from 'recharts';
import { fetchDailyCloseSeries, fetchQuote, fetchSymbolSearch, SymbolSearchResult } from '../services/finnhub';
import { storage, STORAGE_KEYS } from '../services/storage';

interface HoldingConfig {
  symbol: string;
  name: string;
  shares: number;
  avgCost: number;
  purchaseDate?: string;
  targetWeight?: number;
  note?: string;
}

interface Holding extends HoldingConfig {
  currentPrice: number;
  dayChangePercent: number;
  marketValue: number;
  totalGain: number;
  totalGainPercent: number;
  weight: number;
  aiScore: number;
  trend: { value: number }[];
}

const defaultHoldings: HoldingConfig[] = [
  { symbol: 'NVDA', name: 'NVIDIA Corp.', shares: 150, avgCost: 420.5 },
  { symbol: 'MSFT', name: 'Microsoft Corp.', shares: 200, avgCost: 310.2 },
  { symbol: 'AAPL', name: 'Apple Inc.', shares: 350, avgCost: 165.0 },
  { symbol: 'TSM', name: 'Taiwan Semiconductor', shares: 500, avgCost: 110.0 },
  { symbol: 'AMD', name: 'Advanced Micro Devices', shares: 400, avgCost: 95.5 },
  { symbol: 'INTC', name: 'Intel Corp.', shares: 1000, avgCost: 45.2 },
];

const recommendedSymbols = [
  { symbol: 'SPY', name: 'SPDR S&P 500 ETF' },
  { symbol: 'QQQ', name: 'Invesco QQQ Trust' },
  { symbol: 'VTI', name: 'Vanguard Total Stock Market ETF' },
  { symbol: 'XLF', name: 'Financial Select Sector SPDR' },
  { symbol: 'XLV', name: 'Health Care Select Sector SPDR' },
  { symbol: 'TLT', name: 'iShares 20+ Year Treasury Bond ETF' },
];

const toTrend = (closes: number[]) => closes.map((c) => ({ value: c }));

const calcAiScore = (dayChangePercent: number, closes: number[]) => {
  if (closes.length < 2) return 5;
  const first = closes[0];
  const last = closes[closes.length - 1];
  const momentum = first > 0 ? ((last - first) / first) * 100 : 0;
  const raw = 5 + momentum * 0.15 + dayChangePercent * 0.2;
  return Math.max(1, Math.min(10, Number(raw.toFixed(1))));
};

const Portfolio = () => {
  const [holdingsConfig, setHoldingsConfig] = useState<HoldingConfig[]>(() =>
    storage.get<HoldingConfig[]>(STORAGE_KEYS.holdings, defaultHoldings),
  );
  const [editDrafts, setEditDrafts] = useState<Record<string, { shares: string; avgCost: string }>>({});

  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [totalAssets, setTotalAssets] = useState(0);
  const [dayGain, setDayGain] = useState(0);
  const [dayGainPercent, setDayGainPercent] = useState(0);
  const [totalGain, setTotalGain] = useState(0);
  const [totalGainPercent, setTotalGainPercent] = useState(0);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SymbolSearchResult[]>([]);
  const [addingSymbol, setAddingSymbol] = useState<string>('');
  const [menuSymbol, setMenuSymbol] = useState<string | null>(null);
  const [manageDraft, setManageDraft] = useState<{
    symbol: string;
    name: string;
    shares: string;
    avgCost: string;
    purchaseDate: string;
    targetWeight: string;
    note: string;
  } | null>(null);

  useEffect(() => {
    storage.set(STORAGE_KEYS.holdings, holdingsConfig);
    const nextDrafts: Record<string, { shares: string; avgCost: string }> = {};
    for (const h of holdingsConfig) {
      nextDrafts[h.symbol] = { shares: String(h.shares), avgCost: String(h.avgCost) };
    }
    setEditDrafts(nextDrafts);
  }, [holdingsConfig]);

  const holdingSet = useMemo(() => new Set(holdingsConfig.map((h) => h.symbol)), [holdingsConfig]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const result = await fetchSymbolSearch(q, 12);
        setSearchResults(result);
      } finally {
        setSearching(false);
      }
    }, 260);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const fetchPortfolioData = async () => {
    setLoading(true);
    const updatedHoldings: Holding[] = [];
    let tempTotalAssets = 0;
    let tempDayGain = 0;
    let tempTotalCost = 0;

    for (const item of holdingsConfig) {
      const quote = await fetchQuote(item.symbol);
      const currentPrice = quote?.c ?? item.avgCost;
      const prevClose = quote?.pc ?? item.avgCost;
      const dayChangePercent = quote?.dp ?? 0;
      const closes = await fetchDailyCloseSeries(item.symbol, 30);

      const marketValue = currentPrice * item.shares;
      const costBasis = item.avgCost * item.shares;
      const itemTotalGain = marketValue - costBasis;
      const itemTotalGainPercent = costBasis > 0 ? (itemTotalGain / costBasis) * 100 : 0;
      const itemDayGain = (currentPrice - prevClose) * item.shares;

      tempTotalAssets += marketValue;
      tempTotalCost += costBasis;
      tempDayGain += itemDayGain;

      updatedHoldings.push({
        ...item,
        currentPrice,
        dayChangePercent,
        marketValue,
        totalGain: itemTotalGain,
        totalGainPercent: itemTotalGainPercent,
        weight: 0,
        aiScore: calcAiScore(dayChangePercent, closes),
        trend: toTrend(closes.length ? closes : [item.avgCost, currentPrice]),
      });
    }

    const finalHoldings = updatedHoldings.map((h) => ({
      ...h,
      weight: tempTotalAssets > 0 ? Number(((h.marketValue / tempTotalAssets) * 100).toFixed(1)) : 0,
    }));

    setHoldings(finalHoldings);
    setTotalAssets(tempTotalAssets);
    setDayGain(tempDayGain);
    setDayGainPercent(tempTotalAssets > 0 ? (tempDayGain / (tempTotalAssets - tempDayGain)) * 100 : 0);
    setTotalGain(tempTotalAssets - tempTotalCost);
    setTotalGainPercent(tempTotalCost > 0 ? ((tempTotalAssets - tempTotalCost) / tempTotalCost) * 100 : 0);
    setLoading(false);
  };

  useEffect(() => {
    fetchPortfolioData();
  }, [holdingsConfig]);

  const updateDraft = (symbol: string, key: 'shares' | 'avgCost', value: string) => {
    setEditDrafts((prev) => ({
      ...prev,
      [symbol]: {
        shares: prev[symbol]?.shares ?? '',
        avgCost: prev[symbol]?.avgCost ?? '',
        [key]: value,
      },
    }));
  };

  const commitDraft = (symbol: string) => {
    const draft = editDrafts[symbol];
    if (!draft) return;
    const shares = Number(draft.shares);
    const avgCost = Number(draft.avgCost);
    if (!Number.isFinite(shares) || shares <= 0 || !Number.isFinite(avgCost) || avgCost <= 0) return;
    setHoldingsConfig((prev) =>
      prev.map((h) => (h.symbol === symbol ? { ...h, shares: Math.round(shares), avgCost: Number(avgCost.toFixed(4)) } : h)),
    );
  };

  const addHoldingBySymbol = async (symbol: string, name?: string) => {
    const key = symbol.toUpperCase();
    if (holdingSet.has(key)) return;
    setAddingSymbol(key);
    try {
      const q = await fetchQuote(key);
      const px = q?.c && q.c > 0 ? q.c : 100;
      setHoldingsConfig((prev) => [
        ...prev,
        {
          symbol: key,
          name: name || key,
          shares: 10,
          avgCost: Number(px.toFixed(2)),
          purchaseDate: new Date().toISOString().slice(0, 10),
          targetWeight: 0,
          note: '',
        },
      ]);
      setSearchQuery('');
      setSearchResults([]);
    } finally {
      setAddingSymbol('');
    }
  };

  const openManagePanel = (symbol: string) => {
    const row = holdingsConfig.find((h) => h.symbol === symbol);
    if (!row) return;
    setManageDraft({
      symbol: row.symbol,
      name: row.name,
      shares: String(row.shares),
      avgCost: String(row.avgCost),
      purchaseDate: row.purchaseDate || '',
      targetWeight: String(row.targetWeight ?? 0),
      note: row.note || '',
    });
  };

  const saveManagePanel = () => {
    if (!manageDraft) return;
    const shares = Number(manageDraft.shares);
    const avgCost = Number(manageDraft.avgCost);
    const targetWeight = Number(manageDraft.targetWeight || 0);
    if (!Number.isFinite(shares) || shares <= 0) return;
    if (!Number.isFinite(avgCost) || avgCost <= 0) return;
    const safeTarget = Number.isFinite(targetWeight) ? Math.max(0, Math.min(100, Number(targetWeight.toFixed(2)))) : 0;

    setHoldingsConfig((prev) =>
      prev.map((h) =>
        h.symbol === manageDraft.symbol
          ? {
              ...h,
              shares: Math.round(shares),
              avgCost: Number(avgCost.toFixed(4)),
              purchaseDate: manageDraft.purchaseDate || '',
              targetWeight: safeTarget,
              note: manageDraft.note || '',
            }
          : h,
      ),
    );
    setManageDraft(null);
  };

  return (
    <div className="space-y-6 max-w-[1920px] mx-auto">
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-surface border border-slate-700 p-6 rounded-xl shadow-sm relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-4 opacity-5 group-hover:opacity-10 transition-opacity">
            <Wallet size={64} />
          </div>
          <div className="relative z-10">
            <p className="text-slate-400 text-xs font-bold uppercase tracking-widest mb-2">净资产总额 (Net Assets)</p>
            {loading ? <div className="h-8 w-32 bg-slate-700 animate-pulse rounded"></div> : <h2 className="text-3xl font-black text-white tracking-tight">${totalAssets.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</h2>}
            <div className="mt-3 flex items-center gap-2">
              <span className="px-2 py-0.5 bg-slate-800 rounded text-[10px] text-slate-300 border border-slate-700">本地组合</span>
              <span className="text-xs text-slate-500">浏览器持久化</span>
            </div>
          </div>
        </div>

        <div className="bg-surface border border-slate-700 p-6 rounded-xl shadow-sm">
          <p className="text-slate-400 text-xs font-bold uppercase tracking-widest mb-2">今日盈亏 (Day P&L)</p>
          {loading ? <div className="h-8 w-32 bg-slate-700 animate-pulse rounded mb-2"></div> : (
            <div className="flex items-baseline gap-2">
              <h2 className={`text-3xl font-black tracking-tight ${dayGain >= 0 ? 'text-accent' : 'text-danger'}`}>
                {dayGain >= 0 ? '+' : ''}${Math.abs(dayGain).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </h2>
            </div>
          )}
          <div className="mt-3 flex items-center gap-2">
            <span className={`px-2 py-0.5 rounded text-xs font-bold flex items-center gap-1 ${dayGain >= 0 ? 'bg-accent/10 text-accent' : 'bg-danger/10 text-danger'}`}>
              {dayGain >= 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />} {Math.abs(dayGainPercent).toFixed(2)}%
            </span>
            <span className="text-xs text-slate-500">实时报价</span>
          </div>
        </div>

        <div className="bg-surface border border-slate-700 p-6 rounded-xl shadow-sm">
          <p className="text-slate-400 text-xs font-bold uppercase tracking-widest mb-2">持有收益 (Total Return)</p>
          {loading ? <div className="h-8 w-32 bg-slate-700 animate-pulse rounded mb-2"></div> : (
            <h2 className={`text-3xl font-black tracking-tight ${totalGain >= 0 ? 'text-accent' : 'text-danger'}`}>
              {totalGain >= 0 ? '+' : ''}${Math.abs(totalGain).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </h2>
          )}
          <div className="mt-3 flex items-center gap-2">
            <span className={`px-2 py-0.5 rounded text-xs font-bold flex items-center gap-1 ${totalGain >= 0 ? 'bg-accent/10 text-accent' : 'bg-danger/10 text-danger'}`}>
              {totalGain >= 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />} {Math.abs(totalGainPercent).toFixed(2)}%
            </span>
            <span className="text-xs text-slate-500">实时计算</span>
          </div>
        </div>

        <div className="bg-gradient-to-br from-primary/10 to-slate-900 border border-primary/20 p-6 rounded-xl shadow-sm flex flex-col justify-between">
          <div>
            <p className="text-primary text-xs font-bold uppercase tracking-widest mb-1">组合标的数</p>
            <h2 className="text-2xl font-bold text-white tracking-tight">{holdingsConfig.length}</h2>
          </div>
          <div className="flex gap-2 mt-2">
            <button className="flex-1 bg-slate-800 hover:bg-slate-700 text-white py-2 rounded-lg text-xs font-bold transition-all border border-slate-700 flex items-center justify-center gap-2" onClick={fetchPortfolioData}>
              <RefreshCw size={14} /> 刷新
            </button>
          </div>
        </div>
      </div>

      <div className="bg-surface border border-slate-700 rounded-xl p-4 shadow-sm space-y-4">
        <div className="flex items-center gap-2 text-white font-bold">
          <Sparkles size={16} className="text-primary" />
          新增持仓（推荐 + 搜索）
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div className="bg-slate-900/60 border border-slate-700 rounded-lg p-3">
            <p className="text-xs text-slate-400 mb-2">推荐标的</p>
            <div className="flex flex-wrap gap-2">
              {recommendedSymbols.map((item) => (
                <button
                  key={item.symbol}
                  onClick={() => addHoldingBySymbol(item.symbol, item.name)}
                  disabled={holdingSet.has(item.symbol) || addingSymbol === item.symbol}
                  className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700 disabled:opacity-45"
                >
                  {item.symbol} · {holdingSet.has(item.symbol) ? '已持有' : '添加'}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-slate-900/60 border border-slate-700 rounded-lg p-3">
            <p className="text-xs text-slate-400 mb-2">搜索接口（Finnhub /search）</p>
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="输入代码或名称，例如 TSLA / Tesla"
                className="w-full bg-slate-800 border border-slate-700 rounded-lg pl-9 pr-3 py-2 text-sm text-white outline-none focus:border-primary"
              />
            </div>
            <div className="mt-2 max-h-44 overflow-y-auto space-y-1">
              {searching ? <div className="text-xs text-slate-500">搜索中...</div> : null}
              {!searching && searchQuery.trim() && searchResults.length === 0 ? <div className="text-xs text-slate-500">无结果</div> : null}
              {searchResults.map((r) => {
                const symbol = (r.symbol || r.displaySymbol || '').toUpperCase();
                const existed = holdingSet.has(symbol);
                return (
                  <div key={`${symbol}-${r.description}`} className="flex items-center justify-between gap-3 px-2 py-2 rounded bg-slate-800 border border-slate-700">
                    <div className="min-w-0">
                      <div className="text-xs text-white font-semibold truncate">{symbol} · {r.description}</div>
                      <div className="text-[10px] text-slate-500">{r.type || 'stock'}</div>
                    </div>
                    <button
                      onClick={() => addHoldingBySymbol(symbol, r.description)}
                      disabled={existed || addingSymbol === symbol}
                      className="px-2 py-1 text-[11px] rounded bg-primary text-white disabled:opacity-50"
                    >
                      {existed ? '已持有' : addingSymbol === symbol ? '添加中' : '添加'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="bg-surface border border-slate-700 rounded-xl overflow-hidden shadow-sm flex flex-col min-h-[500px]">
        <div className="p-4 border-b border-slate-700 flex flex-wrap items-center justify-between gap-4 bg-slate-800/50">
          <div className="flex items-center gap-4">
            <h3 className="text-lg font-bold text-white flex items-center gap-2">
              <PieChart size={18} className="text-slate-400" />
              持仓明细（可编辑）
            </h3>
            <button onClick={fetchPortfolioData} disabled={loading} className={`flex items-center gap-2 px-3 py-1.5 bg-slate-800 text-slate-300 text-xs font-bold rounded-lg border border-slate-700 hover:text-white hover:border-slate-500 transition-all ${loading ? 'opacity-50' : ''}`}>
              <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> 刷新数据
            </button>
          </div>
          <button className="p-2 text-slate-400 hover:text-white transition-colors">
            <Download size={18} />
          </button>
        </div>

        <div className="overflow-x-auto flex-1 relative">
          {loading && (
            <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm z-10 flex items-center justify-center">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
            </div>
          )}
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-900/50 border-b border-slate-700 text-xs font-bold text-slate-400 uppercase tracking-wider">
                <th className="px-6 py-4 sticky left-0 bg-slate-900/95 z-10">资产 (Asset)</th>
                <th className="px-6 py-4 text-right">现价 (Price)</th>
                <th className="px-6 py-4 w-32">趋势 (30D)</th>
                <th className="px-6 py-4 text-right">股数</th>
                <th className="px-6 py-4 text-right">成本价</th>
                <th className="px-6 py-4 text-right">市值 (Value)</th>
                <th className="px-6 py-4 text-right">日盈亏 (Day P&L)</th>
                <th className="px-6 py-4 text-right">持有盈亏 (Total P&L)</th>
                <th className="px-6 py-4 text-center">仓位占比 (Wgt)</th>
                <th className="px-6 py-4 text-center">动量评分</th>
                <th className="px-6 py-4"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/50">
              {holdings.map((stock) => {
                const isDayPositive = stock.dayChangePercent >= 0;
                const isTotalPositive = stock.totalGain >= 0;
                const dayColor = isDayPositive ? 'text-accent' : 'text-danger';
                const totalColor = isTotalPositive ? 'text-accent' : 'text-danger';
                const chartColor = isDayPositive ? '#10b981' : '#ef4444';
                const draft = editDrafts[stock.symbol] || { shares: String(stock.shares), avgCost: String(stock.avgCost) };

                return (
                  <tr key={stock.symbol} className="hover:bg-slate-800/50 transition-colors group">
                    <td className="px-6 py-4 sticky left-0 bg-slate-900/95 group-hover:bg-slate-800 transition-colors z-10 border-r border-slate-800/50">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded bg-slate-800 flex items-center justify-center font-bold text-[10px] text-white border border-slate-700">
                          {stock.symbol[0]}
                        </div>
                        <div>
                          <a href={`https://finance.yahoo.com/quote/${stock.symbol}`} target="_blank" rel="noreferrer" className="font-bold text-white text-sm hover:text-primary">{stock.symbol}</a>
                          <div className="text-xs text-slate-500 truncate w-24">{stock.name}</div>
                          <div className="text-[10px] text-slate-500 truncate w-28">
                            {stock.purchaseDate ? `购入 ${stock.purchaseDate}` : '购入日期未设置'}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="font-mono font-bold text-white">${stock.currentPrice.toFixed(2)}</div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="h-8 w-24 mx-auto">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={stock.trend}>
                            <Area type="monotone" dataKey="value" stroke={chartColor} fill={chartColor} fillOpacity={0.12} strokeWidth={2} />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <input
                        value={draft.shares}
                        onChange={(e) => updateDraft(stock.symbol, 'shares', e.target.value.replace(/[^\d]/g, ''))}
                        onBlur={() => commitDraft(stock.symbol)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitDraft(stock.symbol);
                        }}
                        className="w-20 ml-auto text-right bg-slate-800 border border-slate-700 rounded px-2 py-1 text-sm text-white"
                      />
                    </td>
                    <td className="px-6 py-4 text-right">
                      <input
                        value={draft.avgCost}
                        onChange={(e) => updateDraft(stock.symbol, 'avgCost', e.target.value.replace(/[^\d.]/g, ''))}
                        onBlur={() => commitDraft(stock.symbol)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitDraft(stock.symbol);
                        }}
                        className="w-24 ml-auto text-right bg-slate-800 border border-slate-700 rounded px-2 py-1 text-sm text-white"
                      />
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="font-mono font-bold text-white">${stock.marketValue.toLocaleString(undefined, { maximumFractionDigits: 0 })}</div>
                    </td>
                    <td className={`px-6 py-4 text-right ${dayColor}`}>
                      <div className="font-mono font-bold flex items-center justify-end gap-1">{isDayPositive ? '+' : ''}{stock.dayChangePercent.toFixed(2)}%</div>
                      <div className="text-xs opacity-80">${(stock.marketValue * stock.dayChangePercent / 100).toFixed(2)}</div>
                    </td>
                    <td className={`px-6 py-4 text-right ${totalColor}`}>
                      <div className="font-mono font-bold">{stock.totalGain > 0 ? '+' : ''}${stock.totalGain.toLocaleString(undefined, { maximumFractionDigits: 0 })}</div>
                      <div className="text-xs opacity-80 bg-white/5 inline-block px-1.5 rounded mt-0.5">{stock.totalGainPercent.toFixed(1)}%</div>
                    </td>
                    <td className="px-6 py-4 text-center">
                      <div className="text-xs text-slate-300 font-bold mb-1">{stock.weight}%</div>
                      <div className="w-16 h-1 bg-slate-700 rounded-full mx-auto overflow-hidden">
                        <div className="h-full bg-primary" style={{ width: `${stock.weight}%` }}></div>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-center">
                      <span className={`inline-flex items-center px-2 py-1 rounded text-[10px] font-bold border uppercase ${stock.aiScore >= 7 ? 'bg-accent/20 text-accent border-accent/20' : stock.aiScore >= 5 ? 'bg-warning/20 text-warning border-warning/20' : 'bg-danger/20 text-danger border-danger/20'}`}>
                        {stock.aiScore.toFixed(1)}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="relative inline-block">
                      <button className="text-slate-500 hover:text-white transition-colors" onClick={(e) => {
                        e.stopPropagation();
                        setMenuSymbol((prev) => (prev === stock.symbol ? null : stock.symbol));
                      }}>
                        <MoreHorizontal size={16} />
                      </button>
                      {menuSymbol === stock.symbol ? (
                        <div className="absolute right-0 mt-2 w-40 bg-slate-900 border border-slate-700 rounded-lg shadow-2xl z-20 overflow-hidden">
                          <button
                            className="w-full text-left px-3 py-2 text-xs text-slate-200 hover:bg-slate-800"
                            onClick={() => {
                              setMenuSymbol(null);
                              openManagePanel(stock.symbol);
                            }}
                          >
                            仓位管理
                          </button>
                          <button
                            className="w-full text-left px-3 py-2 text-xs text-slate-200 hover:bg-slate-800"
                            onClick={() => {
                              setMenuSymbol(null);
                              setHoldingsConfig((prev) =>
                                prev.map((h) =>
                                  h.symbol === stock.symbol ? { ...h, purchaseDate: new Date().toISOString().slice(0, 10) } : h,
                                ),
                              );
                            }}
                          >
                            购入日期设为今天
                          </button>
                          <button
                            className="w-full text-left px-3 py-2 text-xs text-danger hover:bg-slate-800"
                            onClick={() => {
                              setMenuSymbol(null);
                              setHoldingsConfig((prev) => prev.filter((h) => h.symbol !== stock.symbol));
                            }}
                          >
                            删除持仓
                          </button>
                        </div>
                      ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {manageDraft ? (
        <div className="fixed inset-0 bg-black/45 backdrop-blur-sm z-40 flex items-center justify-center p-4">
          <div className="w-full max-w-xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-700">
              <h4 className="text-white font-bold">仓位管理 · {manageDraft.symbol}</h4>
              <p className="text-xs text-slate-500 mt-1">{manageDraft.name}</p>
            </div>
            <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="text-xs text-slate-400">
                股数
                <input
                  value={manageDraft.shares}
                  onChange={(e) => setManageDraft((p) => (p ? { ...p, shares: e.target.value.replace(/[^\d]/g, '') } : p))}
                  className="mt-1 w-full bg-slate-800 border border-slate-700 rounded px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="text-xs text-slate-400">
                成本价
                <input
                  value={manageDraft.avgCost}
                  onChange={(e) => setManageDraft((p) => (p ? { ...p, avgCost: e.target.value.replace(/[^\d.]/g, '') } : p))}
                  className="mt-1 w-full bg-slate-800 border border-slate-700 rounded px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="text-xs text-slate-400">
                购入日期
                <input
                  type="date"
                  value={manageDraft.purchaseDate}
                  onChange={(e) => setManageDraft((p) => (p ? { ...p, purchaseDate: e.target.value } : p))}
                  className="mt-1 w-full bg-slate-800 border border-slate-700 rounded px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="text-xs text-slate-400">
                目标仓位(%)
                <input
                  value={manageDraft.targetWeight}
                  onChange={(e) => setManageDraft((p) => (p ? { ...p, targetWeight: e.target.value.replace(/[^\d.]/g, '') } : p))}
                  className="mt-1 w-full bg-slate-800 border border-slate-700 rounded px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="md:col-span-2 text-xs text-slate-400">
                备注
                <textarea
                  value={manageDraft.note}
                  onChange={(e) => setManageDraft((p) => (p ? { ...p, note: e.target.value } : p))}
                  rows={3}
                  className="mt-1 w-full bg-slate-800 border border-slate-700 rounded px-3 py-2 text-sm text-white resize-none"
                  placeholder="例如：分批建仓，回撤加仓..."
                />
              </label>
            </div>
            <div className="px-5 py-4 border-t border-slate-700 flex justify-end gap-2">
              <button className="px-4 py-2 text-sm rounded border border-slate-700 text-slate-300 hover:bg-slate-800" onClick={() => setManageDraft(null)}>
                取消
              </button>
              <button className="px-4 py-2 text-sm rounded bg-primary text-white hover:bg-blue-600" onClick={saveManagePanel}>
                保存
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default Portfolio;
