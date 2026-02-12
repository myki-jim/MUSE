interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface StreamCallbacks {
  onReasoningChunk?: (chunk: string) => void;
  onContentChunk?: (chunk: string) => void;
}

interface SiliconFlowChatResponse {
  choices?: Array<{
    message?: {
      content?: string;
      reasoning_content?: string;
    };
  }>;
}

const API_KEY = import.meta.env.VITE_SILICONFLOW_API_KEY;
const BASE_URL = (import.meta.env.VITE_SILICONFLOW_BASE_URL || 'https://api.siliconflow.cn/v1').replace(/\/$/, '');
const CHAT_MODEL = import.meta.env.VITE_CHAT_MODEL || 'moonshotai/Kimi-K2-Thinking';

export const isAiConfigured = () => Boolean(API_KEY && BASE_URL && CHAT_MODEL);

const buildPayload = (messages: ChatMessage[], stream: boolean) => ({
  model: CHAT_MODEL,
  messages,
  temperature: 0.3,
  top_p: 0.9,
  stream,
  max_tokens: 4096,
  extra_body: {
    thinking_budget: 2048,
  },
});

export const chatWithSiliconFlow = async (messages: ChatMessage[]): Promise<{ content: string; reasoning?: string }> => {
  if (!API_KEY) throw new Error('未配置 VITE_SILICONFLOW_API_KEY');

  const response = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${API_KEY}`,
    },
    body: JSON.stringify(buildPayload(messages, false)),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`AI 请求失败(${response.status}): ${errText}`);
  }

  const data = (await response.json()) as SiliconFlowChatResponse;
  const content = data.choices?.[0]?.message?.content?.trim() || '';
  const reasoning = data.choices?.[0]?.message?.reasoning_content?.trim();
  if (!content && !reasoning) throw new Error('AI 返回为空');

  return { content, reasoning };
};

export const streamChatWithSiliconFlow = async (
  messages: ChatMessage[],
  callbacks: StreamCallbacks,
): Promise<{ content: string; reasoning: string }> => {
  if (!API_KEY) throw new Error('未配置 VITE_SILICONFLOW_API_KEY');

  const response = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${API_KEY}`,
    },
    body: JSON.stringify(buildPayload(messages, true)),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`AI 请求失败(${response.status}): ${errText}`);
  }

  if (!response.body) {
    throw new Error('流式响应不可用（response.body 为空）');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullContent = '';
  let fullReasoning = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });

    let splitIndex = buffer.indexOf('\n');
    while (splitIndex !== -1) {
      const line = buffer.slice(0, splitIndex).trim();
      buffer = buffer.slice(splitIndex + 1);

      if (!line || !line.startsWith('data:')) {
        splitIndex = buffer.indexOf('\n');
        continue;
      }

      const payload = line.slice(5).trim();
      if (payload === '[DONE]') {
        splitIndex = buffer.indexOf('\n');
        continue;
      }

      try {
        const parsed = JSON.parse(payload) as {
          choices?: Array<{
            delta?: {
              content?: string;
              reasoning_content?: string;
            };
          }>;
        };

        const delta = parsed.choices?.[0]?.delta;
        const reasoningChunk = delta?.reasoning_content || '';
        const contentChunk = delta?.content || '';

        if (reasoningChunk) {
          fullReasoning += reasoningChunk;
          callbacks.onReasoningChunk?.(reasoningChunk);
        }

        if (contentChunk) {
          fullContent += contentChunk;
          callbacks.onContentChunk?.(contentChunk);
        }
      } catch {
        // Ignore malformed chunks and keep stream alive.
      }

      splitIndex = buffer.indexOf('\n');
    }
  }

  return {
    content: fullContent.trim(),
    reasoning: fullReasoning.trim(),
  };
};
