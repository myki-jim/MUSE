import React, { useState, useEffect, useMemo } from 'react';
import { Plus, ArrowUp, ArrowDown, Trash2, Edit2, Search, Layers, RefreshCw } from 'lucide-react';
import { AreaChart, Area, ResponsiveContainer } from 'recharts';
import { fetchQuote, fetchDailyCloseSeries } from '../services/finnhub';
import { storage, STORAGE_KEYS } from '../services/storage';

interface Stock {
  symbol: string;
  name: string;
  price: number;
  change: number;
  changePercent: number;
  score: number;
  trend: { value: number }[];
}

interface GroupSymbol {
  symbol: string;
  name: string;
}

interface Group {
  id: string;
  name: string;
  symbols: GroupSymbol[];
}

const defaultGroups: Group[] = [
  {
    id: '1',
    name: '核心持仓 (Core)',
    symbols: [
      { symbol: 'AAPL', name: 'Apple Inc.' },
      { symbol: 'MSFT', name: 'Microsoft Corp.' },
      { symbol: 'NVDA', name: 'NVIDIA Corp.' },
      { symbol: 'GOOGL', name: 'Alphabet Inc.' },
      { symbol: 'AMZN', name: 'Amazon.com' },
    ],
  },
  {
    id: '2',
    name: '半导体观察 (Semis)',
    symbols: [
      { symbol: 'AMD', name: 'Advanced Micro Devices' },
      { symbol: 'TSM', name: 'Taiwan Semiconductor' },
      { symbol: 'INTC', name: 'Intel Corp.' },
      { symbol: 'AVGO', name: 'Broadcom Inc.' },
      { symbol: 'QCOM', name: 'Qualcomm' },
    ],
  },
];

const toTrend = (closes: number[]) => closes.map((c) => ({ value: c }));

const calcScore = (dp: number, closes: number[]) => {
  if (closes.length < 2) return 5;
  const first = closes[0];
  const last = closes[closes.length - 1];
  const momentum = first > 0 ? ((last - first) / first) * 100 : 0;
  return Number(Math.max(1, Math.min(10, 5 + momentum * 0.12 + dp * 0.25)).toFixed(1));
};

