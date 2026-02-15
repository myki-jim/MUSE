import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  MessageSquare,
  Share,
  Download,
  Send,
  Paperclip,
  Info,
  Bot,
  TrendingUp,
  RefreshCw,
  Trash2,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import StreamParagraph from '../components/StreamParagraph';
import { fetchDailyCloseSeries, fetchQuotes } from '../services/finnhub';
import { storage, STORAGE_KEYS } from '../services/storage';
import { chatWithSiliconFlow, isAiConfigured, streamChatWithSiliconFlow } from '../services/ai';
import { getRelevantCachedNews, syncNewsCache } from '../services/newsCache';
import { sendReportMail } from '../services/reportMail';
import { appendOperationLog, executeStrategyRows, StrategyRow } from '../services/strategyExecution';

interface HoldingConfig {
  symbol: string;
  name: string;
  shares: number;
  avgCost: number;
}

interface Msg {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  reasoning?: string;
  pending?: boolean;
  strategyRows?: SuggestionRow[];
}

interface SuggestionRow {
  symbol: string;
  current: number;
  target: number;
  action: string;
  rationale?: string;
}

interface RealtimeRow {
  symbol: string;
  name: string;
  shares: number;
  price: number;
  dayChangePercent: number;
  value: number;
  weight: number;
  close30d: number[];
}

interface AiStructuredResult {
  assistant_markdown?: string;
  strategy?: Array<{
    symbol?: string;
    current_weight?: number;
    target_weight?: number;
    action?: string;
    rationale_markdown?: string;
  }>;
}

type UserIntent = 'analysis' | 'chat';

interface Conversation {
  id: string;
  title: string;
  messages: Msg[];
  updatedAt: number;
}

interface PendingExecution {
  mode: 'single' | 'all';
  sourceMessageId: string;
  rows: SuggestionRow[];
}

const defaultHoldings: HoldingConfig[] = [
  { symbol: 'NVDA', name: 'NVIDIA Corp.', shares: 150, avgCost: 420.5 },
  { symbol: 'MSFT', name: 'Microsoft Corp.', shares: 200, avgCost: 310.2 },
  { symbol: 'AAPL', name: 'Apple Inc.', shares: 350, avgCost: 165.0 },
  { symbol: 'TSM', name: 'Taiwan Semiconductor', shares: 500, avgCost: 110.0 },
  { symbol: 'AMD', name: 'Advanced Micro Devices', shares: 400, avgCost: 95.5 },
  { symbol: 'INTC', name: 'Intel Corp.', shares: 1000, avgCost: 45.2 },
];

const LEGACY_CHAT_KEY = 'muse_agent_chat_v4';
const CONVERSATIONS_KEY = 'muse_agent_conversations_v1';
const ACTIVE_CONVERSATION_KEY = 'muse_agent_active_conversation_v1';
const THOUGHT_EXPANDED_KEY = 'muse_agent_thought_expanded_v1';
const EXECUTION_EMAIL = 'myki.jim@gmail.com';

const ANALYSIS_SYSTEM_PROMPT = `你是买方投研助手。必须只输出 JSON（不要 markdown 代码块，不要额外说明），结构如下：
{
  "assistant_markdown": "string",
  "strategy": [
    {
      "symbol": "string",
      "current_weight": number,
      "target_weight": number,
      "action": "减持|增持|观察",
      "rationale_markdown": "string"
    }
  ]
}
要求：
1) 中文，基于输入实时数据，不编造；
2) strategy 至少 3 条，可含 ETF；
3) 百分比要给数字，保留 1 位小数；
4) assistant_markdown 使用 Markdown；
5) assistant_markdown 必须包含：
   - 组合概况（总市值、标的数量、集中度）
   - 持仓明细（至少包含：现价、日内涨跌%、近30日价格信息）
   - 风险点（至少3条）
   - 再平衡思路
6) 如果上下文中提供了 news_snippets，必须在 assistant_markdown 里给出“新闻引用”小节，并按格式输出：
   > 「原文片段」
   来源：[媒体名](url)
7) “原文片段”必须逐字来自 news_snippets.quote_text，不可改写。`;

const CHAT_SYSTEM_PROMPT = `你是中文助手。用户如果只是日常对话，就简短自然回复，不展开投研分析，不输出 JSON。`;

const quickPrompts = [
  '分析当前持仓风险并给出再平衡建议',
  '结合最新新闻事件，给出调仓建议并引用原文',
  '按波动与相关性，提出三条可执行调仓动作',
];

const makeId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const randomCaptcha = () => Math.random().toString(36).slice(2, 7).toUpperCase();
const randomCode = () => Math.floor(100000 + Math.random() * 900000).toString();

const normalizeMessages = (raw: any[]): Msg[] =>
  raw.map((m) => ({
    id: m.id || makeId(),
    role: m.role,
    text: m.text || '',
    reasoning: m.reasoning,
    strategyRows: Array.isArray(m.strategyRows) ? m.strategyRows : [],
    pending: false,
  }));

