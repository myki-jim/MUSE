import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Mail, RefreshCw, Send, ShieldCheck } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import StreamParagraph from '../components/StreamParagraph';
import { buildReportEmailHtml, generateDeepResearchReport } from '../services/reportAgent';
import { sendReportMail } from '../services/reportMail';
import { storage, STORAGE_KEYS } from '../services/storage';

interface ReportDraft {
  id: string;
  title: string;
  reportMarkdown: string;
  generatedAt: string;
}

const EMPTY_DRAFT: ReportDraft = {
  id: '',
  title: '',
  reportMarkdown: '',
  generatedAt: '',
};

const STREAM_MS = 700;
const makeId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

interface StreamLine {
  id: number;
  text: string;
}

const normalizeHistory = (rows: ReportDraft[]): ReportDraft[] =>
  rows
    .filter((r) => (r?.reportMarkdown || '').trim())
    .map((r, idx) => ({
      ...r,
      id: r.id || `${r.generatedAt || 'legacy'}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    }));

const Reports = () => {
  const [draft, setDraft] = useState<ReportDraft>(() => storage.get<ReportDraft>(STORAGE_KEYS.reportDraft, EMPTY_DRAFT));
  const [history, setHistory] = useState<ReportDraft[]>(() =>
    normalizeHistory(storage.get<ReportDraft[]>(STORAGE_KEYS.reportHistory, [])),
  );
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [statusText, setStatusText] = useState('等待手动触发生成');
  const [emailTo, setEmailTo] = useState(() => storage.get<string>('muse_report_email_to_v1', ''));
  const [activeId, setActiveId] = useState<string>(() => storage.get<ReportDraft>(STORAGE_KEYS.reportDraft, EMPTY_DRAFT).id || '');
  const [animating, setAnimating] = useState(false);
  const [progressLines, setProgressLines] = useState<string[]>([]);
  const [reasoningLines, setReasoningLines] = useState<StreamLine[]>([]);
  const [contentLines, setContentLines] = useState<StreamLine[]>([]);
  const [reasoningTail, setReasoningTail] = useState('');
  const [contentTail, setContentTail] = useState('');
  const seqRef = useRef(0);
  const reasoningCarryRef = useRef('');
  const contentCarryRef = useRef('');

  useEffect(() => {
    const normalized = normalizeHistory(storage.get<ReportDraft[]>(STORAGE_KEYS.reportHistory, []));
    storage.set(STORAGE_KEYS.reportHistory, normalized);
    setHistory(normalized);

    const current = storage.get<ReportDraft>(STORAGE_KEYS.reportDraft, EMPTY_DRAFT);
    if (current?.reportMarkdown?.trim()) {
      const withId = current.id
        ? current
        : {
            ...current,
            id: normalized.find((x) => x.generatedAt === current.generatedAt && x.title === current.title)?.id || makeId(),
          };
      setDraft(withId);
      setActiveId(withId.id);
      storage.set(STORAGE_KEYS.reportDraft, withId);
    }
  }, []);

  const generatedTime = useMemo(() => {
    if (!draft.generatedAt) return '--';
    return new Date(draft.generatedAt).toLocaleString();
  }, [draft.generatedAt]);

  const hasReport = Boolean(draft.reportMarkdown.trim());
  const visibleReasoning = useMemo(() => {
    const base = reasoningLines.slice(-10);
    if (reasoningTail.trim()) {
      return [...base.slice(-9), { id: -1, text: reasoningTail.trim() }];
    }
    return base;
  }, [reasoningLines, reasoningTail]);
  const visibleContent = useMemo(() => {
    const base = contentLines.slice(-10);
    if (contentTail.trim()) {
      return [...base.slice(-9), { id: -2, text: contentTail.trim() }];
    }
    return base;
  }, [contentLines, contentTail]);

  const appendChunk = (type: 'reasoning' | 'content', chunk: string) => {
    if (!chunk) return;
    const carryRef = type === 'reasoning' ? reasoningCarryRef : contentCarryRef;
    const setter = type === 'reasoning' ? setReasoningLines : setContentLines;
    const setTail = type === 'reasoning' ? setReasoningTail : setContentTail;

    const merged = `${carryRef.current}${chunk}`;
    const parts = merged.split(/\r?\n/);
    const tail = parts.pop() || '';
    carryRef.current = tail;
    setTail(tail);

    const completed = parts.map((s) => s.trim()).filter(Boolean);
    if (!completed.length) return;
    setter((prev) => {
      const next = [...prev];
      for (const line of completed) {
        seqRef.current += 1;
        next.push({ id: seqRef.current, text: line });
      }
      return next.slice(-200);
    });
  };

  const flushCarries = () => {
    if (reasoningCarryRef.current.trim()) {
      seqRef.current += 1;
      setReasoningLines((prev) => [...prev, { id: seqRef.current, text: reasoningCarryRef.current.trim() }].slice(-200));
    }
    if (contentCarryRef.current.trim()) {
      seqRef.current += 1;
      setContentLines((prev) => [...prev, { id: seqRef.current, text: contentCarryRef.current.trim() }].slice(-200));
    }
    reasoningCarryRef.current = '';
    contentCarryRef.current = '';
    setReasoningTail('');
    setContentTail('');
  };

  const handleGenerate = async () => {
    setIsGenerating(true);
    setAnimating(false);
    setProgressLines(['已启动深度报告任务...']);
    setReasoningLines([]);
    setContentLines([]);
    setReasoningTail('');
    setContentTail('');
    reasoningCarryRef.current = '';
    contentCarryRef.current = '';
    setStatusText('正在读取实时持仓、行情、新闻与政治线索...');
    try {
      const report = await generateDeepResearchReport({
        onProgress: (text) => setProgressLines((prev) => [...prev, text]),
        onReasoningChunk: (chunk) => appendChunk('reasoning', chunk),
        onContentChunk: (chunk) => appendChunk('content', chunk),
      });
      flushCarries();
      const nextDraft = {
        id: makeId(),
        title: report.title,
        reportMarkdown: report.reportMarkdown,
        generatedAt: report.generatedAt,
      };

      setDraft(nextDraft);
      setActiveId(nextDraft.id);
      storage.set(STORAGE_KEYS.reportDraft, nextDraft);
      setHistory((prev) => {
        const next = [nextDraft, ...prev].slice(0, 50);
        storage.set(STORAGE_KEYS.reportHistory, next);
        return next;
      });
      setAnimating(true);
      window.setTimeout(() => setAnimating(false), STREAM_MS + 120);
      setStatusText(`深度投研报告已生成 · ${new Date(report.generatedAt).toLocaleTimeString()}`);
    } catch (error) {
      setStatusText(`生成失败：${error instanceof Error ? error.message : '未知错误'}`);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSendMail = async () => {
    const to = emailTo.trim();
    if (!to) {
      setStatusText('请先输入收件邮箱');
      return;
    }
    if (!hasReport) {
      setStatusText('请先生成深度投研报告');
      return;
    }

    setIsSending(true);
    setStatusText('正在发送 HTML 邮件...');
    try {
      const html = buildReportEmailHtml(draft.title || '深度投研报告', draft.reportMarkdown, draft.generatedAt || new Date().toISOString());
      await sendReportMail({
        to,
        subject: draft.title || '深度投研报告',
        html,
      });
      storage.set('muse_report_email_to_v1', to);
      setStatusText(`邮件已发送至 ${to}`);
    } catch (error) {
      setStatusText(`发送失败：${error instanceof Error ? error.message : '未知错误'}`);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="flex h-[calc(100vh-100px)] overflow-hidden">
      <aside className="w-96 border-r border-slate-700 bg-surface flex flex-col h-full overflow-y-auto">
        <div className="p-6 space-y-6">
          <div>
            <h1 className="text-xl font-bold text-white mb-1">深度投研报告 Agent</h1>
            <p className="text-xs text-slate-500">仅手动触发，结合新闻、政治与实时持仓，输出深度报告并支持 HTML 邮件发送。</p>
          </div>

          <div className="rounded-lg border border-slate-700 bg-slate-900/50 p-4 space-y-2">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">状态</div>
            <div className="text-sm text-slate-200">{statusText}</div>
            <div className="text-xs text-slate-500">最近生成时间：{generatedTime}</div>
          </div>

          <div className="rounded-lg border border-slate-700 bg-slate-900/50 p-4 space-y-3">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">发邮箱（SMTP）</div>
            <label className="text-xs text-slate-400 block">收件人</label>
            <input
              type="email"
              value={emailTo}
              onChange={(e) => setEmailTo(e.target.value)}
              placeholder="例如：you@example.com"
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-primary"
            />
            <button
              onClick={handleSendMail}
              disabled={isSending || isGenerating}
              className="w-full bg-accent hover:bg-emerald-500 disabled:opacity-60 text-white font-bold py-2.5 rounded-lg transition-all flex items-center justify-center gap-2"
            >
              {isSending ? <RefreshCw size={14} className="animate-spin" /> : <Send size={14} />}
              发送深度报告邮件
            </button>
          </div>

          <div className="rounded-lg border border-slate-700 bg-slate-900/50 p-4 text-xs text-slate-400 space-y-1">
            <div className="flex items-center gap-2 text-slate-300 font-semibold">
              <ShieldCheck size={14} className="text-primary" />
              报告深度模板
            </div>
            <div>1. 执行摘要</div>
            <div>2. 组合全景与仓位合理性评估</div>
            <div>3. 持仓逐项诊断（现价/涨跌/30日）</div>
            <div>4. 宏观与政治/地缘风险映射</div>
            <div>5. 新闻驱动因子与原文引用</div>
            <div>6. 再平衡与风控执行清单</div>
            <div>7. 未来一周观察清单</div>
          </div>

          <div className="rounded-lg border border-slate-700 bg-slate-900/50 p-4">
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-slate-500 mb-3">
              <FileText size={12} />
              已生成报告（本地）
            </div>
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {history.length === 0 ? (
                <div className="text-xs text-slate-500">暂无历史报告</div>
              ) : (
                history.map((item, idx) => (
                  <button
                    key={`${item.id}-${idx}`}
                    onClick={() => {
                      const selected = { ...item };
                      setDraft(selected);
                      setActiveId(item.id);
                      storage.set(STORAGE_KEYS.reportDraft, selected);
                      setAnimating(true);
                      window.setTimeout(() => setAnimating(false), STREAM_MS + 120);
                    }}
                    className={`w-full text-left px-3 py-2 rounded-lg border transition-all ${
                      activeId === item.id
                        ? 'bg-primary/20 border-primary/40 text-white'
                        : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    <div className="text-xs font-semibold truncate">{item.title || '深度投研报告'}</div>
                    <div className="text-[10px] text-slate-500 mt-1">{new Date(item.generatedAt).toLocaleString()}</div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="mt-auto p-6 border-t border-slate-700 bg-slate-900">
          <button
            onClick={handleGenerate}
            disabled={isGenerating || isSending}
            className="w-full bg-primary hover:bg-blue-600 disabled:opacity-60 text-white font-bold py-3 rounded-lg transition-all shadow-lg shadow-primary/30 flex items-center justify-center gap-2"
          >
            {isGenerating ? <RefreshCw size={14} className="animate-spin" /> : <Mail size={14} />}
            手动生成深度投研报告
          </button>
        </div>
      </aside>

      <section className="flex-1 bg-slate-950 p-8 overflow-y-auto">
        <div className="max-w-5xl mx-auto">
          <div className="mb-4 flex items-center gap-2">
            <span className="bg-primary/20 text-primary text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wider">REPORT PREVIEW</span>
            <span className="text-xs text-slate-500">{hasReport ? '已生成，可发送' : '尚未生成'}</span>
          </div>

          <div className="bg-surface shadow-2xl rounded-xl min-h-[900px] p-10 border border-slate-700">
            {isGenerating ? (
              <div className="space-y-4">
                <h2 className="text-white text-lg font-bold">正在生成新报告</h2>
                <p className="text-xs text-slate-500">旧报告已隐藏，以下为实时流（窗口固定显示10行，向上滚动）：</p>
                <div className="rounded-lg border border-slate-700 bg-slate-900/60 p-4 min-h-[300px]">
                  <div className="space-y-2">
                    {progressLines.map((line, idx) => (
                      <div key={`${idx}-${line}`} className="text-sm text-slate-300">
                        <StreamParagraph text={`[${idx + 1}] ${line}`} isStreaming={false} className="m-0" />
                      </div>
                    ))}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-700 bg-slate-900/60 p-4 min-h-[220px]">
                  <div className="text-xs text-slate-500 mb-3">AI 思考过程（最近10行）</div>
                  {visibleReasoning.length === 0 ? (
                    <div className="text-xs text-slate-500">暂无思考输出...</div>
                  ) : (
                    <div className="space-y-2">
                      {visibleReasoning.map((line) => (
                        <div key={line.id} className="text-xs text-slate-300 leading-relaxed">
                          <StreamParagraph text={line.text} isStreaming={line.id < 0} className="m-0" />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div className="rounded-lg border border-slate-700 bg-slate-900/60 p-4 min-h-[220px]">
                  <div className="text-xs text-slate-500 mb-3">正文生成流（最近10行）</div>
                  {visibleContent.length === 0 ? (
                    <div className="text-xs text-slate-500">正文尚在生成...</div>
                  ) : (
                    <div className="space-y-2">
                      {visibleContent.map((line) => (
                        <div key={line.id} className="text-xs text-slate-300 leading-relaxed">
                          <StreamParagraph text={line.text} isStreaming={line.id < 0} className="m-0" />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : !hasReport ? (
              <div className="h-[700px] flex items-center justify-center text-slate-500 text-sm">
                点击左侧“手动生成深度投研报告”后在此展示
              </div>
            ) : (
              <article className="md-content">
                <h1 className="text-white">{draft.title || '深度投研报告'}</h1>
                <p className="text-xs text-slate-500">生成时间：{generatedTime}</p>
                {animating ? (
                  <div className="text-sm leading-relaxed text-slate-300 whitespace-pre-wrap">
                    <StreamParagraph text={draft.reportMarkdown} isStreaming={false} className="m-0 whitespace-pre-wrap" />
                  </div>
                ) : (
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{draft.reportMarkdown}</ReactMarkdown>
                )}
              </article>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};

export default Reports;
