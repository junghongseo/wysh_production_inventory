// 원료 수불부 탭 (docs/material-ledger-design.md). 1단계: 재고 현황·알림, 입고, 기초 재고, 실사 조정, 기록 조회·정정,
// 월간 수불부(인쇄·엑셀), 원료 설정.
// 원료 목록은 rpc('material_catalog')(단가 없음). 입고 단가와 원료 설정은 원가 권한자만 본다.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../AuthContext';
import { useWysh } from '../WyshContext';
import { getTodayStr } from '../utils/date';
import { ledgerMaterials, ledgerStartDate, mergeCatalogSettings, ledgerAlerts, stocktakeReminder } from '../utils/materialLedger';
import useLedgerData from './ledger/useLedgerData';
import { publishLedgerAlertCount } from './ledger/useLedgerAlertCount';
import StockList from './ledger/StockList';
import ReceiptForm from './ledger/ReceiptForm';
import OpeningForm from './ledger/OpeningForm';
import StocktakeForm from './ledger/StocktakeForm';
import EntryList from './ledger/EntryList';
import MonthlyLedger from './ledger/MonthlyLedger';
import MaterialSettings from './ledger/MaterialSettings';
import LedgerAlerts from './ledger/LedgerAlerts';
import { Badge, hintStyle } from './ledger/ledgerUi';

