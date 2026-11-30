// node supabase/functions/ai-manager/claudeRequest.test.js
import { CLAUDE_MODEL, resolveEffort, buildMessages, extractReplyText } from './claudeRequest.js';

let totalPassed = 0;
let totalFailed = 0;
const assert = (cond, msg) => {
  if (cond) { totalPassed++; console.log(`  ✅ ${msg}`); }
  else { totalFailed++; console.error(`  ❌ ${msg}`); }
};

console.log('\n[CLAUDE_MODEL]');
assert(CLAUDE_MODEL === 'claude-haiku-5-5', '모델은 Haiku 5.5 고정');

console.log('\n[resolveEffort]');
assert(resolveEffort('chat') === 'medium', '대화는 medium');
assert(resolveEffort(undefined) === 'medium', '종류가 없으면 대화로 보고 medium');
assert(resolveEffort('briefing') === 'high', '브리핑은 high');

console.log('\n[buildMessages]');
const history = [ // 최신순
  { role: 'user', content: '오늘 생산량은?' }, // 클라이언트가 방금 저장한 같은 질문
  { role: 'model', content: '예전 Gemini 답변' },
  { role: 'user', content: '이전 질문' },
  { role: 'user', content: '   ' },
  { role: 'assistant', content: '첫 인사' },
];
const msgs = buildMessages(history, '오늘 생산량은?', 'CTX');
assert(msgs.map(m => m.role).join(',') === 'user,assistant,user', '앞쪽 assistant·빈 메시지·중복 질문 제거');
assert(msgs[0].content === '이전 질문' && msgs[1].content === '예전 Gemini 답변', '남은 기록은 시간순');
const msgs2 = buildMessages([{ role: 'model', content: 'A' }, { role: 'user', content: 'Q' }], '새 질문', 'CTX');
assert(msgs2.map(m => m.role).join(',') === 'user,assistant,user', "'model' 역할은 assistant 로");
assert(msgs2[2].content.includes('[현재 상황 데이터]\nCTX') && msgs2[2].content.endsWith('[관리자 질문]\n새 질문'), '마지막 메시지에 상황 데이터 + 질문');
assert(buildMessages(null, 'Q', 'C').length === 1, '기록이 없어도 동작');

console.log('\n[extractReplyText]');
assert(extractReplyText([{ type: 'thinking', thinking: '' }, { type: 'text', text: '답 ' }, { type: 'text', text: '끝' }]) === '답 끝', 'thinking 빼고 text 만 이어 붙임');
assert(extractReplyText(undefined) === '', '내용이 없으면 빈 문자열');

console.log(`\n${totalFailed === 0 ? '🎉 ALL TESTS PASSED!' : '💥 SOME TESTS FAILED'} Total: ${totalPassed + totalFailed}, Failed: ${totalFailed}`);
if (totalFailed > 0) process.exit(1);
