// 수불부 탭 배지: 안전 재고 미만 원료 + 유통기한 임박 로트 수.
// 수불부 화면이 열려 있으면 그 화면이 계산한 값을 바로 알리고(publishLedgerAlertCount),
// 그 밖에는 탭 배지가 주기적으로(10분, 화면이 보일 때만) 직접 읽어 계산한다.
import { useEffect, useState } from 'react';
import { fetchMaterialCatalog, fetchMaterialLots, fetchMaterialLedgerEntries } from '../../services/supabaseService';
import { getTodayStr } from '../../utils/date';
import { mapCatalogRow, rowToLot, rowToEntry, ledgerMaterials, ledgerAlerts, mergeCatalogSettings } from '../../utils/materialLedger';

const REFRESH_MS = 10 * 60 * 1000;

let current = null;
const listeners = new Set();

export const publishLedgerAlertCount = (count) => {
  if (current === count) return;
  current = count;
  listeners.forEach(fn => fn(count));
};

const fetchCount = async (priceTable) => {
  const [catalog, lots, entries] = await Promise.all([fetchMaterialCatalog(), fetchMaterialLots(), fetchMaterialLedgerEntries()]);
  const materials = ledgerMaterials(mergeCatalogSettings(catalog.map(mapCatalogRow), priceTable));
  return ledgerAlerts(materials, lots.map(rowToLot), entries.map(rowToEntry), getTodayStr()).count;
};

/** enabled: 수불부 메뉴 권한이 있는지. priceTable: 단가표(원가 권한자만, 설정을 바로 반영) */
export default function useLedgerAlertCount(enabled, priceTable = []) {
  const [count, setCount] = useState(current || 0);

  useEffect(() => {
    if (!enabled) return undefined;
    const onChange = (n) => setCount(n || 0);
    listeners.add(onChange);
    let cancelled = false;
    const refresh = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      fetchCount(priceTable)
        .then(n => { if (!cancelled) publishLedgerAlertCount(n); })
        .catch(e => console.warn('Ledger alert count failed:', e));
    };
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => { cancelled = true; clearInterval(timer); listeners.delete(onChange); };
    // priceTable 이 바뀔 때마다 다시 읽지 않는다 (수불부 화면이 열려 있으면 그 화면이 바로 알린다)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  return enabled ? count : 0;
}
