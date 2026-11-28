import { formatYmd, getTodayStr, addDays } from './date.js';

let totalPassed = 0;
let totalFailed = 0;
const assert = (cond, msg) => {
  if (cond) { totalPassed++; console.log(`  ✅ ${msg}`); }
  else { totalFailed++; console.error(`  ❌ ${msg}`); }
};

console.log('\n[date]');
assert(formatYmd(new Date(2026, 0, 5)) === '2026-01-05', 'formatYmd 두 자리 채움');
// 한국 시간 새벽 1시 (UTC 로는 전날 16시) 에도 현지 날짜
assert(getTodayStr(new Date(2026, 10, 29, 1, 0, 0)) === '2026-11-29', '새벽에도 현지 날짜 (UTC 아님)');
assert(addDays('2026-11-29', 3) === '2026-12-02', '월 넘김');
assert(addDays('2026-12-30', 3) === '2027-01-02', '해 넘김');
assert(addDays('2026-03-01', -1) === '2026-02-28', '빼기');
assert(addDays('2028-02-28', 1) === '2028-02-29', '윤년');
assert(addDays('', 3) === '' && addDays(null, 3) === '', '빈 값은 빈 문자열');
assert(addDays('잘못된 날짜', 3) === '', '잘못된 날짜는 빈 문자열');

console.log(`\n${totalFailed === 0 ? '🎉 ALL TESTS PASSED!' : '💥 SOME TESTS FAILED'} Total: ${totalPassed + totalFailed}, Failed: ${totalFailed}`);
if (totalFailed > 0) process.exit(1);
