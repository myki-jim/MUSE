import React, { useMemo, useState } from 'react';
import { FileWarning, Trash2 } from 'lucide-react';
import { getOperationLogs } from '../services/strategyExecution';
import { STORAGE_KEYS } from '../services/storage';

const OperationLogs = () => {
  const [tick, setTick] = useState(0);
  const logs = useMemo(() => getOperationLogs(), [tick]);

  return (
    <div className="space-y-4 max-w-[1400px] mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-white">策略执行日志（实验）</h1>
          <p className="text-xs text-slate-500 mt-1">仅记录前端本地模拟执行，刷新后仍保留在浏览器本地。</p>
        </div>
        <button
          className="px-3 py-2 rounded border border-slate-700 text-slate-300 text-xs hover:bg-slate-800 flex items-center gap-2"
          onClick={() => {
            localStorage.removeItem(STORAGE_KEYS.strategyOpsLogs);
            setTick((v) => v + 1);
          }}
        >
          <Trash2 size={14} /> 清空日志
        </button>
      </div>

      {logs.length === 0 ? (
        <div className="rounded-xl border border-slate-700 bg-surface p-6 text-slate-500 text-sm">
          暂无执行日志。
        </div>
      ) : (
        <div className="space-y-3">
          {logs.map((log) => (
            <div key={log.id} className="rounded-xl border border-slate-700 bg-surface p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm text-white font-semibold flex items-center gap-2">
                  <FileWarning size={14} className="text-warning" />
                  {log.mode === 'all' ? '全部策略执行' : '单条策略执行'}
                </div>
                <div className="text-xs text-slate-500">{new Date(log.createdAt).toLocaleString()}</div>
              </div>
              <div className="mt-2 text-xs text-slate-400">
                邮箱：{log.operatorEmail} · 变更 {log.changes.length} · 跳过 {log.skipped.length}
              </div>

              <div className="mt-3 grid grid-cols-1 xl:grid-cols-2 gap-3">
                <div className="rounded-lg border border-slate-700 bg-slate-900/50 p-3">
                  <div className="text-[11px] text-slate-500 mb-2">变更明细</div>
                  <div className="space-y-1 text-xs">
                    {log.changes.length === 0 ? <div className="text-slate-500">无</div> : null}
                    {log.changes.map((c, idx) => (
                      <div key={`${c.symbol}-${idx}`} className="text-slate-300">
                        {c.symbol} · {c.beforeShares} → {c.afterShares} 股 · 目标 {c.targetWeight.toFixed(1)}%
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-700 bg-slate-900/50 p-3">
                  <div className="text-[11px] text-slate-500 mb-2">跳过项</div>
                  <div className="space-y-1 text-xs">
                    {log.skipped.length === 0 ? <div className="text-slate-500">无</div> : null}
                    {log.skipped.map((s, idx) => (
                      <div key={`${s.symbol}-${idx}`} className="text-slate-400">
                        {s.symbol} · {s.reason}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default OperationLogs;
