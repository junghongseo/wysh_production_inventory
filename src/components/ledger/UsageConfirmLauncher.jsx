// 원료 사용 확정 화면 열기: 계획·출처(·리포트)만 받아 제안값 계산 방법과 문구를 정한다.
// 리포트 화면(발효·병입), 캘린더(반제품), 수불부 탭의 "사용량 미확정" 목록이 함께 쓴다.
// 제안값은 배합 데이터가 있으면 앱에서, 없으면 서버가 원료별 합계만 계산한다 (설계 문서 7장).
import React, { useCallback, useMemo } from 'react';
import { useAuth } from '../../AuthContext';
import { useWysh } from '../../WyshContext';
import { suggestUsageFor, shippingUsagePlan, isShippingPlanId, SHIPPING_PLAN_PREFIX } from '../../utils/materialLedger';
import { suggestShippingUsage } from '../../utils/shippingPackaging';
import { usageSuggestSource } from '../../utils/permissions';
import { fetchUsageSuggestion } from '../../services/supabaseService';
import UsageConfirmModal from './UsageConfirmModal';
import ShippingResaveModal from './ShippingResaveModal';
import useShippingPackData from './useShippingPackData';

const TITLES = {
  fermentation: '발효 리포트 · 원료 사용 확정',
  bottling: '병입 리포트 · 부자재 사용 확정',
  semi: '반제품 생산 · 원료 사용 확정',
  shipping: '출고표 · 포장재 사용 확정',
  shippingResave: '출고표 재저장 · 포장재 사용량 정정'
};

/**
 * target: { planId, source: 'fermentation' | 'bottling' | 'semi', reportId? }
 *       | { planId: 'shipping:날짜', source: 'shipping', chartDate, mode? } | null
 *   mode (출고표): 없음 = 확정 화면, 'resave' = 재저장 정정 화면(PR J),
 *                  'auto' = 수불부를 아직 못 읽어 정정·확정·닫기 중 무엇을 할지 화면이 정한다
 */
export default function UsageConfirmLauncher({ target, onClose }) {
  if (target?.source === 'shipping') return <ShippingUsageLauncher target={target} onClose={onClose} />;
  return <ProductionUsageLauncher target={target} onClose={onClose} />;
}

/**
 * 출고표 포장재 (설계 문서 5장, 8장 3단계 PR I). 계산에 배합이 필요 없어 늘 앱에서 계산한다(서버 함수 없음).
 * 출고표는 주문 권한자만 읽으므로 주문 + 수불부 권한자만 연다.
 */
function ShippingUsageLauncher({ target, onClose }) {
  const { can } = useAuth();
  const { shippingCharts } = useWysh();
  const allowed = can('menu.ledger') && can('menu.orders');
  const chartDate = target.chartDate || (isShippingPlanId(target.planId) ? target.planId.slice(SHIPPING_PLAN_PREFIX.length) : '');
  const chart = useMemo(() => shippingCharts.find(c => c.date === chartDate) || null, [shippingCharts, chartDate]);
  const plan = useMemo(() => shippingUsagePlan(chart), [chart]);
  const pack = useShippingPackData({ enabled: allowed });
  const suggest = useCallback(
    (catalog) => suggestShippingUsage(chart, { boxRules: pack.rules, mappings: pack.mappings, catalog }),
    [chart, pack.rules, pack.mappings]
  );
  if (!allowed || !plan) return null;
  const suggestPending = !pack.loaded && !pack.error;
  const renderConfirm = () => (
    <UsageConfirmModal
      key={plan.id}
      isOpen
      onClose={onClose}
      plan={plan}
      planLabel={plan.name}
      source="shipping"
      sourceId={chart.date}
      defaultDate={chart.date}
      suggest={suggest}
      suggestPending={suggestPending}
      title={TITLES.shipping}
    />
  );
  if (target.mode !== 'resave' && target.mode !== 'auto') return renderConfirm();
  return (
    <ShippingResaveModal
      key={`resave:${plan.id}:${target.seq || 0}`}
      plan={plan}
      chartDate={chart.date}
      suggest={suggest}
      suggestPending={suggestPending}
      mode={target.mode}
      renderConfirm={renderConfirm}
      onClose={onClose}
      title={TITLES.shippingResave}
    />
  );
}

function ProductionUsageLauncher({ target, onClose }) {
  const { profile } = useAuth();
  const { plans, products, reports } = useWysh();
  const suggestSource = usageSuggestSource(profile);
  const planId = target?.planId;
  const reportId = target?.reportId || null;
  const source = target?.source || 'fermentation';
  const plan = useMemo(() => (planId ? plans.find(p => p.id === planId) || null : null), [planId, plans]);
  const report = useMemo(() => (reportId ? reports.find(r => r.id === reportId) || null : null), [reportId, reports]);

  const suggest = useCallback(
    (catalog) => suggestUsageFor(source, { plan, report, products, catalog }),
    [source, plan, report, products]
  );
  const fetchSuggestion = useCallback(
    () => fetchUsageSuggestion(source === 'semi' ? { source, planId } : { source, planId, reportId }),
    [source, planId, reportId]
  );

  if (!target || !suggestSource) return null;
  return (
    <UsageConfirmModal
      key={`${source}:${planId || ''}:${reportId || ''}`}
      isOpen={!!plan}
      onClose={onClose}
      plan={plan}
      planLabel={plan?.name}
      source={source}
      sourceId={source === 'semi' ? null : reportId}
      defaultDate={source === 'bottling' ? plan?.bottlingDate : undefined}
      suggest={suggestSource === 'local' ? suggest : null}
      fetchSuggestion={suggestSource === 'server' ? fetchSuggestion : null}
      title={TITLES[source] || TITLES.fermentation}
    />
  );
}
