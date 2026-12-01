// 근무 기록 데이터: 전체 동기화(WyshContext)에 넣지 않고 캘린더에서 이 훅으로 읽는다
// (수불부 useLedgerData, 제품 개발 useRndData 와 같은 방식, docs/work-records-design.md).
// - 저장·삭제는 저장 대기열(outbox)을 거치고, 보내기 전·보내는 중인 항목은 서버 값 위에 덮어 보여 준다.
// - 다른 기기의 변경은 Realtime(work_records)으로 받고, 화면에 다시 띄우거나 온라인으로 돌아오면 다시 읽는다.
// - 삭제는 영구적이다: 서버에서 지워지면 다음 조회에 나타나지 않는다.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { fetchWorkRecords } from '../../services/workRecordsService';
import { enqueueSave, getOutbox, subscribeOutbox } from '../../services/outbox';
import {
  rowToWorkRecord, applyPendingWorkRecords, normalizeWorkRecord, validateWorkRecord, WORK_RECORD_OUTBOX_KIND
} from '../../utils/workRecords';

export const newWorkRecordId = () => (typeof crypto !== 'undefined' && crypto.randomUUID
  ? crypto.randomUUID()
  // uuid 열이라 형식을 맞춘다 (crypto.randomUUID 가 없는 오래된 브라우저)
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  }));

const workQueue = () => getOutbox().filter(e => e.kind === WORK_RECORD_OUTBOX_KIND);
const keyOf = (e) => `${e.op}:${e.key}`;

/**
 * @param {{ enabled?: boolean }} options enabled: 로그인한 활성 팀원일 때만 읽는다
 */
export default function useWorkRecords({ enabled = true } = {}) {
  const [server, setServer] = useState({ records: [], missing: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  // 이 화면에서 저장한 항목 (대기열에서 빠진 뒤 서버 조회에 들어올 때까지 계속 보여 준다)
  const [local, setLocal] = useState([]);
  const [queue, setQueue] = useState(workQueue);
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    if (!enabled) return;
    const seq = ++loadSeq.current;
    try {
      const { rows, missing } = await fetchWorkRecords();
      if (seq !== loadSeq.current) return;
      setServer({ records: rows.map(rowToWorkRecord), missing });
      const pendingKeys = new Set(workQueue().map(e => e.key));
      setLocal(prev => prev.filter(x => pendingKeys.has(x.key)));
      setError(null);
    } catch (e) {
      if (seq !== loadSeq.current) return;
      console.error('Work records fetch failed:', e);
      setError(e?.message || '근무 기록을 불러오지 못했습니다.');
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [enabled]);

  useEffect(() => { load(); }, [load]);

  // 다른 기기의 변경(Realtime), 화면 복귀, 온라인 복귀 때 다시 읽는다. 이벤트가 몰리면 잠시 모아 1회.
  useEffect(() => {
    if (!enabled) return undefined;
    let timer = null;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(load, 400);
    };
    const channel = supabase
      ? supabase
        .channel('wysh_work_records_changes')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'work_records' }, soon)
        .subscribe()
      : null;
    const onVisible = () => {
      if (document.visibilityState === 'visible') soon();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', soon);
    return () => {
      clearTimeout(timer);
      if (channel) supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', soon);
    };
  }, [enabled, load]);

  // 대기열이 줄면(전송 완료·포기) 서버 값을 다시 읽는다
  useEffect(() => {
    let prevCount = workQueue().length;
    let timer = null;
    const unsubscribe = subscribeOutbox(() => {
      const next = workQueue();
      setQueue(next);
      if (next.length < prevCount) {
        clearTimeout(timer);
        timer = setTimeout(load, 400);
      }
      prevCount = next.length;
    });
    return () => { unsubscribe(); clearTimeout(timer); };
  }, [load]);

  const data = useMemo(() => {
    // local 은 이미 보낸 항목. 대기열 항목이 더 최신이므로 뒤에 둔다
    const queuedKeys = new Set(queue.map(keyOf));
    const sent = local.filter(x => !queuedKeys.has(keyOf(x)));
    return applyPendingWorkRecords(server.records, [...sent, ...queue]);
  }, [server, queue, local]);

  const push = useCallback((op, key, payload = null) => {
    const entry = { kind: WORK_RECORD_OUTBOX_KIND, op, key, payload };
    setLocal(prev => [...prev.filter(x => x.key !== key), entry]);
    enqueueSave(WORK_RECORD_OUTBOX_KIND, op, key, payload);
  }, []);

  /**
   * 저장(새 기록이면 id 를 만든다). 입력에 문제가 있으면 안내 문구를 돌려주고 저장하지 않는다.
   * @returns {string|null} 오류 문구 또는 null
   */
  const saveRecord = useCallback((record) => {
    const normalized = normalizeWorkRecord({ ...record, id: record.id || newWorkRecordId() });
    const problem = validateWorkRecord(normalized);
    if (problem) return problem;
    const { pending, createdBy, createdAt, updatedAt, ...payload } = normalized;
    push('upsert', payload.id, payload);
    return null;
  }, [push]);

  const deleteRecord = useCallback((id) => push('delete', id), [push]);

  return {
    records: data.records,
    pendingIds: data.pendingIds,
    missing: server.missing,
    loading,
    error,
    reload: load,
    saveRecord,
    deleteRecord,
    pendingCount: queue.length
  };
}
