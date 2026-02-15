import { fetchQuotes } from './finnhub';
import { storage, STORAGE_KEYS } from './storage';

interface HoldingConfig {
  symbol: string;
  name: string;
  shares: number;
  avgCost: number;
  purchaseDate?: string;
  targetWeight?: number;
  note?: string;
}

export interface StrategyRow {
  symbol: string;
  current: number;
  target: number;
  action: string;
  rationale?: string;
}

export interface OperationLog {
  id: string;
  createdAt: number;
  mode: 'single' | 'all';
  source: string;
  operatorEmail: string;
  warningsAccepted: boolean;
  rows: StrategyRow[];
  changes: Array<{
    symbol: string;
    action: string;
    beforeShares: number;
    afterShares: number;
    targetWeight: number;
    priceUsed: number;
  }>;
  skipped: Array<{
    symbol: string;
    reason: string;
  }>;
}

const makeId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const clampWeight = (n: number) => Math.max(0, Math.min(100, n));

export const getOperationLogs = () =>
  storage.get<OperationLog[]>(STORAGE_KEYS.strategyOpsLogs, []).sort((a, b) => b.createdAt - a.createdAt);

export const appendOperationLog = (log: OperationLog) => {
  const all = getOperationLogs();
  storage.set(STORAGE_KEYS.strategyOpsLogs, [log, ...all].slice(0, 500));
};

export const executeStrategyRows = async (rows: StrategyRow[]) => {
  const validRows = rows.filter((r) => r?.symbol && Number.isFinite(r.target));
  if (!validRows.length) {
    return { changes: [], skipped: [{ symbol: 'N/A', reason: '无可执行策略' }] };
  }

  const holdings = storage.get<HoldingConfig[]>(STORAGE_KEYS.holdings, []);
  if (!holdings.length) {
    return { changes: [], skipped: validRows.map((r) => ({ symbol: r.symbol, reason: '当前无持仓' })) };
  }

  const symbols = [...new Set([...holdings.map((h) => h.symbol.toUpperCase()), ...validRows.map((r) => r.symbol.toUpperCase())])];
  const quotes = await fetchQuotes(symbols, 50);

  const totalValue = holdings.reduce((sum, h) => {
    const price = quotes[h.symbol.toUpperCase()]?.c ?? h.avgCost;
    return sum + Math.max(0, price) * h.shares;
  }, 0);

  const map = new Map<string, HoldingConfig>();
  for (const h of holdings) {
    map.set(h.symbol.toUpperCase(), { ...h, symbol: h.symbol.toUpperCase() });
  }

  const changes: OperationLog['changes'] = [];
  const skipped: OperationLog['skipped'] = [];

  for (const row of validRows) {
    const symbol = row.symbol.toUpperCase();
    const action = row.action || '观察';
    if (action.includes('观察')) {
      skipped.push({ symbol, reason: '策略动作为观察，未执行' });
      continue;
    }

    const existing = map.get(symbol);
    const price = quotes[symbol]?.c ?? existing?.avgCost ?? 0;
    if (!price || price <= 0) {
      skipped.push({ symbol, reason: '缺少有效价格，无法执行' });
      continue;
    }

    const targetWeight = clampWeight(Number(row.target));
    const targetValue = totalValue * (targetWeight / 100);
    const targetShares = Math.max(0, Math.round(targetValue / price));

    if (existing) {
      const beforeShares = existing.shares;
      existing.shares = targetShares;
      existing.targetWeight = targetWeight;
      existing.note = row.rationale || existing.note || '';
      if (targetShares === 0) {
        map.delete(symbol);
      } else {
        map.set(symbol, existing);
      }
      changes.push({
        symbol,
        action,
        beforeShares,
        afterShares: targetShares,
        targetWeight,
        priceUsed: Number(price.toFixed(4)),
      });
    } else if (targetShares > 0) {
      map.set(symbol, {
        symbol,
        name: symbol,
        shares: targetShares,
        avgCost: Number(price.toFixed(4)),
        purchaseDate: new Date().toISOString().slice(0, 10),
        targetWeight,
        note: row.rationale || 'AI 策略执行新增',
      });
      changes.push({
        symbol,
        action,
        beforeShares: 0,
        afterShares: targetShares,
        targetWeight,
        priceUsed: Number(price.toFixed(4)),
      });
    } else {
      skipped.push({ symbol, reason: '目标仓位导致目标股数为0，且原本不存在' });
    }
  }

  storage.set(STORAGE_KEYS.holdings, Array.from(map.values()));
  return { changes, skipped };
};
