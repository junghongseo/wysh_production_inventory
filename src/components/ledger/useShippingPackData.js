// 출고 포장재 데이터 (설계 문서 5장): 박스 규칙표 + 주문 상품명 연결표.
// 전체 동기화에 넣지 않고 쓰는 화면(수불부 탭 출고 포장 규칙, 주문 정리 탭, 포장재 확정 화면)에서 읽는다.
// 저장은 저장 대기열(shippingPackRule, orderItemMapping)을 거치고, 대기 중인 항목은 서버 값 위에 덮어 보인다.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchShippingPackRules, fetchOrderItemMappings } from '../../services/supabaseService';
import { enqueueSave, getOutbox, subscribeOutbox } from '../../services/outbox';
import {
  rowToBoxRule, rowToMapping, applyPendingBoxRules, applyPendingMappings, orderNameKey
} from '../../utils/shippingPackaging';

const RULE_KIND = 'shippingPackRule';
const MAPPING_KIND = 'orderItemMapping';
const pendingOf = (kind) => getOutbox().filter(e => e.kind === kind && e.op === 'upsert' && e.payload).map(e => e.payload);
const pendingAll = () => ({ rules: pendingOf(RULE_KIND), mappings: pendingOf(MAPPING_KIND) });

/**
 * @returns {{ rules, mappings, missing: { rules: boolean, mappings: boolean }, loaded, loading, error, reload, saveRule, saveMappings }}
 *   missing: 표가 아직 서버에 없음 (3단계 마이그레이션 전)
 */
export default function useShippingPackData({ enabled = true } = {}) {
  const [server, setServer] = useState({ rules: [], mappings: [] });
  const [missing, setMissing] = useState({ rules: false, mappings: false });
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(pendingAll);
  // 대기열에서 빠진(전송 끝난) 항목: 다시 읽은 서버 값에 들어올 때까지 계속 덮어 보인다 (그사이 연결이 잠깐 빠져 보이지 않게)
  const [sent, setSent] = useState({ rules: [], mappings: [] });

  const load = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    try {
      const [rules, mappings] = await Promise.all([fetchShippingPackRules(), fetchOrderItemMappings()]);
      setServer({ rules: rules.rows.map(rowToBoxRule), mappings: mappings.rows.map(rowToMapping) });
      setSent({ rules: [], mappings: [] });
      setMissing({ rules: rules.missing, mappings: mappings.missing });
      setError(null);
      setLoaded(true);
    } catch (e) {
      console.error('Shipping pack data fetch failed:', e);
      setError(e?.message || '출고 포장 규칙을 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => { load(); }, [load]);

  // 대기열이 줄면(전송 완료·포기) 다시 읽는다
  useEffect(() => {
    if (!enabled) return undefined;
    const countOf = (p) => p.rules.length + p.mappings.length;
    let prev = countOf(pendingAll());
    let timer = null;
    let last = pendingAll();
    const unsubscribe = subscribeOutbox(() => {
      const next = pendingAll();
      const left = (list, nextList, keyOf) => list.filter(x => !nextList.some(y => keyOf(y) === keyOf(x)));
      const goneRules = left(last.rules, next.rules, r => r.id);
      const goneMappings = left(last.mappings, next.mappings, m => orderNameKey(m.orderName));
      if (goneRules.length || goneMappings.length) {
        setSent(prevSent => ({ rules: [...prevSent.rules, ...goneRules], mappings: [...prevSent.mappings, ...goneMappings] }));
      }
      last = next;
      setPending(next);
      const count = countOf(next);
      if (count < prev) { clearTimeout(timer); timer = setTimeout(load, 400); }
      prev = count;
    });
    return () => { unsubscribe(); clearTimeout(timer); };
  }, [enabled, load]);

  const rules = useMemo(
    () => applyPendingBoxRules(server.rules, [...sent.rules, ...pending.rules]),
    [server.rules, sent.rules, pending.rules]
  );
  const mappings = useMemo(
    () => applyPendingMappings(server.mappings, [...sent.mappings, ...pending.mappings]),
    [server.mappings, sent.mappings, pending.mappings]
  );
  const saveRule = useCallback((rule) => enqueueSave(RULE_KIND, 'upsert', rule.id, rule), []);
  const saveMappings = useCallback((list) => {
    list.forEach(m => enqueueSave(MAPPING_KIND, 'upsert', orderNameKey(m.orderName), { ...m, orderName: orderNameKey(m.orderName) }));
  }, []);

  return { rules, mappings, missing, loaded, loading, error, reload: load, saveRule, saveMappings };
}
