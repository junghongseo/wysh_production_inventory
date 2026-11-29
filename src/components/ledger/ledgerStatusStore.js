// 수불부 상태 공용 저장소: 탭 배지(알림·미확정), 리포트·캘린더의 미확정 표시가 함께 쓴다 (설계 문서 8장 PR G).
// 수불부 데이터는 전체 동기화(WyshContext)·localStorage 에 넣지 않는다. 대신 여기서 한 번 읽어 여러 화면이 나눠 쓴다.
// - 쓰는 화면이 하나라도 있으면 10분마다(화면이 보일 때만) 원료 목록·로트·기록·확정 기록을 읽는다.
// - 수불부 탭·확정 화면이 수불부를 읽으면(useLedgerData) 그 값을 바로 넣는다(publishLedgerSnapshot).
// - 저장 대기열의 수불부 항목은 덮어 보이고, 대기열이 줄면(전송 완료) 다시 읽는다.
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useWysh } from '../../WyshContext';
import { useAuth } from '../../AuthContext';
import {
  fetchMaterialCatalog, fetchMaterialLots, fetchMaterialLedgerEntries, fetchMaterialUsageConfirmations
} from '../../services/supabaseService';
import { getOutbox, subscribeOutbox } from '../../services/outbox';
import { getTodayStr } from '../../utils/date';
import {
  mapCatalogRow, rowToLot, rowToEntry, rowToConfirmation, applyPendingLedger, LEDGER_OUTBOX_KINDS,
  ledgerMaterials, ledgerAlerts, ledgerStartDate, mergeCatalogSettings, pendingUsages, summarizePendingUsages
} from '../../utils/materialLedger';

const REFRESH_MS = 10 * 60 * 1000;
const NO_PRICES = [];
const NO_CHARTS = [];
const NO_CATALOG = [];

let snapshot = null; // { catalog, lots, entries, confirmations } — 서버 값 (화면 객체)
let version = 0;
const listeners = new Set();
let inflight = null;
let users = 0;
let timer = null;
let unsubscribeOutbox = null;
let refreshTimer = null;

const emit = () => { version += 1; listeners.forEach(fn => fn()); };

const ledgerQueue = () => getOutbox().filter(e => LEDGER_OUTBOX_KINDS[e.kind]);

/** 수불부를 읽은 화면이 서버 값을 알린다 (catalog·lots·entries·confirmations 는 화면 객체) */
export const publishLedgerSnapshot = ({ catalog = [], lots = [], entries = [], confirmations = [] }) => {
  snapshot = { catalog, lots, entries, confirmations };
  emit();
};

export const refreshLedgerSnapshot = () => {
  if (inflight) return inflight;
  inflight = Promise.all([fetchMaterialCatalog(), fetchMaterialLots(), fetchMaterialLedgerEntries(), fetchMaterialUsageConfirmations()])
    .then(([catalog, lots, entries, confirmations]) => {
      publishLedgerSnapshot({
        catalog: catalog.map(mapCatalogRow),
        lots: lots.map(rowToLot),
        entries: entries.map(rowToEntry),
        confirmations: confirmations.map(rowToConfirmation)
      });
    })
    .catch(e => console.warn('Ledger status fetch failed:', e))
    .finally(() => { inflight = null; });
  return inflight;
};

const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';

const start = () => {
  users += 1;
  if (users > 1) return;
  if (visible()) refreshLedgerSnapshot();
  timer = setInterval(() => { if (visible()) refreshLedgerSnapshot(); }, REFRESH_MS);
  let prevCount = ledgerQueue().length;
  unsubscribeOutbox = subscribeOutbox(() => {
    const count = ledgerQueue().length;
    if (count !== prevCount) emit();
    if (count < prevCount) {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(refreshLedgerSnapshot, 400);
    }
    prevCount = count;
  });
};

const stop = () => {
  users -= 1;
  if (users > 0) return;
  clearInterval(timer);
  clearTimeout(refreshTimer);
  if (unsubscribeOutbox) unsubscribeOutbox();
  timer = null;
  unsubscribeOutbox = null;
  // 로그아웃·권한 해제 뒤 다른 사람에게 남은 값을 보이지 않게 비운다
  snapshot = null;
};

const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const getVersion = () => version;

/**
 * 수불부 상태 (서버 값 + 저장 대기 항목).
 * enabled: 수불부 메뉴 권한. priceTable: 단가표(원가 권한자만, 수불부 설정을 바로 반영).
 * @returns {{ loaded:boolean, startDate:string|null, confirmations:object[], alertCount:number, catalog:object[] }}
 *   catalog: 원료 목록(단가 없음, 수불부 설정 반영) — 출고표 재저장 때 포장재 제안값을 다시 계산하는 데 쓴다
 */
export function useLedgerStatus(enabled, priceTable = NO_PRICES) {
  const v = useSyncExternalStore(subscribe, getVersion);
  useEffect(() => {
    if (!enabled) return undefined;
    start();
    return stop;
  }, [enabled]);
  const today = getTodayStr();
  return useMemo(() => {
    if (!enabled || !snapshot) return { loaded: false, startDate: null, confirmations: [], alertCount: 0, catalog: NO_CATALOG };
    const merged = applyPendingLedger(snapshot, ledgerQueue());
    const catalog = mergeCatalogSettings(snapshot.catalog, priceTable);
    const materials = ledgerMaterials(catalog);
    return {
      loaded: true,
      startDate: ledgerStartDate(merged.entries),
      confirmations: merged.confirmations,
      alertCount: ledgerAlerts(materials, merged.lots, merged.entries, today).count,
      catalog
    };
    // v: 저장소가 바뀔 때마다 다시 계산
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, v, priceTable, today]);
}

/**
 * 사용량 미확정 목록 (계획·리포트는 전체 동기화 값, 시작일·확정 기록은 수불부 상태).
 * @returns {{ list, count, bySource, stateByKey, loaded, startDate, confirmations, alertCount }}
 */
export function usePendingUsages(enabled, priceTable = NO_PRICES) {
  const { plans, reports, shippingCharts } = useWysh();
  const { can } = useAuth();
  // 출고표 포장재(3단계): 출고표는 주문 권한자만 읽으므로 주문 + 수불부 권한자에게만 센다
  const charts = can('menu.orders') ? shippingCharts : NO_CHARTS;
  const status = useLedgerStatus(enabled, priceTable);
  const today = getTodayStr();
  return useMemo(() => {
    const list = status.loaded
      ? pendingUsages({ plans, reports, confirmations: status.confirmations, startDate: status.startDate, today, shippingCharts: charts })
      : [];
    return { ...status, list, ...summarizePendingUsages(list) };
  }, [status, plans, reports, charts, today]);
}
