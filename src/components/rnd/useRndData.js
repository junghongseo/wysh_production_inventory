// 제품 개발 탭 데이터: 전체 동기화(WyshContext)에 넣지 않고 탭을 열 때 서버에서 읽는다 (수불부 useLedgerData 와 같은 방식).
// 저장·삭제는 저장 대기열(outbox)을 거치고, 보내기 전·보내는 중인 항목은 서버 값 위에 덮어 보여 준다.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchRndData, fetchMaterialCatalog } from '../../services/supabaseService';
import { enqueueSave, getOutbox, subscribeOutbox } from '../../services/outbox';
import { mapCatalogRow } from '../../utils/materialLedger';
import {
  rowToProject, rowToVersion, rowToFeedback, countFeedbackByVersion, groupFeedbackByVersion,
  applyPendingRnd, applyPendingFeedback, RND_OUTBOX_KINDS
} from '../../utils/rnd';
import { refreshTastingRequests } from './tastingStore';

const EMPTY = { projects: [], versions: [], feedback: [], missing: false };

export const newRndId = () => (typeof crypto !== 'undefined' && crypto.randomUUID
  ? crypto.randomUUID()
  // uuid 열이라 형식을 맞춘다 (crypto.randomUUID 가 없는 오래된 브라우저)
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  }));

const rndQueue = () => getOutbox().filter(e => RND_OUTBOX_KINDS[e.kind]);

/**
 * @param {{ useCatalog: boolean }} options useCatalog: 원가 권한이 없어 원재료 목록을 material_catalog() 로 읽는다
 */
export default function useRndData({ useCatalog }) {
  const [server, setServer] = useState(EMPTY);
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  // 이 화면에서 저장한 항목 (대기열에서 빠진 뒤 서버 조회에 들어올 때까지 계속 보여 준다)
  const [local, setLocal] = useState([]);
  const [queue, setQueue] = useState(rndQueue);
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setLoading(true);
    try {
      const [data, catalogRows] = await Promise.all([
        fetchRndData(),
        useCatalog ? fetchMaterialCatalog() : Promise.resolve([])
      ]);
      if (seq !== loadSeq.current) return;
      setServer({
        projects: data.projects.map(rowToProject),
        versions: data.versions.map(rowToVersion),
        feedback: data.feedback.map(rowToFeedback),
        missing: data.missing
      });
      setCatalog(catalogRows.map(mapCatalogRow));
      const pendingKeys = new Set(rndQueue().map(e => `${e.kind}:${e.key}`));
      setLocal(prev => prev.filter(x => pendingKeys.has(`${x.kind}:${x.key}`)));
      setError(null);
      // 개발 탭을 열 때 상단 시식 요청 배지도 다시 센다
      refreshTastingRequests();
    } catch (e) {
      if (seq !== loadSeq.current) return;
      console.error('R&D fetch failed:', e);
      setError(e?.message || '개발 기록을 불러오지 못했습니다.');
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [useCatalog]);

  useEffect(() => { load(); }, [load]);

  // 대기열이 줄면(전송 완료·포기) 서버 값을 다시 읽는다
  useEffect(() => {
    let prevCount = rndQueue().length;
    let timer = null;
    const unsubscribe = subscribeOutbox(() => {
      const next = rndQueue();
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
    const queuedKeys = new Set(queue.map(e => `${e.kind}:${e.key}`));
    const sent = local.filter(x => !queuedKeys.has(`${x.kind}:${x.key}`));
    const all = [...sent, ...queue];
    const merged = applyPendingRnd(server, all);
    const { feedback } = applyPendingFeedback(server.feedback, all);
    return { ...merged, feedbackByVersion: groupFeedbackByVersion(feedback), feedbackCounts: countFeedbackByVersion(feedback) };
  }, [server, queue, local]);

  const push = useCallback((kind, op, key, payload = null) => {
    const entry = { kind, op, key, payload };
    setLocal(prev => [...prev.filter(x => !(x.kind === kind && x.key === key)), entry]);
    enqueueSave(kind, op, key, payload);
  }, []);

  const saveProject = useCallback((project) => push('rndProject', 'upsert', project.id, project), [push]);
  const deleteProject = useCallback((id) => push('rndProject', 'delete', id), [push]);
  const saveVersion = useCallback((version) => push('rndVersion', 'upsert', version.id, version), [push]);
  const deleteVersion = useCallback((id) => push('rndVersion', 'delete', id), [push]);
  // R3: 시식 요청 열기·마감. 열기·마감이 한 항목으로 합쳐지지 않게 상태를 키에 넣는다
  const setTasting = useCallback((version, status) => push('rndTasting', 'upsert', `${version.id}:${status}`, {
    versionId: version.id, projectId: version.projectId, status
  }), [push]);
  // R4: 배합표 등록. 제품 추가(WyshContext.addProduct → product 대기열) 뒤에 불러야 외래 키가 맞는다
  const registerProduct = useCallback((projectId, productId) => push('rndRegister', 'upsert', projectId, { projectId, productId }), [push]);

  return {
    projects: data.projects,
    versions: data.versions,
    pendingIds: data.pendingIds,
    feedbackCounts: data.feedbackCounts,
    feedbackByVersion: data.feedbackByVersion,
    missing: server.missing,
    catalog,
    loading,
    error,
    reload: load,
    saveProject,
    deleteProject,
    saveVersion,
    deleteVersion,
    setTasting,
    registerProduct,
    pendingCount: queue.length
  };
}
