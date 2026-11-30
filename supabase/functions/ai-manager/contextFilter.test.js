// node supabase/functions/ai-manager/contextFilter.test.js
import { filterAiContext, compact } from './contextFilter.js';

let totalPassed = 0;
let totalFailed = 0;
const assert = (cond, msg) => {
  if (cond) { totalPassed++; console.log(`  ✅ ${msg}`); }
  else { totalFailed++; console.error(`  ❌ ${msg}`); }
};

const today = '2026-11-29';
const data = {
  products: [{ id: 'prod-a', name: '위시그릭 019', recipe_memo: '', created_by: 'uuid' }],
  plans: [
    { id: 'P-OLD', start_date: '2026-06-01', expiry_date: '2026-06-25', items: [] },
    { id: 'P-RECENT', start_date: '2026-10-01', expiry_date: '2026-10-25', created_by: 'uuid' },
    { id: 'P-ACTIVE-OLD', start_date: '2026-07-01', items: [{ expiryDate: '2026-12-10' }] },
    { id: 'P-FUTURE', start_date: '2026-12-15' }
  ],
  inventory: [
    { plan_id: 'P-OLD', history: [{ date: '2026-06-10 10:00' }] },
    { plan_id: 'P-RECENT', history: [{ id: 'h-1', date: '2026-10-05 09:00', qty: 3, verifiedBy: 'uuid' }, { date: '2026-07-01 09:00', qty: 1 }, { qty: 2 }] }
  ],
  reports: [
    { id: 'r-old', plan_id: 'P-OLD', created_at: '2026-06-02T00:00:00Z' },
    { id: 'r-recent', plan_id: 'P-RECENT', created_at: '2026-10-02T00:00:00Z' },
    { id: 'r-orphan-recent', plan_id: 'P-GONE', created_at: '2026-11-01T00:00:00Z' }
  ],
  calendarNotes: [{ date_str: '2026-05-01' }, { date_str: '2026-11-01', title: '드랍' }],
  events: [{ id: 'e1', event_date: '2026-01-01' }, { id: 'e2', event_date: '2026-12-01' }]
};

console.log('\n[filterAiContext]');
const { data: out, cutoff } = filterAiContext(data, today);
assert(cutoff === '2026-09-30', '기준일 = 오늘 - 60일');
assert(out.plans.map(p => p.id).join(',') === 'P-RECENT,P-ACTIVE-OLD,P-FUTURE', '기간 안 + 진행 중 계획만 (오래 끝난 계획 제외)');
assert(out.inventory.length === 1 && out.inventory[0].plan_id === 'P-RECENT', '남은 계획의 재고만');
assert(out.inventory[0].history.length === 2, '오래된 출고 이력 제외 (날짜 없는 항목은 유지)');
assert(!('verifiedBy' in out.inventory[0].history[0]), '계정 id 필드 제거');
assert(out.reports.map(r => r.date).join(',') === '2026-10-02,2026-11-01', '남은 계획의 보고서 + 최근 보고서');
assert(!('id' in out.reports[0]) && !('created_at' in out.reports[0]), '보고서 id·작성 시각 대신 날짜만');
assert(out.calendarNotes.length === 1 && out.events.length === 1, '오래된 메모·이벤트 제외');
assert(out.products.length === 1 && !('created_by' in out.products[0]) && !('recipe_memo' in out.products[0]), '제품은 모두, 빈 값·계정 필드 제거');
assert(!('created_by' in out.plans[0]), '계획의 계정 필드 제거');

assert(!('id' in out.inventory[0].history[0]) && out.inventory[0].history[0].qty === 3, '출고 이력 내부 id 제거 (수량은 유지)');

console.log('\n[compact]');
assert(JSON.stringify(compact({ productName: '위시그릭', savedAt: 't', confirmedAt: 't', targetKey: 'k', isMultiItem: true, confirmed: true })) === '{"productName":"위시그릭","confirmed":true}', '기록용 시각·연결 키 제거, 확정 여부는 유지');
assert(JSON.stringify(compact({ a: 0, b: false, c: '', d: [], e: {}, f: null, g: [{ x: '' , y: 1 }] })) === '{"a":0,"b":false,"g":[{"y":1}]}', '0·false 는 남기고 빈 값은 제거');

console.log(`\n${totalFailed === 0 ? '🎉 ALL TESTS PASSED!' : '💥 SOME TESTS FAILED'} Total: ${totalPassed + totalFailed}, Failed: ${totalFailed}`);
if (totalFailed > 0) process.exit(1);