const Watchlist = () => {
  const [groups, setGroups] = useState<Group[]>(() => storage.get(STORAGE_KEYS.watchlistGroups, defaultGroups));
  const [activeGroupId, setActiveGroupId] = useState<string>(() => storage.get(STORAGE_KEYS.activeWatchlistGroup, defaultGroups[0].id));
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [loading, setLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());
  const [searchText, setSearchText] = useState('');

  useEffect(() => {
    storage.set(STORAGE_KEYS.watchlistGroups, groups);
  }, [groups]);

  useEffect(() => {
    storage.set(STORAGE_KEYS.activeWatchlistGroup, activeGroupId);
  }, [activeGroupId]);

  const activeGroupConfig = useMemo(() => groups.find((g) => g.id === activeGroupId) || groups[0], [groups, activeGroupId]);

  const fetchGroupData = async () => {
    if (!activeGroupConfig) return;
    setLoading(true);
    const newStocks: Stock[] = [];

    for (const item of activeGroupConfig.symbols) {
      const quote = await fetchQuote(item.symbol);
      const closes = await fetchDailyCloseSeries(item.symbol, 30);
      const price = quote?.c ?? 0;
      const change = quote?.d ?? 0;
      const changePercent = quote?.dp ?? 0;

      newStocks.push({
        symbol: item.symbol,
        name: item.name,
        price,
        change,
        changePercent,
        score: calcScore(changePercent, closes),
        trend: toTrend(closes.length ? closes : [Math.max(price - change, 0), price]),
      });
    }

    setStocks(newStocks);
    setLastUpdated(new Date());
    setLoading(false);
  };

  useEffect(() => {
    fetchGroupData();
  }, [activeGroupConfig?.id]);

  const visibleStocks = stocks.filter((s) => {
    const q = searchText.trim().toLowerCase();
    if (!q) return true;
    return s.symbol.toLowerCase().includes(q) || s.name.toLowerCase().includes(q);
  });

  return (
    <div className="flex h-full gap-6 max-w-[1920px] mx-auto">
      <div className="w-64 flex flex-col gap-4">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm font-bold text-slate-400 uppercase tracking-wider">我的板块</h2>
          <button
            className="text-primary hover:text-white transition-colors"
            onClick={() => {
              const name = window.prompt('新建板块名称');
              if (!name) return;
              const id = String(Date.now());
              setGroups((prev) => [...prev, { id, name, symbols: [] }]);
              setActiveGroupId(id);
            }}
          >
            <Plus size={18} />
          </button>
        </div>

        <div className="space-y-1">
          {groups.map((group) => (
            <button
              key={group.id}
              onClick={() => setActiveGroupId(group.id)}
              className={`w-full flex items-center justify-between px-4 py-3 rounded-xl transition-all ${activeGroupId === group.id ? 'bg-primary text-white shadow-lg shadow-primary/25' : 'bg-surface text-slate-400 hover:bg-slate-800 hover:text-white border border-slate-700/50 hover:border-slate-600'}`}
            >
              <div className="flex items-center gap-3">
                <Layers size={18} />
                <span className="font-semibold text-sm">{group.name}</span>
              </div>
              {activeGroupId === group.id && <div className="w-1.5 h-1.5 bg-white rounded-full"></div>}
            </button>
          ))}
        </div>

        <div className="mt-auto bg-surface/50 border border-slate-700/50 rounded-xl p-4">
          <h3 className="text-xs font-bold text-slate-400 mb-2">板块洞察</h3>
          <p className="text-xs text-slate-500 leading-relaxed">
            当前“{activeGroupConfig?.name}”包含 {activeGroupConfig?.symbols.length ?? 0} 支标的。最高动量评分：
            {stocks.length ? Math.max(...stocks.map((s) => s.score)).toFixed(1) : '--'}。
          </p>
        </div>
      </div>

      <div className="flex-1 flex flex-col bg-surface border border-slate-700 rounded-xl overflow-hidden shadow-sm">
        <div className="p-6 border-b border-slate-700 bg-slate-800/50 backdrop-blur-md flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="h-10 w-10 bg-gradient-to-br from-primary to-blue-600 rounded-lg flex items-center justify-center text-white shadow-lg shadow-primary/20">
              <Layers size={20} />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">{activeGroupConfig?.name ?? '未选择板块'}</h1>
              <div className="flex items-center gap-3 mt-1 text-xs text-slate-400">
                <span>{stocks.length} 支标的</span>
                <span className="w-1 h-1 bg-slate-600 rounded-full"></span>
                <span>更新于: {lastUpdated.toLocaleTimeString()}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button onClick={fetchGroupData} disabled={loading} className={`p-2 rounded-lg bg-slate-800 border border-slate-600 text-slate-300 hover:text-white hover:border-slate-500 transition-all ${loading ? 'animate-spin' : ''}`}>
              <RefreshCw size={16} />
            </button>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={14} />
              <input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                className="bg-slate-900 border border-slate-600 rounded-lg pl-9 pr-4 py-2 text-xs text-white focus:ring-1 focus:ring-primary outline-none w-48 transition-all"
                placeholder="搜索代码..."
              />
            </div>
            <button
              className="flex items-center gap-2 px-3 py-2 bg-primary text-white rounded-lg text-xs font-bold hover:bg-blue-600 transition-colors shadow-lg shadow-primary/20"
              onClick={() => {
                if (!activeGroupConfig) return;
                const symbol = window.prompt('输入代码（如 TSLA）')?.trim().toUpperCase();
                if (!symbol) return;
                setGroups((prev) => prev.map((g) => {
                  if (g.id !== activeGroupConfig.id) return g;
                  if (g.symbols.some((s) => s.symbol === symbol)) return g;
                  return {
                    ...g,
                    symbols: [...g.symbols, { symbol, name: symbol }],
                  };
                }));
              }}
            >
              <Plus size={14} /> 添加标的
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-x-auto relative">
          {loading && stocks.length === 0 ? (
            <div className="absolute inset-0 flex items-center justify-center z-10 bg-slate-900/50 backdrop-blur-sm">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
            </div>
          ) : null}

          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-900/50 border-b border-slate-700 text-xs font-bold text-slate-400 uppercase tracking-wider">
                <th className="px-6 py-4">代码 (Symbol)</th>
                <th className="px-6 py-4">名称 (Name)</th>
                <th className="px-6 py-4 text-right">价格 (Price)</th>
                <th className="px-6 py-4 text-right">涨跌幅 (Chg%)</th>
                <th className="px-6 py-4 text-center">趋势 (30D)</th>
                <th className="px-6 py-4 text-center">动量评分</th>
                <th className="px-6 py-4 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/50">
              {visibleStocks.map((stock) => {
                const isPositive = stock.changePercent >= 0;
                const colorClass = isPositive ? 'text-accent' : 'text-danger';
                const chartColor = isPositive ? '#10b981' : '#ef4444';

                return (
                  <tr key={stock.symbol} onClick={() => window.open(`https://finance.yahoo.com/quote/${stock.symbol}`, '_blank')} className="hover:bg-slate-800/50 transition-colors group cursor-pointer">
                    <td className="px-6 py-4">
                      <span className="font-bold text-white bg-slate-700/50 px-2 py-1 rounded border border-slate-600">{stock.symbol}</span>
                    </td>
                    <td className="px-6 py-4 text-sm font-medium text-slate-300">{stock.name}</td>
                    <td className="px-6 py-4 text-right font-mono text-white font-bold">${stock.price > 0 ? stock.price.toFixed(2) : '--'}</td>
                    <td className={`px-6 py-4 text-right font-mono font-bold ${colorClass}`}>
                      <div className="flex items-center justify-end gap-1">
                        {isPositive ? <ArrowUp size={14} /> : <ArrowDown size={14} />}
                        {Math.abs(stock.changePercent).toFixed(2)}%
                      </div>
                      <div className="text-[10px] opacity-70 mt-0.5">{stock.change > 0 ? '+' : ''}{stock.change.toFixed(2)}</div>
                    </td>
                    <td className="px-6 py-4 flex justify-center">
                      <div className="h-8 w-24">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={stock.trend}>
                            <Area type="monotone" dataKey="value" stroke={chartColor} fill={chartColor} fillOpacity={0.12} strokeWidth={2} />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-center">
                      <div className={`inline-flex items-center justify-center w-8 h-8 rounded-full font-bold text-xs ${stock.score >= 7 ? 'bg-accent/20 text-accent ring-1 ring-accent/50' : stock.score >= 5 ? 'bg-warning/20 text-warning ring-1 ring-warning/50' : 'bg-danger/20 text-danger ring-1 ring-danger/50'}`}>
                        {stock.score.toFixed(1)}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button className="p-2 hover:bg-slate-700 rounded-lg text-slate-400 hover:text-white transition-colors" onClick={(e) => {
                          e.stopPropagation();
                          const newName = window.prompt('修改名称', stock.name);
                          if (!newName || !activeGroupConfig) return;
                          setGroups((prev) => prev.map((g) => {
                            if (g.id !== activeGroupConfig.id) return g;
                            return {
                              ...g,
                              symbols: g.symbols.map((s) => s.symbol === stock.symbol ? { ...s, name: newName } : s),
                            };
                          }));
                        }}>
                          <Edit2 size={14} />
                        </button>
                        <button className="p-2 hover:bg-danger/20 rounded-lg text-slate-400 hover:text-danger transition-colors" onClick={(e) => {
                          e.stopPropagation();
                          if (!activeGroupConfig) return;
                          setGroups((prev) => prev.map((g) => g.id === activeGroupConfig.id ? { ...g, symbols: g.symbols.filter((s) => s.symbol !== stock.symbol) } : g));
                        }}>
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default Watchlist;