export default function LedgerView({ onOpenPriceTable }) {
  const { can, user, profiles, profilesById } = useAuth();
  const { materialCosts, updateMaterialCost } = useWysh();
  const canSeePrices = can('recipes.cost');
  const canAdjust = can('ledger.adjust');
  const myId = user?.id || null;

  const { catalog: serverCatalog, lots, entries, prices, loading, error, reload, save, pendingCount } = useLedgerData({ canSeePrices });
  const [subTab, setSubTab] = useState('stock');
  const [showInactive, setShowInactive] = useState(false);
  const [openMaterialId, setOpenMaterialId] = useState(null);

  // 원가 권한자는 단가표(저장 대기 포함)의 설정을 바로 덮어 보인다
  const catalog = useMemo(
    () => mergeCatalogSettings(serverCatalog, canSeePrices ? materialCosts : []),
    [serverCatalog, canSeePrices, materialCosts]
  );
  const materials = useMemo(() => ledgerMaterials(catalog, { includeInactive: showInactive }), [catalog, showInactive]);
  // 입력 화면에서는 사용 중지 원료를 고를 수 없다
  const activeMaterials = useMemo(() => ledgerMaterials(catalog), [catalog]);
  const allLedgerMaterials = useMemo(() => ledgerMaterials(catalog, { includeInactive: true }), [catalog]);
  const startDate = useMemo(() => ledgerStartDate(entries), [entries]);

  const today = getTodayStr();
  const alerts = useMemo(() => ledgerAlerts(activeMaterials, lots, entries, today), [activeMaterials, lots, entries, today]);
  const reminder = useMemo(() => stocktakeReminder(entries, today), [entries, today]);

  useEffect(() => {
    if (!loading && !error) publishLedgerAlertCount(alerts.count);
  }, [alerts.count, loading, error]);

  // 입고 단가가 단가표와 다를 때 사용자가 "바꾸기"를 고르면 단가표를 고친다 (단가표 저장은 기존 경로)
  const handleUpdatePriceTable = useCallback((priceRow, price) => {
    updateMaterialCost({ ...priceRow, priceVatInclusive: Number(price), updatedAt: new Date().toISOString() });
  }, [updateMaterialCost]);

  const handleSaveSettings = useCallback((priceRow, patch) => {
    updateMaterialCost({ ...priceRow, ...patch });
  }, [updateMaterialCost]);

  const tabs = [
    { key: 'stock', label: '재고 현황', badge: alerts.count },
    { key: 'receipt', label: '입고 등록' },
    ...(canAdjust ? [{ key: 'opening', label: '기초 재고' }, { key: 'stocktake', label: '실사 조정', badge: reminder.due ? '!' : 0 }] : []),
    { key: 'entries', label: canAdjust ? '기록 조회·정정' : '기록 조회' },
    { key: 'monthly', label: '월간 수불부' },
    ...(canSeePrices ? [{ key: 'settings', label: '원료 설정' }] : [])
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div className="glass-card" style={{ padding: '18px', borderRadius: '16px', display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
        <div style={{ marginRight: 'auto' }}>
          <h2 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800 }}>원료 수불부</h2>
          <div style={{ ...hintStyle, display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            {startDate
              ? <span>수불부 시작일 <strong>{startDate}</strong></span>
              : <span>아직 기초 재고가 없습니다. {canAdjust ? '기초 재고부터 입력하세요.' : '정정·조정 권한자가 기초 재고를 입력하면 시작됩니다.'}</span>}
            {pendingCount > 0 && <Badge tone="warn">전송 대기 {pendingCount}건</Badge>}
          </div>
        </div>
        {canSeePrices && onOpenPriceTable && (
          <button type="button" className="btn-secondary" onClick={onOpenPriceTable}>단가표 열기</button>
        )}
        <button type="button" className="btn-secondary" onClick={reload} disabled={loading}>{loading ? '불러오는 중…' : '새로고침'}</button>
      </div>

      <div role="tablist" aria-label="수불부 메뉴" style={{ display: 'flex', gap: '6px', background: 'var(--bg-tertiary)', padding: '4px', borderRadius: '12px', width: 'fit-content', maxWidth: '100%', flexWrap: 'wrap' }}>
        {tabs.map(t => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={subTab === t.key}
            onClick={() => setSubTab(t.key)}
            style={{
              padding: '8px 14px', fontSize: '0.88rem', fontWeight: 700, borderRadius: '8px', border: 'none', cursor: 'pointer',
              display: 'inline-flex', gap: '6px', alignItems: 'center',
              background: subTab === t.key ? 'var(--bg-secondary)' : 'transparent',
              color: subTab === t.key ? 'var(--color-primary)' : 'var(--text-secondary)'
            }}
          >
            {t.label}
            {t.badge ? <Badge tone="warn">{t.badge}</Badge> : null}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="glass-card" style={{ padding: '14px 18px', borderRadius: '12px', color: '#b91c1c' }}>
          수불부를 불러오지 못했습니다: {error}
        </div>
      )}

      {subTab === 'stock' && (
        <>
          <LedgerAlerts
            alerts={alerts}
            reminder={reminder}
            canAdjust={canAdjust}
            onOpenStocktake={() => setSubTab('stocktake')}
            onOpenMaterial={setOpenMaterialId}
          />
          <StockList
            catalog={catalog}
            materials={materials}
            lots={lots}
            entries={entries}
            prices={prices}
            canSeePrices={canSeePrices}
            priceTable={materialCosts}
            myId={myId}
            onSave={save}
            onUpdatePriceTable={handleUpdatePriceTable}
            showInactive={showInactive}
            setShowInactive={setShowInactive}
            alerts={alerts}
            openId={openMaterialId}
            setOpenId={setOpenMaterialId}
          />
        </>
      )}
      {subTab === 'receipt' && (
        <ReceiptForm
          materials={activeMaterials}
          lots={lots}
          startDate={startDate}
          profiles={profiles}
          myId={myId}
          canSeePrices={canSeePrices}
          priceTable={materialCosts}
          onSave={save}
          onUpdatePriceTable={handleUpdatePriceTable}
        />
      )}
      {subTab === 'opening' && canAdjust && (
        <OpeningForm materials={activeMaterials} lots={lots} entries={entries} startDate={startDate} myId={myId} onSave={save} />
      )}
      {subTab === 'stocktake' && canAdjust && (
        <StocktakeForm materials={activeMaterials} lots={lots} entries={entries} startDate={startDate} reminder={reminder} myId={myId} onSave={save} />
      )}
      {subTab === 'entries' && (
        <EntryList
          catalog={catalog}
          materials={allLedgerMaterials}
          lots={lots}
          entries={entries}
          profilesById={profilesById}
          canAdjust={canAdjust}
          myId={myId}
          onSave={save}
        />
      )}
      {subTab === 'monthly' && (
        <MonthlyLedger materials={allLedgerMaterials} lots={lots} entries={entries} profilesById={profilesById} />
      )}
      {subTab === 'settings' && canSeePrices && (
        <MaterialSettings catalog={catalog} priceTable={materialCosts} lots={lots} onSave={handleSaveSettings} />
      )}
    </div>
  );
}
