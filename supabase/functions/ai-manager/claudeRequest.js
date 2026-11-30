// Claude 요청을 만드는 순수 함수들 (Edge Function 과 테스트가 함께 쓴다)

// AI 생산매니저는 비용 때문에 Haiku 5.5 만 쓴다 (클라이언트가 보낸 모델 값은 무시)
export const CLAUDE_MODEL = 'claude-haiku-5-5';

// 사고 깊이(effort)는 화면에서 고르지 않고 고정한다 (2026-11-30 실측 기준).
// - 대화: medium. low 와 품질·비용 차이가 작고, high 는 분석 질문에서 100초를 넘겨 Edge Function 이 546 으로 끊겼다.
// - 브리핑: high. 품질이 가장 좋았다(약 2분 걸림).
export const resolveEffort = (type) => (type === 'briefing' ? 'high' : 'medium');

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
