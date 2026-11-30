// node supabase/functions/ai-manager/claudeRequest.test.js
import { resolveModel, resolveEffort, buildMessages, extractReplyText, supportsServerFallback } from './claudeRequest.js';

let totalPassed = 0;
let totalFailed = 0;
const assert = (cond, msg) => {
  if (cond) { totalPassed++; console.log(`  ✅ ${msg}`); }
  else { totalFailed++; console.error(`  ❌ ${msg}`); }
};

console.log('\n[resolveModel]');
assert(resolveModel(undefined).id === 'claude-haiku-5-5', '값이 없으면 Haiku 5.5');
assert(resolveModel('sonnet').id === 'claude-sonnet-5-5', 'sonnet → Sonnet 5.5');
assert(resolveModel('opus').id === 'claude-opus-5-5', 'opus → Opus 5.5');
assert(resolveModel('claude-fable-5-2').key === 'haiku', '목록에 없는 값은 Haiku 로 (임의 모델 호출 차단)');
assert(resolveModel('toString').key === 'haiku', '객체 기본 속성 이름도 Haiku 로');
assert(!supportsServerFallback('haiku') && supportsServerFallback('sonnet') && supportsServerFallback('opus'), '서버 폴백은 Sonnet·Opus 만');

console.log('\n[resolveEffort]');
assert(resolveEffort('low', 'chat') === 'low', '고른 강도 그대로');
assert(resolveEffort(undefined, 'chat') === 'medium', '대화 기본은 medium');
assert(resolveEffort('max', 'briefing') === 'high', '허용 밖 값 + 브리핑 → high');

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
