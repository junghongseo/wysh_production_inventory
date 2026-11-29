// 수불부 탭 데이터: 전체 동기화(WyshContext)에 넣지 않고 탭을 열 때 서버에서 읽는다.
// 저장은 저장 대기열(outbox)을 거치고, 보내기 전·보내는 중인 항목은 서버 값 위에 덮어 보여 준다.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchMaterialCatalog, fetchMaterialLots, fetchMaterialLedgerEntries, fetchMaterialLotPrices,
  fetchMaterialUsageConfirmations
} from '../../services/supabaseService';
import { enqueueSave, getOutbox, subscribeOutbox } from '../../services/outbox';
import { publishLedgerSnapshot } from './ledgerStatusStore';
import {
  mapCatalogRow, rowToLot, rowToEntry, rowToLotPrice, rowToConfirmation, applyPendingLedger, LEDGER_OUTBOX_KINDS
} from '../../utils/materialLedger';

const EMPTY = { catalog: [], lots: [], entries: [], prices: [], confirmations: [] };

const newIdFor = (prefix) => () => {
  const rand = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`;
};

export const newLedgerId = newIdFor('ml');

const ledgerQueue = () => getOutbox().filter(e => LEDGER_OUTBOX_KINDS[e.kind]);

export default function useLedgerData({ canSeePrices }) {
  const [server, setServer] = useState(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  // 이 화면에서 저장한 항목 (대기열에서 빠진 뒤 서버 조회에 들어올 때까지 계속 보여 준다)
  const [local, setLocal] = useState([]);
  const [queue, setQueue] = useState(ledgerQueue);
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setLoading(true);
    try {
      const [catalog, lots, entries, prices, confirmations] = await Promise.all([
        fetchMaterialCatalog(),
        fetchMaterialLots(),
        fetchMaterialLedgerEntries(),
        canSeePrices ? fetchMaterialLotPrices() : Promise.resolve([]),
        fetchMaterialUsageConfirmations()
      ]);
      if (seq !== loadSeq.current) return;
      const next = {
        catalog: catalog.map(mapCatalogRow),
        lots: lots.map(rowToLot),
        entries: entries.map(rowToEntry),
        prices: prices.map(rowToLotPrice),
        confirmations: confirmations.map(rowToConfirmation)
      };
      setServer(next);
      // 탭 배지·미확정 표시도 방금 읽은 값으로 바로 바꾼다
      publishLedgerSnapshot(next);
      // 서버에 들어갔거나 버려진(대기열에 없는) 항목은 더 덮어 보이지 않는다
      const pendingKeys = new Set(ledgerQueue().map(e => e.key));
      setLocal(prev => prev.filter(x => pendingKeys.has(x.key)));
      setError(null);
    } catch (e) {
      if (seq !== loadSeq.current) return;
      console.error('Ledger fetch failed:', e);
      setError(e?.message || '수불부를 불러오지 못했습니다.');
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [canSeePrices]);

  useEffect(() => { load(); }, [load]);

  // 대기열이 줄면(전송 완료·포기) 서버 값을 다시 읽는다
  useEffect(() => {
    let prevCount = ledgerQueue().length;
    let timer = null;
    const unsubscribe = subscribeOutbox(() => {
      const next = ledgerQueue();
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
    // 덮어 보인 항목은 pending: true (아직 서버 조회 결과에 없음)
    const merged = applyPendingLedger(server, [...queue, ...local]);
    return { catalog: server.catalog, ...merged };
  }, [server, queue, local]);

  /**
   * 로트·기록·단가·사용 확정을 저장 대기열에 넣는다. 순서: 로트 → 기록 → 단가 → 사용 확정 (외래 키, 확정은 기록 뒤).
   * items: [{ kind: 'ledgerLot' | 'ledgerEntry' | 'ledgerLotPrice' | 'ledgerUsageConfirmation', payload }]
   */
  const save = useCallback((items) => {
    const order = { ledgerLot: 0, ledgerEntry: 1, ledgerLotPrice: 2, ledgerUsageConfirmation: 3 };
    const sorted = items.slice().sort((a, b) => order[a.kind] - order[b.kind]);
    const entries = sorted.map(({ kind, payload }) => ({ kind, key: payload.id, op: 'upsert', payload }));
    setLocal(prev => [...prev, ...entries]);
    entries.forEach(e => enqueueSave(e.kind, 'upsert', e.key, e.payload));
  }, []);

  const pendingCount = queue.length;

  return { ...data, loading, error, reload: load, save, pendingCount };
}