const createBlankConversation = (): Conversation => ({
  id: makeId(),
  title: '空白对话',
  messages: [],
  updatedAt: Date.now(),
});

const analysisIntentPattern = /(持仓|仓位|风险|再平衡|调仓|组合|行情|新闻|引用|策略|波动|回撤|资产|美股|股票|etf|alpha|beta)/i;

const detectIntent = (text: string): UserIntent => {
  if (analysisIntentPattern.test(text)) return 'analysis';
  return 'chat';
};

const extractJsonObject = (text: string): AiStructuredResult | null => {
  const tryParse = (candidate: string) => {
    try {
      return JSON.parse(candidate) as AiStructuredResult;
    } catch {
      return null;
    }
  };

  const direct = tryParse(text.trim());
  if (direct) return direct;

  const fence = text.match(/```json\s*([\s\S]*?)\s*```/i)?.[1];
  if (fence) {
    const parsed = tryParse(fence.trim());
    if (parsed) return parsed;
  }

  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start !== -1 && end > start) {
    const parsed = tryParse(text.slice(start, end + 1));
    if (parsed) return parsed;
  }

  return null;
};

const toSuggestionRows = (strategy: AiStructuredResult['strategy']): SuggestionRow[] => {
  if (!strategy || !Array.isArray(strategy)) return [];
  return strategy
    .map((s) => ({
      symbol: (s.symbol || '').toUpperCase(),
      current: Number(s.current_weight),
      target: Number(s.target_weight),
      action: s.action || '观察',
      rationale: s.rationale_markdown || '',
    }))
    .filter((s) => s.symbol && Number.isFinite(s.current) && Number.isFinite(s.target));
};

