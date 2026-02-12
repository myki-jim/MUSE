import React, { useEffect, useMemo, useState } from 'react';
import { Filter, AlertTriangle, CheckCircle, TrendingUp, AlertOctagon, RefreshCw } from 'lucide-react';
import { fetchQuotes } from '../services/finnhub';
import { storage, STORAGE_KEYS } from '../services/storage';

interface HoldingConfig {
  symbol: string;
  name: string;
  shares: number;
  avgCost: number;
}

interface LiveAlert {
  id: string;
  symbol: string;
  level: 'critical' | 'warning' | 'info';
  title: string;
  detail: string;
  dp: number;
  exposure: number;
  varEstimate: number;
  ts: string;
}

const defaultHoldings: HoldingConfig[] = [
  { symbol: 'NVDA', name: 'NVIDIA Corp.', shares: 150, avgCost: 420.5 },
  { symbol: 'MSFT', name: 'Microsoft Corp.', shares: 200, avgCost: 310.2 },
  { symbol: 'AAPL', name: 'Apple Inc.', shares: 350, avgCost: 165.0 },
  { symbol: 'TSM', name: 'Taiwan Semiconductor', shares: 500, avgCost: 110.0 },
  { symbol: 'AMD', name: 'Advanced Micro Devices', shares: 400, avgCost: 95.5 },
  { symbol: 'INTC', name: 'Intel Corp.', shares: 1000, avgCost: 45.2 },
];

