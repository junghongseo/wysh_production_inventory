import { createSyncScheduler, shouldPoll } from './syncScheduler.js';

let totalPassed = 0;
let totalFailed = 0;
const assert = (cond, msg) => {
  if (cond) { totalPassed++; console.log(`  ✅ ${msg}`); }
  else { totalFailed++; console.error(`  ❌ ${msg}`); }
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

console.log('\n[createSyncScheduler]');
{
  let calls = 0;
  let concurrent = 0, maxConcurrent = 0;
  const s = createSyncScheduler(async () => {
    calls++; concurrent++; maxConcurrent = Math.max(maxConcurrent, concurrent);
    await sleep(30);
    concurrent--;
  });
  s.now(); s.now(); s.now(); s.now();
  await sleep(120);
  assert(maxConcurrent === 1, '동시에 하나만 실행');
  assert(calls === 2, '실행 중 요청 여러 개는 끝난 뒤 1회로 합침');
}
{
  let calls = 0;
  const s = createSyncScheduler(async () => { calls++; }, { debounceMs: 40 });
  for (let i = 0; i < 9; i++) s.soon();
  await sleep(20);
  assert(calls === 0, 'soon: 모으는 동안은 실행 안 함');
  await sleep(60);
  assert(calls === 1, 'soon: 몰려온 요청 9개를 1회로');
}
{
  let calls = 0;
  const s = createSyncScheduler(async () => { calls++; }, { debounceMs: 1000 });
  s.soon();
  await s.now();
  await sleep(20);
  assert(calls === 1, 'now 가 대기 중인 soon 을 대신함');
}
{
  let calls = 0;
  const s = createSyncScheduler(async () => { calls++; if (calls === 1) throw new Error('boom'); });
  const orig = console.error; console.error = () => {};
  await s.now();
  console.error = orig;
  await s.now();
  assert(calls === 2, '실패해도 다음 실행 가능');
}
{
  let calls = 0;
  const s = createSyncScheduler(async () => { calls++; }, { debounceMs: 20 });
  s.soon(); s.stop(); await s.now();
  await sleep(40);
  assert(calls === 0, 'stop 뒤에는 실행 안 함');
}

console.log('\n[shouldPoll]');
const base = { hidden: false, realtimeConnected: true, pendingSaves: 0 };
assert(shouldPoll({ ...base, msSinceLastSync: 15000 }) === false, 'Realtime 연결 중: 15초는 건너뜀');
assert(shouldPoll({ ...base, msSinceLastSync: 30000 }) === true, 'Realtime 연결 중: 30초면 동기화');
assert(shouldPoll({ ...base, realtimeConnected: false, msSinceLastSync: 10000 }) === true, 'Realtime 끊김: 10초마다');
assert(shouldPoll({ ...base, pendingSaves: 2, msSinceLastSync: 10000 }) === true, '저장 대기 있으면 10초마다 (재전송)');
assert(shouldPoll({ ...base, hidden: true, msSinceLastSync: 999999 }) === false, '화면 숨김이면 안 함');

console.log(`\n${totalFailed === 0 ? '🎉 ALL TESTS PASSED!' : '💥 SOME TESTS FAILED'} Total: ${totalPassed + totalFailed}, Failed: ${totalFailed}`);
if (totalFailed > 0) process.exit(1);
