// 열린 시식 요청 공용 저장소 (docs/rnd-design.md 4장, PR R3): 상단 "시식 요청 N건" 배지와 피드백 양식이 함께 쓴다.
// 전체 동기화 데이터에는 넣지 않고 rnd_tasting_requests() RPC 로 다시 센다:
//   - 쓰는 화면이 처음 붙을 때, 피드백 양식·개발 탭을 열 때(refreshTastingRequests)
//   - 주기 동기화가 끝날 때(WyshContext 가 refreshTastingRequests 를 부른다. 쓰는 화면이 없으면 아무것도 안 함)
//   - 저장 대기열의 개발 항목(시식 요청·마감·피드백·버전)이 전송을 마쳤을 때
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { fetchRndTastingRequests } from '../../services/supabaseService';
import { getOutbox, subscribeOutbox } from '../../services/outbox';
import { rowToTastingRequest, applyPendingTastings, countPendingTastings, RND_OUTBOX_KINDS } from '../../utils/rnd';

let requests = null; // 서버 값 (화면 객체) | null(아직 못 읽음)
let version = 0;
const listeners = new Set();
let inflight = null;
let users = 0;
let unsubscribeOutbox = null;
let refreshTimer = null;

const emit = () => { version += 1; listeners.forEach(fn => fn()); };
const rndQueue = () => getOutbox().filter(e => RND_OUTBOX_KINDS[e.kind]);

/** 열린 시식 요청을 다시 읽는다. 쓰는 화면이 없으면 읽지 않는다 */
export const refreshTastingRequests = () => {
  if (users === 0) return Promise.resolve();
  if (inflight) return inflight;
  inflight = fetchRndTastingRequests()
    .then(rows => {
      if (users === 0) return;
      requests = rows.map(rowToTastingRequest);
      emit();
    })
    .catch(e => console.warn('Tasting requests fetch failed:', e))
    .finally(() => { inflight = null; });
  return inflight;
};

const start = () => {
  users += 1;
  if (users > 1) return;
  refreshTastingRequests();
  let prevCount = rndQueue().length;
  unsubscribeOutbox = subscribeOutbox(() => {
    const count = rndQueue().length;
    if (count !== prevCount) emit();
    if (count < prevCount) {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(refreshTastingRequests, 400);
    }
    prevCount = count;
  });
};

const stop = () => {
  users -= 1;
  if (users > 0) return;
  clearTimeout(refreshTimer);
  if (unsubscribeOutbox) unsubscribeOutbox();
  unsubscribeOutbox = null;
  // 로그아웃 뒤 다른 사람에게 앞사람의 "남김" 표시가 보이지 않게 비운다
  requests = null;
  emit();
};

const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const getVersion = () => version;

/**
 * 열린 시식 요청 (서버 값 + 보내는 중인 내 피드백·시식 마감).
 * @param {boolean} enabled 로그인했을 때
 * @returns {{ loaded:boolean, requests:object[], pendingCount:number, openCount:number }}
 */
export function useTastingRequests(enabled) {
  const v = useSyncExternalStore(subscribe, getVersion);
  useEffect(() => {
    if (!enabled) return undefined;
    start();
    return stop;
  }, [enabled]);
  return useMemo(() => {
    if (!enabled || !requests) return { loaded: false, requests: [], pendingCount: 0, openCount: 0 };
    const merged = applyPendingTastings(requests, rndQueue());
    return { loaded: true, requests: merged, pendingCount: countPendingTastings(merged), openCount: merged.length };
    // v: 저장소가 바뀔 때마다 다시 계산
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, v]);
}