const Agent = () => {
  const [conversations, setConversations] = useState<Conversation[]>(() => {
    const stored = storage.get<Conversation[]>(CONVERSATIONS_KEY, []);
    if (Array.isArray(stored) && stored.length) {
      return stored.map((c) => ({
        ...c,
        messages: normalizeMessages(c.messages || []),
        updatedAt: c.updatedAt || Date.now(),
      }));
    }
    const legacy = normalizeMessages(storage.get<any[]>(LEGACY_CHAT_KEY, []));
    if (legacy.length) {
      return [
        {
          id: makeId(),
          title: legacy.find((m) => m.role === 'user')?.text?.slice(0, 16) || '历史对话',
          messages: legacy,
          updatedAt: Date.now(),
        },
      ];
    }
    return [createBlankConversation()];
  });
  const [activeConversationId, setActiveConversationId] = useState<string>(() =>
    storage.get<string>(ACTIVE_CONVERSATION_KEY, ''),
  );
  const [input, setInput] = useState('');
  const [concentration, setConcentration] = useState(0);
  const [portfolioValue, setPortfolioValue] = useState(0);
  const [isLoadingAi, setIsLoadingAi] = useState(false);
  const [dataQuality, setDataQuality] = useState({ valid: 0, total: 0, updatedAt: '' });
  const [thoughtExpanded, setThoughtExpanded] = useState<boolean>(() => storage.get<boolean>(THOUGHT_EXPANDED_KEY, false));
  const [newsCount, setNewsCount] = useState(0);
  const [pendingExecution, setPendingExecution] = useState<PendingExecution | null>(null);
  const [riskAccepted, setRiskAccepted] = useState(false);
  const [captcha, setCaptcha] = useState(randomCaptcha());
  const [captchaInput, setCaptchaInput] = useState('');
  const [mathA, setMathA] = useState(0);
  const [mathB, setMathB] = useState(0);
  const [mathInput, setMathInput] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [sendingCode, setSendingCode] = useState(false);
  const [executingStrategy, setExecutingStrategy] = useState(false);
  const [executionError, setExecutionError] = useState('');

  const activeConversation = useMemo(() => {
    const found = conversations.find((c) => c.id === activeConversationId);
    return found || conversations[0] || { id: '', title: '空白对话', messages: [], updatedAt: 0 };
  }, [conversations, activeConversationId]);
  const chat = activeConversation.messages;

  const resetExecutionChecks = () => {
    setRiskAccepted(false);
    setCaptcha(randomCaptcha());
    setCaptchaInput('');
    const a = Math.floor(Math.random() * 9) + 1;
    const b = Math.floor(Math.random() * 9) + 1;
    setMathA(a);
    setMathB(b);
    setMathInput('');
    setEmailCode('');
    setEmailInput('');
    setExecutionError('');
  };

  useEffect(() => {
    if (!conversations.length) {
      const one = createBlankConversation();
      setConversations([one]);
      setActiveConversationId(one.id);
      return;
    }
    const hasActive = conversations.some((c) => c.id === activeConversationId);
    if (!hasActive) {
      setActiveConversationId(conversations[0].id);
    }
  }, [conversations, activeConversationId]);

  useEffect(() => {
    storage.set(CONVERSATIONS_KEY, conversations);
  }, [conversations]);

  useEffect(() => {
    storage.set(ACTIVE_CONVERSATION_KEY, activeConversationId);
  }, [activeConversationId]);

  useEffect(() => {
    storage.set(THOUGHT_EXPANDED_KEY, thoughtExpanded);
  }, [thoughtExpanded]);

  const updateActiveConversationMessages = (updater: (messages: Msg[]) => Msg[]) => {
    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeConversation.id
          ? {
              ...c,
              messages: updater(c.messages),
              updatedAt: Date.now(),
            }
          : c,
      ),
    );
  };

  const updateAssistantMessage = (id: string, updater: (msg: Msg) => Msg) => {
    updateActiveConversationMessages((prev) => prev.map((m) => (m.id === id ? updater(m) : m)));
  };

  const openExecutionModal = (mode: 'single' | 'all', sourceMessageId: string, rows: SuggestionRow[]) => {
    if (!rows.length) return;
    resetExecutionChecks();
    setPendingExecution({
      mode,
      sourceMessageId,
      rows,
    });
  };

  const sendEmailVerificationCode = async () => {
    setSendingCode(true);
    setExecutionError('');
    try {
      const code = randomCode();
      await sendReportMail({
        to: EXECUTION_EMAIL,
        subject: '高风险操作验证码',
        html: `<div style="font-family:Arial,sans-serif"><h3>MUSE 高风险操作验证码</h3><p>验证码：<b style="font-size:20px">${code}</b></p><p>5分钟内有效。若非本人操作请忽略。</p></div>`,
      });
      setEmailCode(code);
    } catch (error) {
      setExecutionError(error instanceof Error ? error.message : '验证码发送失败');
    } finally {
      setSendingCode(false);
    }
  };

  const confirmExecution = async () => {
    if (!pendingExecution) return;
    setExecutionError('');

    if (!riskAccepted) {
      setExecutionError('请先勾选已知晓风险');
      return;
    }
    if (captchaInput.trim().toUpperCase() !== captcha) {
      setExecutionError('图形验证码不正确');
      return;
    }
    if (Number(mathInput.trim()) !== mathA + mathB) {
      setExecutionError('数学题答案不正确');
      return;
    }
    if (!emailCode || emailInput.trim() !== emailCode) {
      setExecutionError('邮箱验证码不正确');
      return;
    }

    setExecutingStrategy(true);
    try {
      const result = await executeStrategyRows(
        pendingExecution.rows.map(
          (r): StrategyRow => ({
            symbol: r.symbol,
            current: r.current,
            target: r.target,
            action: r.action,
            rationale: r.rationale,
          }),
        ),
      );

      appendOperationLog({
        id: makeId(),
        createdAt: Date.now(),
        mode: pendingExecution.mode,
        source: `conversation:${activeConversation.id}/message:${pendingExecution.sourceMessageId}`,
        operatorEmail: EXECUTION_EMAIL,
        warningsAccepted: true,
        rows: pendingExecution.rows.map((r) => ({ ...r })),
        changes: result.changes,
        skipped: result.skipped,
      });

      updateActiveConversationMessages((prev) => [
        ...prev,
        {
          id: makeId(),
          role: 'assistant',
          text: `已执行策略（${pendingExecution.mode === 'all' ? '全部' : '单条'}）。变更 ${result.changes.length} 条，跳过 ${result.skipped.length} 条。详情请看“操作日志”页面。`,
          strategyRows: [],
        },
      ]);
      setPendingExecution(null);
    } catch (error) {
      setExecutionError(error instanceof Error ? error.message : '执行失败');
    } finally {
      setExecutingStrategy(false);
    }
  };

  const collectRealtimeContext = async (onStatus?: (s: string) => void) => {
    onStatus?.('正在读取浏览器持仓...');
    const holdings = storage.get<HoldingConfig[]>(STORAGE_KEYS.holdings, defaultHoldings);

    onStatus?.('正在拉取实时行情...');
    const quotes = await fetchQuotes(holdings.map((h) => h.symbol), 70);

    const rowsWithValidation: Array<RealtimeRow & { valid: boolean }> = [];

    for (let i = 0; i < holdings.length; i++) {
      const h = holdings[i];
      onStatus?.(`正在校验实时数据 ${i + 1}/${holdings.length}：${h.symbol}`);
      const q = quotes[h.symbol];
      const price = q?.c ?? NaN;
      const dp = q?.dp ?? NaN;
      const valid = Number.isFinite(price) && price > 0 && Number.isFinite(dp);
      const close30d = valid ? await fetchDailyCloseSeries(h.symbol, 30) : [];
      const safePrice = valid ? price : h.avgCost;
      const value = safePrice * h.shares;

      rowsWithValidation.push({
        symbol: h.symbol,
        name: h.name,
        shares: h.shares,
        price: safePrice,
        dayChangePercent: valid ? dp : 0,
        value,
        weight: 0,
        close30d,
        valid,
      });
    }

    const validRows = rowsWithValidation.filter((r) => r.valid);
    if (!validRows.length) {
      throw new Error('未获取到有效实时行情数据');
    }

    const total = validRows.reduce((s, r) => s + r.value, 0);
    const normalized = validRows.map((r) => ({ ...r, weight: total > 0 ? (r.value / total) * 100 : 0 }));

    const techSymbols = ['NVDA', 'AAPL', 'MSFT', 'AMD', 'INTC', 'TSM'];
    const techValue = normalized.filter((r) => techSymbols.includes(r.symbol)).reduce((s, r) => s + r.value, 0);
    const conc = total > 0 ? (techValue / total) * 100 : 0;

    const holdingSymbols = normalized.map((h) => h.symbol);
    onStatus?.('正在读取本地新闻缓存...');
    let relevantNews = getRelevantCachedNews(holdingSymbols, 8);
    if (!relevantNews.length) {
      onStatus?.('本地缓存较少，正在增量同步新闻...');
      await syncNewsCache({ maxContentFetch: 10 });
      relevantNews = getRelevantCachedNews(holdingSymbols, 8);
    }

    setNewsCount(relevantNews.length);

    setPortfolioValue(total);
    setConcentration(Number(conc.toFixed(1)));
    setDataQuality({
      valid: validRows.length,
      total: holdings.length,
      updatedAt: new Date().toLocaleTimeString(),
    });

    return {
      generatedAt: new Date().toISOString(),
      totalValue: total,
      concentration: conc,
      validCount: validRows.length,
      totalCount: holdings.length,
      holdings: normalized.map((r) => {
        const closes = r.close30d || [];
        const first = closes[0] ?? r.price;
        const last = closes[closes.length - 1] ?? r.price;
        const high = closes.length ? Math.max(...closes) : r.price;
        const low = closes.length ? Math.min(...closes) : r.price;
        const return30d = first > 0 ? ((last - first) / first) * 100 : 0;

        return {
          symbol: r.symbol,
          name: r.name,
          shares: r.shares,
          price: Number(r.price.toFixed(4)),
          dayChangePercent: Number(r.dayChangePercent.toFixed(4)),
          value: Number(r.value.toFixed(2)),
          weight: Number(r.weight.toFixed(3)),
          close30d: r.close30d,
          priceStats30d: {
            high: Number(high.toFixed(4)),
            low: Number(low.toFixed(4)),
            firstClose: Number(first.toFixed(4)),
            lastClose: Number(last.toFixed(4)),
            returnPct: Number(return30d.toFixed(4)),
          },
        };
      }),
      news_snippets: relevantNews.map((n) => ({
        source: n.source,
        url: n.url,
        headline: n.headline,
        quote_text: (n.content || n.summary || n.headline || '').slice(0, 220),
        datetime: n.datetime,
      })),
    };
  };

  const runChatIntent = async (assistantId: string, userPrompt: string) => {
    let chunkCount = 0;
    let streamedText = '';
    let streamedReasoning = '';

    const setStatus = (s: string) => {
      updateAssistantMessage(assistantId, (m) => ({ ...m, text: s, pending: true }));
    };

    setStatus('正在生成简短回复...');

    try {
      await streamChatWithSiliconFlow(
        [
          { role: 'system', content: CHAT_SYSTEM_PROMPT },
          { role: 'user', content: userPrompt },
        ],
        {
          onReasoningChunk: (chunk) => {
            streamedReasoning += chunk;
            chunkCount += 1;
            setStatus(`AI 正在思考中 · ${chunkCount} 个片段`);
            updateAssistantMessage(assistantId, (m) => ({ ...m, reasoning: streamedReasoning, pending: true }));
          },
          onContentChunk: (chunk) => {
            streamedText += chunk;
            chunkCount += 1;
            setStatus(`AI 正在组织回答 · ${chunkCount} 个片段`);
          },
        },
      );
    } catch {
      const fallback = await chatWithSiliconFlow([
        { role: 'system', content: CHAT_SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ]);
      streamedText = fallback.content || '';
      streamedReasoning = fallback.reasoning || streamedReasoning;
    }

    updateAssistantMessage(assistantId, (m) => ({
      ...m,
      pending: false,
      text: streamedText || '我在。',
      reasoning: streamedReasoning || m.reasoning,
    }));
  };

  const runAnalysisIntent = async (assistantId: string, userPrompt: string) => {
    const setStatus = (status: string) => {
      updateAssistantMessage(assistantId, (m) => ({ ...m, text: status, pending: true }));
    };

    const ctx = await collectRealtimeContext(setStatus);

    const userContent = `用户问题：${userPrompt}\n\n任务：请生成组合分析和再平衡建议，并引用 news_snippets 的原文片段。\n\n实时上下文(JSON)：\n${JSON.stringify(ctx)}`;

    let streamedRaw = '';
    let streamedReasoning = '';
    let chunkCount = 0;

    setStatus('正在发送请求到 AI 模型...');

    try {
      await streamChatWithSiliconFlow(
        [
          { role: 'system', content: ANALYSIS_SYSTEM_PROMPT },
          { role: 'user', content: userContent },
        ],
        {
          onReasoningChunk: (chunk) => {
            streamedReasoning += chunk;
            chunkCount += 1;
            setStatus(`AI 正在推理中 · 已接收 ${chunkCount} 个片段`);
            updateAssistantMessage(assistantId, (m) => ({ ...m, reasoning: streamedReasoning, pending: true }));
          },
          onContentChunk: (chunk) => {
            streamedRaw += chunk;
            chunkCount += 1;
            setStatus(`AI 正在组织策略 · 已接收 ${chunkCount} 个片段`);
          },
        },
      );
    } catch {
      setStatus('流式回退中，正在获取完整结果...');
      const fallback = await chatWithSiliconFlow([
        { role: 'system', content: ANALYSIS_SYSTEM_PROMPT },
        { role: 'user', content: userContent },
      ]);
      streamedRaw = fallback.content || '';
      streamedReasoning = fallback.reasoning || streamedReasoning;
    }

    setStatus('正在整理结果并渲染界面...');
    const parsed = extractJsonObject(streamedRaw);

    if (!parsed) {
      updateAssistantMessage(assistantId, (m) => ({
        ...m,
        pending: false,
        text: 'AI 返回结构异常，已忽略原始 JSON 输出。请重试。',
        reasoning: streamedReasoning || m.reasoning,
      }));
      return;
    }

    const aiRows = toSuggestionRows(parsed.strategy);

    updateAssistantMessage(assistantId, (m) => ({
      ...m,
      pending: false,
      text: parsed.assistant_markdown || 'AI 未返回正文。',
      reasoning: streamedReasoning || m.reasoning,
      strategyRows: aiRows,
    }));
  };

  const startConversation = async (prompt: string, forcedIntent?: UserIntent) => {
    const intent = forcedIntent || detectIntent(prompt);
    const userId = makeId();
    const assistantId = makeId();

    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeConversation.id
          ? {
              ...c,
              title: c.messages.some((m) => m.role === 'user') ? c.title : prompt.slice(0, 18),
              updatedAt: Date.now(),
              messages: [
                ...c.messages,
                { id: userId, role: 'user', text: prompt },
                { id: assistantId, role: 'assistant', text: '正在准备中...', reasoning: '', pending: true, strategyRows: [] },
              ],
            }
          : c,
      ),
    );

    setIsLoadingAi(true);
    try {
      if (!isAiConfigured()) {
        updateAssistantMessage(assistantId, (m) => ({
          ...m,
          pending: false,
          text: '未检测到 AI 配置，请检查 .env.local。',
        }));
        return;
      }

      if (intent === 'chat') {
        await runChatIntent(assistantId, prompt);
      } else {
        await runAnalysisIntent(assistantId, prompt);
      }
    } catch (error) {
      updateAssistantMessage(assistantId, (m) => ({
        ...m,
        pending: false,
        text: `AI 调用失败：${error instanceof Error ? error.message : '未知错误'}。`,
      }));
    } finally {
      setIsLoadingAi(false);
    }
  };

  const contextTags = useMemo(
    () => ['实时行情', `科技敞口 ${concentration}%`, `相关新闻 ${newsCount} 条`, 'AI 再平衡建议'],
    [concentration, newsCount],
  );

  return (
    <div className="flex h-[calc(100vh-100px)] gap-6 max-w-[1600px] mx-auto">
      <aside className="w-72 bg-surface rounded-xl border border-slate-700 flex flex-col hidden lg:flex">
        <div className="p-4 border-b border-slate-700 space-y-2">
          <button
            className="w-full flex items-center justify-center gap-2 bg-primary hover:bg-blue-600 text-white rounded-lg py-3 text-sm font-bold transition-all shadow-lg shadow-primary/20"
            onClick={() => {
              const created = createBlankConversation();
              setConversations((prev) => [created, ...prev]);
              setActiveConversationId(created.id);
            }}
          >
            <Plus size={16} /> 新建空白对话
          </button>
          <button
            className="w-full flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 text-white rounded-lg py-2.5 text-sm font-bold transition-all border border-slate-700"
            onClick={() => {
              const created = createBlankConversation();
              setConversations([created]);
              setActiveConversationId(created.id);
              localStorage.removeItem(LEGACY_CHAT_KEY);
              localStorage.removeItem(CONVERSATIONS_KEY);
            }}
          >
            <Trash2 size={14} /> 删除全部对话
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-6">
          <div>
            <p className="px-2 text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2">推荐操作</p>
            <div className="space-y-2">
              {quickPrompts.map((p) => (
                <button key={p} onClick={() => startConversation(p, 'analysis')} className="w-full text-left px-3 py-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs">
                  {p}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="px-2 text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2">最近对话</p>
            <div className="space-y-1">
              {conversations
                .slice()
                .sort((a, b) => b.updatedAt - a.updatedAt)
                .map((c) => (
                  <div
                    key={c.id}
                    className={`flex items-center justify-between gap-2 px-3 py-3 rounded-lg border cursor-pointer ${
                      c.id === activeConversation.id
                        ? 'bg-primary/10 text-primary border-primary/20'
                        : 'hover:bg-slate-800 text-slate-400 border-transparent'
                    }`}
                    onClick={() => setActiveConversationId(c.id)}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <MessageSquare size={16} />
                      <span className="text-sm font-medium truncate">{c.title || '空白对话'}</span>
                    </div>
                    <button
                      className="text-slate-500 hover:text-white"
                      onClick={(e) => {
                        e.stopPropagation();
                        setConversations((prev) => prev.filter((x) => x.id !== c.id));
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </div>

        <div className="p-4 bg-slate-900 border-t border-slate-700 rounded-b-xl space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">AI 模式</span>
            <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase ${isAiConfigured() ? 'bg-accent/10 text-accent' : 'bg-warning/10 text-warning'}`}>
              {isAiConfigured() ? 'Live' : '未配置'}
            </span>
          </div>
          <div className="text-[10px] text-slate-500">数据有效性：{dataQuality.valid}/{dataQuality.total} {dataQuality.updatedAt ? `• ${dataQuality.updatedAt}` : ''}</div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col bg-surface rounded-xl border border-slate-700 overflow-hidden relative">
        <div className="px-6 py-4 border-b border-slate-700 flex items-center justify-between bg-slate-800/50">
          <div>
            <h1 className="text-lg font-bold text-white">实时投资组合再平衡</h1>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="w-2 h-2 rounded-full bg-accent"></span>
              <p className="text-xs text-slate-400">SiliconFlow / {import.meta.env.VITE_CHAT_MODEL || 'moonshotai/Kimi-K2-Thinking'}</p>
            </div>
          </div>
          <div className="flex gap-2">
            <button className="flex items-center gap-2 border border-slate-600 rounded-lg px-3 py-1.5 text-xs font-semibold hover:bg-slate-700 text-slate-300"><Share size={14} /> 分享</button>
            <button className="flex items-center gap-2 border border-slate-600 rounded-lg px-3 py-1.5 text-xs font-semibold hover:bg-slate-700 text-slate-300"><Download size={14} /> 导出</button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-8 pb-32">
          {chat.length === 0 ? (
            <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-5">
              <div className="text-sm text-slate-300 mb-3">请选择一个起始问题：</div>
              <div className="flex flex-wrap gap-2">
                {quickPrompts.map((p) => (
                  <button key={`empty-${p}`} className="px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-200 hover:bg-slate-700" onClick={() => startConversation(p, 'analysis')}>
                    {p}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {chat.map((m) => (
            <div key={m.id} className={`flex gap-4 ${m.role === 'user' ? 'max-w-3xl ml-auto flex-row-reverse' : 'max-w-4xl'}`}>
              <div className={`w-9 h-9 rounded-full ${m.role === 'user' ? 'bg-primary/20 border border-primary/30 text-primary' : 'bg-slate-800 border border-slate-600'} flex items-center justify-center flex-shrink-0 font-bold text-xs`}>
                {m.role === 'user' ? 'JD' : <Bot size={18} className="text-primary" />}
              </div>
              <div className={m.role === 'user' ? 'bg-primary text-white rounded-2xl rounded-tr-none p-4 shadow-sm' : 'flex-1 space-y-4'}>
                {m.role === 'user' ? (
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm leading-relaxed">{m.text}</p>
                    <button className="text-white/70 hover:text-white" onClick={() => updateActiveConversationMessages((prev) => prev.filter((x) => x.id !== m.id))}><Trash2 size={14} /></button>
                  </div>
                ) : (
                  <>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-bold text-slate-500 uppercase tracking-widest">Muse Agent</p>
                        <button className="text-slate-500 hover:text-white" onClick={() => updateActiveConversationMessages((prev) => prev.filter((x) => x.id !== m.id))}><Trash2 size={14} /></button>
                      </div>

                      {m.reasoning ? (
                        <div className="bg-slate-900/60 border border-slate-700 rounded-lg p-3">
                          <button className="w-full flex items-center justify-between text-left" onClick={() => setThoughtExpanded((v) => !v)}>
                            <span className="text-[10px] uppercase tracking-wider text-slate-500">思考过程（{thoughtExpanded ? '展开' : '折叠'}）</span>
                            {thoughtExpanded ? <ChevronDown size={14} className="text-slate-500" /> : <ChevronRight size={14} className="text-slate-500" />}
                          </button>
                          {thoughtExpanded ? (
                            m.pending ? (
                              <div className="mt-2 text-xs leading-relaxed text-slate-400">
                                <StreamParagraph text={m.reasoning || ''} isStreaming className="m-0" />
                              </div>
                            ) : (
                              <div className="mt-2 text-xs leading-relaxed text-slate-400 max-h-[34vh] overflow-y-auto pr-1 whitespace-pre-wrap">
                                {m.reasoning}
                              </div>
                            )
                          ) : null}
                        </div>
                      ) : null}

                      {m.pending ? (
                        <div className="text-sm leading-relaxed text-slate-300">
                          <StreamParagraph text={m.text || 'AI 正在工作中...'} isStreaming className="m-0" />
                        </div>
                      ) : (
                        <div className="text-sm leading-relaxed text-slate-300 md-content">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.text}</ReactMarkdown>
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl border border-slate-700 overflow-hidden bg-slate-900/50">
                      <div className="px-4 py-2 border-b border-slate-700 bg-slate-800 flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">建议调整策略（AI 生成）</span>
                        <div className="flex items-center gap-2">
                          {(m.strategyRows || []).length > 0 ? (
                            <button
                              className="px-2 py-1 rounded bg-primary/20 text-primary text-[10px] border border-primary/30 hover:bg-primary/30"
                              onClick={() => openExecutionModal('all', m.id, m.strategyRows || [])}
                            >
                              全部执行(实验)
                            </button>
                          ) : null}
                          {isLoadingAi ? <RefreshCw size={12} className="animate-spin text-slate-500" /> : null}
                        </div>
                      </div>
                      <table className="w-full text-left text-sm">
                        <thead className="bg-slate-800/50 text-slate-400 text-xs">
                          <tr>
                            <th className="px-4 py-3">资产</th>
                            <th className="px-4 py-3">当前占比</th>
                            <th className="px-4 py-3">目标占比</th>
                            <th className="px-4 py-3">操作</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-700 text-slate-300">
                          {(m.strategyRows || []).map((r, idx) => (
                            <tr key={`${r.symbol}-${r.action}`}>
                              <td className="px-4 py-3 font-semibold text-white">{r.symbol}</td>
                              <td className="px-4 py-3">{r.current.toFixed(1)}%</td>
                              <td className="px-4 py-3 text-accent">{r.target.toFixed(1)}%</td>
                              <td className="px-4 py-3 text-xs text-slate-400 italic">
                                <div className="flex items-center gap-2">
                                  <span>{r.action}</span>
                                  <button
                                    className="px-2 py-1 rounded bg-slate-800 border border-slate-600 text-[10px] text-slate-200 hover:bg-slate-700"
                                    onClick={() => openExecutionModal('single', m.id, [m.strategyRows?.[idx] as SuggestionRow])}
                                  >
                                    执行
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                          {(m.strategyRows || []).length === 0 ? (
                            <tr>
                              <td colSpan={4} className="px-4 py-4 text-xs text-slate-500">
                                本条回复未生成可执行策略。
                              </td>
                            </tr>
                          ) : null}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button className="bg-primary hover:bg-blue-600 text-white px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-all" onClick={() => startConversation('请基于最新实时数据，重新给出再平衡建议。', 'analysis')}>
                        {isLoadingAi ? <RefreshCw size={12} className="animate-spin" /> : null}
                        重新生成建议
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="absolute bottom-0 left-0 right-0 p-6 bg-gradient-to-t from-slate-900 via-slate-900/95 to-transparent">
          <div className="max-w-4xl mx-auto space-y-2">
            <div className="flex flex-wrap gap-2">
              {quickPrompts.map((p) => (
                <button key={`input-${p}`} className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-[11px] text-slate-300 hover:bg-slate-700" onClick={() => startConversation(p, 'analysis')}>
                  {p}
                </button>
              ))}
            </div>
            <div className="relative flex items-center bg-slate-800 border border-slate-600 rounded-xl px-4 py-3 shadow-2xl focus-within:ring-2 focus-within:ring-primary transition-all">
              <button className="p-2 text-slate-400 hover:text-primary transition-colors"><Paperclip size={18} /></button>
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                className="flex-1 bg-transparent border-none focus:ring-0 text-sm placeholder:text-slate-500 text-white outline-none mx-2"
                placeholder="输入你的分析指令或普通问题..."
                type="text"
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  (e.currentTarget.nextElementSibling as HTMLButtonElement | null)?.click();
                }}
              />
              <button
                className="bg-primary hover:bg-blue-600 text-white w-9 h-9 rounded-lg flex items-center justify-center transition-transform active:scale-95 disabled:opacity-50"
                disabled={isLoadingAi}
                onClick={() => {
                  const text = input.trim();
                  if (!text) return;
                  setInput('');
                  startConversation(text);
                }}
              >
                <Send size={16} />
              </button>
            </div>
            <div className="flex justify-center gap-4 mt-1">
              <span className="text-[10px] text-slate-500 flex items-center gap-1">
                <Info size={10} /> 数据来源：实时行情 + 实时新闻 + SiliconFlow 流式推理（状态信息流 → 完成后渲染UI）。
              </span>
            </div>
          </div>
        </div>
      </div>

      {pendingExecution ? (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-slate-900 border border-danger/40 rounded-xl overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-slate-700">
              <div className="flex items-center gap-2 text-danger font-bold">
                <AlertTriangle size={16} />
                高风险操作确认（仅前端模拟）
              </div>
              <p className="text-xs text-slate-400 mt-2">
                即将按 AI 建议调整本地持仓（{pendingExecution.mode === 'all' ? '全部策略' : '单条策略'}），此操作会直接覆盖浏览器本地仓位数据。
              </p>
            </div>

            <div className="p-5 space-y-4">
              <label className="flex items-center gap-2 text-sm text-slate-300">
                <input type="checkbox" checked={riskAccepted} onChange={(e) => setRiskAccepted(e.target.checked)} />
                我已知晓该操作具有较高风险，并确认继续
              </label>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="bg-slate-800 border border-slate-700 rounded-lg p-3">
                  <div className="text-xs text-slate-500 mb-2">1) 图形验证码</div>
                  <div className="flex items-center gap-2">
                    <div className="px-3 py-1.5 rounded bg-slate-900 border border-slate-700 font-mono text-sm tracking-wider text-white">{captcha}</div>
                    <button className="text-xs text-primary" onClick={() => setCaptcha(randomCaptcha())}>刷新</button>
                  </div>
                  <input
                    value={captchaInput}
                    onChange={(e) => setCaptchaInput(e.target.value)}
                    className="mt-2 w-full bg-slate-900 border border-slate-700 rounded px-3 py-2 text-sm text-white"
                    placeholder="输入验证码"
                  />
                </div>

                <div className="bg-slate-800 border border-slate-700 rounded-lg p-3">
                  <div className="text-xs text-slate-500 mb-2">2) 数学题</div>
                  <div className="text-white text-sm">{mathA} + {mathB} = ?</div>
                  <input
                    value={mathInput}
                    onChange={(e) => setMathInput(e.target.value.replace(/[^\d-]/g, ''))}
                    className="mt-2 w-full bg-slate-900 border border-slate-700 rounded px-3 py-2 text-sm text-white"
                    placeholder="输入答案"
                  />
                </div>
              </div>

              <div className="bg-slate-800 border border-slate-700 rounded-lg p-3">
                <div className="text-xs text-slate-500 mb-2">3) 邮箱验证码（{EXECUTION_EMAIL}）</div>
                <div className="flex items-center gap-2">
                  <button
                    className="px-3 py-2 text-xs rounded bg-primary text-white hover:bg-blue-600 disabled:opacity-50"
                    onClick={sendEmailVerificationCode}
                    disabled={sendingCode}
                  >
                    {sendingCode ? '发送中...' : '发送验证码'}
                  </button>
                  <input
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value.replace(/[^\d]/g, ''))}
                    className="flex-1 bg-slate-900 border border-slate-700 rounded px-3 py-2 text-sm text-white"
                    placeholder="输入6位邮箱验证码"
                  />
                </div>
              </div>

              {executionError ? <div className="text-xs text-danger">{executionError}</div> : null}
            </div>

            <div className="px-5 py-4 border-t border-slate-700 flex justify-end gap-2">
              <button
                className="px-4 py-2 rounded border border-slate-700 text-sm text-slate-300 hover:bg-slate-800"
                onClick={() => setPendingExecution(null)}
              >
                取消
              </button>
              <button
                className="px-4 py-2 rounded bg-danger text-white text-sm hover:bg-red-600 disabled:opacity-50"
                onClick={confirmExecution}
                disabled={executingStrategy}
              >
                {executingStrategy ? '执行中...' : '确认执行'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <aside className="w-80 bg-surface rounded-xl border border-slate-700 hidden 2xl:flex flex-col">
        <div className="p-5 border-b border-slate-700">
          <h3 className="text-xs font-bold uppercase tracking-widest text-slate-400 mb-4">当前组合摘要</h3>
          <div className="mb-4">
            <p className="text-2xl font-bold text-white">${portfolioValue.toLocaleString(undefined, { maximumFractionDigits: 0 })}</p>
            <p className="text-accent text-xs font-bold mt-1 flex items-center gap-1"><TrendingUp size={12} /> 科技集中度 {concentration.toFixed(1)}%</p>
          </div>
        </div>
        <div className="p-5 flex-1">
          <h3 className="text-xs font-bold uppercase tracking-widest text-slate-400 mb-4">会话上下文</h3>
          <div className="flex flex-wrap gap-2">
            {contextTags.map((tag) => (
              <span key={tag} className="px-2 py-1 bg-slate-800 border border-slate-600 rounded text-[10px] text-slate-300">{tag}</span>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
};

export default Agent;
