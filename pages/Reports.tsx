import React, { useEffect, useMemo, useState } from 'react';
import { Layers, Database, Save, Shield, BarChart2, RefreshCw } from 'lucide-react';
import { fetchGeneralNews, fetchQuotes } from '../services/finnhub';
import { storage, STORAGE_KEYS } from '../services/storage';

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

const Reports = () => {
  const [loading, setLoading] = useState(true);
  const [headline, setHeadline] = useState('');
  const [expectedReturn, setExpectedReturn] = useState(0);
  const [confidence, setConfidence] = useState(0);
  const [modelTag, setModelTag] = useState('MUSE-v4-Live');
  const [summary, setSummary] = useState('');

  const todayLabel = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  }, []);

  const load = async () => {
    setLoading(true);
    const holdings = storage.get<HoldingConfig[]>(STORAGE_KEYS.holdings, defaultHoldings);
    const symbols = Array.from(new Set([...holdings.map((h) => h.symbol), 'SPY', 'QQQ']));
    const quotes = await fetchQuotes(symbols, 70);
    const news = await fetchGeneralNews(5);

    const weighted = holdings.map((h) => {
      const q = quotes[h.symbol];
      const price = q?.c ?? h.avgCost;
      const value = price * h.shares;
      return { ...h, value, dp: q?.dp ?? 0 };
    });

    const totalValue = weighted.reduce((s, h) => s + h.value, 0);
    const portfolioDp = totalValue > 0 ? weighted.reduce((s, h) => s + h.dp * (h.value / totalValue), 0) : 0;
    const benchmark = quotes.SPY?.dp ?? 0;
    const alpha = portfolioDp - benchmark;

    const volatility = weighted.length ? weighted.reduce((s, h) => s + Math.abs(h.dp), 0) / weighted.length : 0;
    const conf = Math.max(40, Math.min(95, 92 - volatility * 6));

    setExpectedReturn(Number((alpha * 12).toFixed(1)));
    setConfidence(Number(conf.toFixed(0)));
    setModelTag(`MUSE-v4-Live-${new Date().toISOString().slice(0, 10)}`);

    const topUp = [...weighted].sort((a, b) => b.dp - a.dp)[0];
    const topDown = [...weighted].sort((a, b) => a.dp - b.dp)[0];
    const headlineText = news[0]?.headline || '暂无最新市场头条';
    setHeadline(headlineText);

    setSummary(
      `本报告基于实时行情生成。当前组合相对 SPY 的当日 Alpha 为 ${alpha.toFixed(2)}%。` +
      `${topUp ? `强势标的是 ${topUp.symbol}（${topUp.dp.toFixed(2)}%）。` : ''}` +
      `${topDown ? `弱势标的是 ${topDown.symbol}（${topDown.dp.toFixed(2)}%）。` : ''}`,
    );

    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="flex h-[calc(100vh-100px)] overflow-hidden">
      <aside className="w-80 border-r border-slate-700 bg-surface flex flex-col h-full overflow-y-auto">
        <div className="p-6 space-y-8">
          <div>
            <h1 className="text-xl font-bold text-white mb-1">报告配置</h1>
            <p className="text-xs text-slate-500">配置 AI 模块及输出格式（实时数据）</p>
          </div>

          <section className="space-y-4">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Layers className="text-primary" size={18} /> 报告深度
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <button className="px-3 py-2 text-xs font-semibold rounded-lg bg-primary text-white border border-primary shadow-sm shadow-primary/20">标准 (Standard)</button>
              <button className="px-3 py-2 text-xs font-semibold rounded-lg bg-slate-800 text-slate-400 border border-slate-600 hover:border-primary transition-all">深度 (Deep)</button>
            </div>
          </section>

          <section className="space-y-4">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Database className="text-primary" size={18} /> 智能模块
            </h3>
            <div className="space-y-2">
              {['宏观经济', '技术指标', '市场情绪', '资产相关性'].map((item, idx) => (
                <div key={idx} className="flex items-center justify-between p-3 rounded-lg bg-slate-800 border border-slate-700">
                  <span className="text-xs font-medium text-slate-300">{item}</span>
                  <input type="checkbox" defaultChecked className="w-4 h-4 rounded border-slate-600 text-primary bg-slate-700 focus:ring-primary" />
                </div>
              ))}
            </div>
          </section>
        </div>
        <div className="mt-auto p-6 border-t border-slate-700 bg-slate-900 flex gap-2">
          <button onClick={load} className="w-full bg-primary hover:bg-blue-600 text-white font-bold py-3 rounded-lg transition-all shadow-lg shadow-primary/30 flex items-center justify-center gap-2">
            {loading ? <RefreshCw size={14} className="animate-spin" /> : null}
            重新生成报告
          </button>
        </div>
      </aside>

      <section className="flex-1 bg-slate-950 p-8 overflow-y-auto relative">
        <div className="max-w-4xl mx-auto space-y-6">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <span className="bg-primary/20 text-primary text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wider">草稿预览</span>
              <span className="text-xs text-slate-500 italic">{loading ? '同步实时数据中...' : '实时数据已更新'}</span>
            </div>
            <div className="flex gap-2">
              <button className="flex items-center gap-2 px-3 py-1.5 bg-slate-800 text-xs font-semibold rounded border border-slate-600 text-slate-300 hover:text-white">
                <Save size={14} /> 保存模板
              </button>
            </div>
          </div>

          <div className="bg-surface shadow-2xl rounded-xl min-h-[1000px] p-12 border border-slate-700 relative">
            <div className="border-b-2 border-primary pb-8 mb-8 flex justify-between items-start">
              <div>
                <h2 className="text-3xl font-black tracking-tight text-white uppercase">实时市场 Alpha 报告</h2>
                <p className="text-primary font-semibold tracking-widest text-sm mt-1">MUSE ENGINE 智能简报</p>
                <div className="mt-4 flex gap-6 text-[10px] text-slate-400 font-medium">
                  <div>日期: <span className="text-slate-200">{todayLabel}</span></div>
                  <div>代理: <span className="text-slate-200">{modelTag}</span></div>
                  <div>密级: <span className="text-slate-200">演示环境</span></div>
                </div>
              </div>
              <div className="h-16 w-16 bg-primary/10 flex items-center justify-center rounded-xl border border-primary/20">
                <Shield className="text-primary" size={32} />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-8 mb-10">
              <div className="col-span-2 space-y-4">
                <h4 className="text-xs font-bold text-primary uppercase tracking-widest">执行摘要</h4>
                <p className="text-sm leading-relaxed text-slate-400">{summary}</p>
                <p className="text-xs text-slate-500">市场头条：{headline}</p>
              </div>
              <div className="bg-slate-900/50 p-4 rounded-lg border border-slate-700">
                <h4 className="text-[10px] font-bold text-slate-500 uppercase mb-3">核心预测</h4>
                <div className={`text-2xl font-bold ${expectedReturn >= 0 ? 'text-accent' : 'text-danger'}`}>{expectedReturn >= 0 ? '+' : ''}{expectedReturn}%</div>
                <div className="text-[10px] text-slate-500">预测收益率 (90天)</div>
                <div className="mt-4 h-1 w-full bg-slate-700 rounded-full overflow-hidden">
                  <div className="h-full bg-primary" style={{ width: `${confidence}%` }}></div>
                </div>
                <div className="mt-1 text-[9px] text-slate-500">置信度: {confidence}%</div>
              </div>
            </div>

            <div className="space-y-8">
              <div>
                <h4 className="text-xs font-bold text-primary uppercase tracking-widest mb-4">技术面拆解</h4>
                <div className="grid grid-cols-2 gap-4">
                  <div className="h-48 rounded-lg bg-slate-900 border border-slate-700 flex flex-col items-center justify-center relative overflow-hidden">
                    <div className="absolute inset-0 opacity-20 bg-gradient-to-t from-primary to-transparent" style={{ clipPath: 'polygon(0 80%, 10% 70%, 20% 85%, 30% 60%, 40% 65%, 50% 40%, 60% 50%, 70% 20%, 80% 30%, 90% 10%, 100% 15%, 100% 100%, 0% 100%)' }}></div>
                    <span className="text-xs font-bold text-slate-400">动量与波动关系</span>
                  </div>
                  <div className="h-48 rounded-lg bg-slate-900 border border-slate-700 flex flex-col items-center justify-center">
                    <BarChart2 className="text-slate-600 mb-2" size={32} />
                    <span className="text-xs font-bold text-slate-400">持仓风险贡献分解</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-20 pt-8 border-t border-slate-700 flex justify-between text-[10px] text-slate-500">
              <span>© {new Date().getFullYear()} MUSE ENGINE SYSTEMS</span>
              <span>LIVE REPORT</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

export default Reports;
