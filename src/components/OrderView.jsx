import React, { useState, useMemo, useCallback } from 'react';
import { useWysh } from '../WyshContext';
import { useAuth } from '../AuthContext';
import { getLocalTodayStr } from '../utils/shippingChartUtils';
import { shippingPlanId, usageStatus } from '../utils/materialLedger';
import { unmappedOrderNames, buildMappings, suggestShippingUsage, shippingResaveChangedIds } from '../utils/shippingPackaging';
import OrderUploadSection from './orders/OrderUploadSection';
import DailyChartViewerSection from './orders/DailyChartViewerSection';
import ShipmentAnalyticsSection from './orders/ShipmentAnalyticsSection';
import OrderItemMappingPrompt from './orders/OrderItemMappingPrompt';
import UsageConfirmLauncher from './ledger/UsageConfirmLauncher';
import useShippingPackData from './ledger/useShippingPackData';
import { useLedgerStatus } from './ledger/ledgerStatusStore';

const OrderView = () => {
  const { shippingCharts, saveShippingChart, deleteShippingChart, products, materialCosts } = useWysh();
  const { can, user } = useAuth();
  // 출고 포장재 확정은 주문 + 수불부 권한자만 (설계 문서 5장). 이 탭에 들어왔으면 주문 권한은 있다.
  const canConfirmPacking = can('menu.ledger');

  // Local-time safe today string
  const todayStr = useMemo(() => getLocalTodayStr(), []);

  // Section 2 (Daily Viewer) selected date — also set by Section 1 after reflecting a chart
  const [selectedViewDate, setSelectedViewDate] = useState(todayStr);

  // 3단계: 주문 상품명 연결표, 수불부 시작일·확정 기록
  const pack = useShippingPackData();
  const ledger = useLedgerStatus(canConfirmPacking, can('recipes.cost') ? materialCosts : undefined);
  const [mappingPrompt, setMappingPrompt] = useState(null); // { names, chart, resolve }
  const [packingTarget, setPackingTarget] = useState(null);

  // 저장 직후 포장재 확정 화면: 수불부 시작일 이후·오늘까지의 출고표일 때
  // - 아직 확정하지 않음 → 확정 화면
  // - 확정한 날을 다시 저장해 포장재 제안값이 바뀜 → 재저장 정정 화면 (설계 문서 8장 PR J)
  // - 바뀐 것이 없음 → 일부 미확정이면 확정 화면, 다 확정했으면 묻지 않는다
  // 수불부·포장 규칙을 아직 못 읽었으면 화면이 읽은 뒤 정한다(mode 'auto').
  const openPackingConfirm = useCallback((chart) => {
    if (!canConfirmPacking || !chart?.date || chart.date > todayStr) return;
    const base = { planId: shippingPlanId(chart.date), source: 'shipping', chartDate: chart.date, seq: Date.now() };
    if (!ledger.loaded || !pack.loaded) { setPackingTarget({ ...base, mode: 'auto' }); return; }
    if (!ledger.startDate || chart.date < ledger.startDate) return;
    const status = usageStatus(base.planId, 'shipping', ledger.confirmations);
    if (status.state === 'none') { setPackingTarget(base); return; }
    const suggestion = suggestShippingUsage(chart, { boxRules: pack.rules, mappings: pack.mappings, catalog: ledger.catalog });
    if (shippingResaveChangedIds(status, suggestion).length > 0) { setPackingTarget({ ...base, mode: 'resave' }); return; }
    if (status.state === 'partial') setPackingTarget(base);
  }, [canConfirmPacking, todayStr, ledger, pack.loaded, pack.rules, pack.mappings]);

  const finishSave = useCallback((chart) => {
    saveShippingChart(chart);
    openPackingConfirm(chart);
  }, [saveShippingChart, openPackingConfirm]);

  /** 영역 1의 "공식 출고표로 반영하기": 연결표에 없는 상품명이 있으면 먼저 묻는다. 저장했으면 true */
  const handleSaveNewChart = useCallback((chart) => new Promise(resolve => {
    const names = pack.loaded && !pack.missing.mappings ? unmappedOrderNames(chart.results, pack.mappings) : [];
    if (names.length === 0) {
      finishSave(chart);
      resolve(true);
      return;
    }
    setMappingPrompt({ names, chart, resolve });
  }), [pack.loaded, pack.missing.mappings, pack.mappings, finishSave]);

  const closePrompt = (save, forms = null) => {
    const { chart, resolve } = mappingPrompt;
    setMappingPrompt(null);
    if (forms) pack.saveMappings(buildMappings(forms, { userId: user?.id || null }));
    if (save) finishSave(chart);
    resolve(save);
  };

  return (
    <div className="inventory-layout" style={{ width: '100%', maxWidth: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '24px' }}>

      {/* 상단 2열 레이아웃: 좌측 (영역 1: 업로드 및 정리) / 우측 (영역 2: 일별 출고표 조회 및 인쇄) */}
      <div
        style={{
          display: 'grid',
          // 휴대폰 폭(360px 미만)에서는 한 열이 화면 폭을 넘지 않게 한다
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))',
          gap: '24px',
          alignItems: 'start'
        }}
      >
        <OrderUploadSection
          todayStr={todayStr}
          shippingCharts={shippingCharts}
          saveShippingChart={handleSaveNewChart}
          onReflected={setSelectedViewDate}
        />

        <DailyChartViewerSection
          shippingCharts={shippingCharts}
          saveShippingChart={saveShippingChart}
          deleteShippingChart={deleteShippingChart}
          selectedViewDate={selectedViewDate}
          setSelectedViewDate={setSelectedViewDate}
        />
      </div>

      {/* 하단 1열 전폭 레이아웃 (영역 3: 출고 동향 & 수량별 비중 분석 차트) */}
      <ShipmentAnalyticsSection shippingCharts={shippingCharts} />

      {mappingPrompt && (
        <OrderItemMappingPrompt
          names={mappingPrompt.names}
          products={products}
          onSubmit={(forms) => closePrompt(true, forms)}
          onSkip={() => closePrompt(true)}
          onCancel={() => closePrompt(false)}
        />
      )}
      <UsageConfirmLauncher target={packingTarget} onClose={() => setPackingTarget(null)} />
    </div>
  );
};

export default OrderView;
