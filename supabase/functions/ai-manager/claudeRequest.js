// Claude 요청을 만드는 순수 함수들 (Edge Function 과 테스트가 함께 쓴다)

// 화면에서 고를 수 있는 모델. 기본은 가장 싸고 빠른 Haiku.
export const CLAUDE_MODELS = {
  haiku: 'claude-haiku-5-5',
  sonnet: 'claude-sonnet-5-5',
  opus: 'claude-opus-5-5',
};
export const DEFAULT_MODEL_KEY = 'haiku';

// 거절(refusal) 시 서버가 다른 모델로 이어서 답하게 하는 기능은 Sonnet·Opus 5.5 만 지원한다.
export const supportsServerFallback = (modelKey) => modelKey === 'sonnet' || modelKey === 'opus';

export const resolveModel = (modelKey) => {
  const key = Object.prototype.hasOwnProperty.call(CLAUDE_MODELS, modelKey) ? modelKey : DEFAULT_MODEL_KEY;
  return { key, id: CLAUDE_MODELS[key] };
};

// 사고 강도 → Claude effort. 값이 없거나 이상하면 브리핑은 high, 대화는 medium.
export const resolveEffort = (thinkingLevel, type) => {
  if (['low', 'medium', 'high'].includes(thinkingLevel)) return thinkingLevel;
  return type === 'briefing' ? 'high' : 'medium';
};

// DB 대화 기록(최신순) → Claude messages.
// - 저장된 역할은 'user' / 'assistant' / 예전 Gemini 시절의 'model' 이 섞여 있다
// - 빈 메시지는 API 가 거부하므로 뺀다
// - 첫 메시지는 user 여야 하므로 앞쪽 assistant 메시지는 뺀다
// - 클라이언트가 방금 저장한 같은 질문이 마지막에 끼어 있으면 중복이므로 뺀다
export const buildMessages = (chatHistoryNewestFirst, currentPrompt, contextSummary) => {
  const ordered = [...(chatHistoryNewestFirst || [])].reverse();
  const messages = [];
  ordered.forEach((h, idx) => {
    const text = typeof h?.content === 'string' ? h.content.trim() : '';
    if (!text) return;
    if (idx === ordered.length - 1 && h.role === 'user' && h.content === currentPrompt) return;
    const role = h.role === 'user' ? 'user' : 'assistant';
    if (messages.length === 0 && role !== 'user') return;
    messages.push({ role, content: text });
  });
  messages.push({
    role: 'user',
    content: `[현재 상황 데이터]\n${contextSummary}\n\n[관리자 질문]\n${currentPrompt}`,
  });
  return messages;
};

// 응답 content 블록에서 최종 답변 텍스트만 모은다 (thinking 블록 제외)
export const extractReplyText = (content) =>
  (content || [])
    .filter((b) => b?.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('')
    .trim();