const Alerts = () => {
  const [loading, setLoading] = useState(true);
  const [alerts, setAlerts] = useState<LiveAlert[]>([]);
  const [filter, setFilter] = useState<'all' | 'critical' | 'warning'>('all');
  const [totalExposure, setTotalExposure] = useState(0);

  const loadAlerts = async () => {
    setLoading(true);
    const holdings = storage.get<HoldingConfig[]>(STORAGE_KEYS.holdings, defaultHoldings);
    const quotes = await fetchQuotes(holdings.map((h) => h.symbol), 70);

    const holdingsWithQuote = holdings.map((h) => {
      const q = quotes[h.symbol];
      const price = q?.c ?? h.avgCost;
      const dp = q?.dp ?? 0;
      return { ...h, price, dp, value: price * h.shares };
    });

    const totalValue = holdingsWithQuote.reduce((sum, h) => sum + h.value, 0);
    setTotalExposure(totalValue);

    const generated = holdingsWithQuote
      .map((h) => {
        const exposure = totalValue > 0 ? (h.value / totalValue) * 100 : 0;
        const varEstimate = Math.abs(h.dp) / 100 * h.value;
        const level: LiveAlert['level'] = Math.abs(h.dp) >= 4.5 ? 'critical' : Math.abs(h.dp) >= 2.5 ? 'warning' : 'info';

        return {
          id: `${h.symbol}-${Date.now()}`,
          symbol: h.symbol,
          level,
          title: `${h.symbol} ${level === 'critical' ? '异常波动' : level === 'warning' ? '波动预警' : '状态更新'}`,
          detail: `当前日内涨跌幅 ${h.dp.toFixed(2)}%，持仓占比 ${exposure.toFixed(1)}%，估算 VaR $${varEstimate.toLocaleString(undefined, { maximumFractionDigits: 0 })}。`,
          dp: h.dp,
          exposure,
          varEstimate,
          ts: new Date().toLocaleTimeString(),
        };
      })
      .sort((a, b) => Math.abs(b.dp) - Math.abs(a.dp));

    setAlerts(generated);
    setLoading(false);
  };

  useEffect(() => {
    loadAlerts();
  }, []);

  const activeAlerts = useMemo(() => {
    if (filter === 'all') return alerts;
    return alerts.filter((a) => a.level === filter);
  }, [alerts, filter]);

  const criticalCount = alerts.filter((a) => a.level === 'critical').length;
  const warningCount = alerts.filter((a) => a.level === 'warning').length;
  const totalCount = alerts.length;

  return (
    <div className="grid grid-cols-12 gap-6 max-w-[1440px] mx-auto">
      <aside className="col-span-12 lg:col-span-3 xl:col-span-2 flex flex-col gap-6">
        <div className="bg-surface rounded-xl p-5 border border-slate-700 shadow-sm">
          <div className="mb-6">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-400 mb-4 flex items-center gap-2">
              <Filter size={16} /> 风险筛选
            </h2>
            <div className="space-y-1">
              <button onClick={() => setFilter('all')} className={`w-full flex items-center justify-between px-3 py-2 rounded-lg font-semibold text-sm ${filter === 'all' ? 'bg-primary/10 text-primary' : 'hover:bg-slate-800 text-slate-400'}`}>
                <span className="flex items-center gap-3">全部预警</span>
                <span className="bg-primary text-white text-[10px] px-1.5 py-0.5 rounded-full">{totalCount}</span>
              </button>
              <button onClick={() => setFilter('critical')} className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-colors text-sm ${filter === 'critical' ? 'bg-danger/15 text-danger' : 'hover:bg-slate-800 text-slate-400'}`}>
                <AlertOctagon size={18} className="text-danger" /> 严重 (Critical)
              </button>
              <button onClick={() => setFilter('warning')} className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-colors text-sm ${filter === 'warning' ? 'bg-warning/15 text-warning' : 'hover:bg-slate-800 text-slate-400'}`}>
                <AlertTriangle size={18} className="text-warning" /> 警告 (Warning)
              </button>
            </div>
          </div>
          <button onClick={loadAlerts} className="w-full mt-4 py-2.5 bg-primary text-white rounded-lg font-bold text-sm shadow-lg shadow-primary/20 hover:bg-blue-600 transition-colors flex items-center justify-center gap-2">
            {loading ? <RefreshCw size={14} className="animate-spin" /> : null}
            刷新实时预警
          </button>
        </div>
      </aside>

      <div className="col-span-12 lg:col-span-9 xl:col-span-10 flex flex-col gap-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-surface p-6 rounded-xl border border-slate-700">
            <div className="flex items-center justify-between mb-2">
              <p className="text-slate-400 text-sm font-medium">活跃预警总数</p>
              <TrendingUp className="text-primary" size={20} />
            </div>
            <p className="text-3xl font-bold text-white">{totalCount}</p>
            <p className="text-slate-500 text-sm font-semibold mt-2">实时计算</p>
          </div>
          <div className="bg-surface p-6 rounded-xl border border-danger/30 ring-1 ring-danger/20">
            <div className="flex items-center justify-between mb-2">
              <p className="text-slate-400 text-sm font-medium">高风险预警</p>
              <AlertTriangle className="text-danger" size={20} />
            </div>
            <p className="text-3xl font-bold text-white">{criticalCount}</p>
            <p className="text-danger text-sm font-semibold mt-2">波动阈值: |dp| ≥ 4.5%</p>
          </div>
          <div className="bg-surface p-6 rounded-xl border border-slate-700">
            <div className="flex items-center justify-between mb-2">
              <p className="text-slate-400 text-sm font-medium">系统状态</p>
              <CheckCircle className="text-accent" size={20} />
            </div>
            <p className="text-3xl font-bold text-white">正常 (Optimal)</p>
            <p className="text-slate-500 text-sm font-semibold mt-2">组合估值 ${totalExposure.toLocaleString(undefined, { maximumFractionDigits: 0 })}</p>
          </div>
        </div>

        <div className="space-y-4">
          <h2 className="text-xl font-bold text-white flex items-center gap-2 px-2">
            <AlertOctagon className="text-danger" /> 实时风险列表
          </h2>

          {activeAlerts.map((a) => {
            const isCritical = a.level === 'critical';
            const isWarning = a.level === 'warning';
            const boxClass = isCritical
              ? 'bg-gradient-to-r from-red-900/80 to-red-950/80 border-l-4 border-danger shadow-lg'
              : isWarning
                ? 'bg-surface border-l-4 border-warning shadow-sm border-t border-r border-b border-slate-700'
                : 'bg-surface border-l-4 border-primary shadow-sm border-t border-r border-b border-slate-700';

            return (
              <div key={a.id} className={`relative overflow-hidden rounded-xl p-6 ${boxClass}`}>
                <div className="relative z-10 flex flex-col md:flex-row gap-6 justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-widest ${isCritical ? 'bg-white/10 text-white border border-white/20' : isWarning ? 'bg-warning/20 text-warning' : 'bg-primary/10 text-primary'}`}>
                        {a.level}
                      </span>
                      <span className="text-white/60 text-xs font-medium">{a.symbol} • {a.ts}</span>
                    </div>
                    <h3 className="text-2xl font-bold text-white mb-2">{a.title}</h3>
                    <p className="text-slate-200/90 text-sm max-w-2xl leading-relaxed">{a.detail}</p>
                    <div className="mt-6 grid grid-cols-2 md:grid-cols-4 gap-6">
                      <div>
                        <p className="text-slate-400 text-[10px] uppercase font-bold tracking-wider mb-1">日内涨跌幅</p>
                        <p className="text-xl font-bold text-white">{a.dp.toFixed(2)}%</p>
                      </div>
                      <div>
                        <p className="text-slate-400 text-[10px] uppercase font-bold tracking-wider mb-1">风险敞口</p>
                        <p className="text-xl font-bold text-white">{a.exposure.toFixed(1)}%</p>
                      </div>
                      <div>
                        <p className="text-slate-400 text-[10px] uppercase font-bold tracking-wider mb-1">风险价值 (VaR)</p>
                        <p className="text-xl font-bold text-white">${a.varEstimate.toLocaleString(undefined, { maximumFractionDigits: 0 })}</p>
                      </div>
                      <div>
                        <p className="text-slate-400 text-[10px] uppercase font-bold tracking-wider mb-1">预警等级</p>
                        <p className="text-xl font-bold text-white uppercase">{a.level}</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}

          {!activeAlerts.length ? (
            <div className="bg-surface rounded-xl p-8 border border-slate-700 text-center text-slate-400">
              当前筛选条件下暂无预警。
            </div>
          ) : null}

          <div className="text-xs text-slate-500 px-2">说明：该页预警基于实时行情变化率（dp）与持仓权重动态生成。</div>
          <div className="text-xs text-slate-500 px-2">Warning 数量：{warningCount}</div>
        </div>
      </div>
    </div>
  );
};

export default Alerts;
