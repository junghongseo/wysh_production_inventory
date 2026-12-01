import React, { useState, useMemo, useCallback } from 'react';
import { useWysh } from '../WyshContext';
import { formatYmd, getTodayStr, addDays } from '../utils/date';
import { getBaseRatio, resolveBaseProduct, baseYogurtToMilkLiters } from '../utils/baseYogurt';
import { useAuth } from '../AuthContext';
import { calculateItemStock } from '../utils/stockUtils';
import useIsMobile from '../hooks/useIsMobile';
import CalendarMobileAgenda from './calendar/CalendarMobileAgenda';
import UsageConfirmLauncher from './ledger/UsageConfirmLauncher';
import { usePendingUsages } from './ledger/ledgerStatusStore';
import { usageStatus } from '../utils/materialLedger';
import { usageSuggestSource, resolveWorkerName } from '../utils/permissions';
import useWorkRecords from './workRecords/useWorkRecords';
import WorkRecordModal from './workRecords/WorkRecordModal';
import WorkRecordChip, { WorkRecordMoreChip } from './workRecords/WorkRecordChip';
import WorkRecordsDaySection from './workRecords/WorkRecordsDaySection';
import { loadShowWorkRecords, saveShowWorkRecords } from './workRecords/workRecordsPrefs';
import ConfirmModal from './modals/ConfirmModal';
import { recordsOnDate, sortWorkRecords, workRecordLabel, canEditWorkRecord } from '../utils/workRecords';

// 달력 한 칸에 보여 줄 근무 기록 칩 수 (나머지는 +N, 설계 Q7)
const WORK_CHIPS_PER_CELL = 2;

const EVENT_COLORS = ['blue', 'black', 'purple', 'brown', 'indigo', 'orange', 'red', 'pink', 'teal', 'green', 'gray', 'yellow'];

// 달력 일정 블록 색 (달력 칸과 모바일 목록이 같은 색을 쓴다)
export const getEventColor = (prod, prodName, planIdx) => {
  const color = prod?.color;
  if (prodName.includes('머드') && (!color || color === 'blue')) return 'black';
  if (prodName.includes('위시') && (!color || color === 'black')) return 'blue';
  return color || EVENT_COLORS[planIdx % EVENT_COLORS.length];
};

const CalendarView = ({ 
  selectedPlan, 
  setSelectedPlan, 
  onOpenRegisterModal, 
  onOpenEditModal, 
  onOpenRecipeDrawer, 
  onDeletePlan,
  onOpenNoteModal
}) => {
  const { can, profile, profiles, profilesById } = useAuth();
  // 원료 수불부: 반제품 계획의 원료 사용 확정 (반제품 계획에는 리포트가 없어 계획 상세의 버튼으로 연다).
  // 제안값은 배합 데이터가 있으면 앱에서, 없으면 서버가 원료별 합계만 계산한다 (설계 문서 7장).
  const usageSource = usageSuggestSource(profile);
  const [usagePlanId, setUsagePlanId] = useState(null);
  // 사용량 미확정 반제품 계획 표시 (수불부 권한자만, 설계 문서 8장 PR G)
  const pendingUsage = usePendingUsages(usageSource !== null);
  const semiUsageState = (planId) => pendingUsage.stateByKey.get(`${planId}:semi`) || null;
  const canManagePlans = can('calendar.plans');
  const canViewRecipe = can('calendar.recipe');
  const canEditNotes = can('calendar.notes');
  const { plans, products, inventory, reports, calendarNotes } = useWysh();
  const isMobile = useIsMobile();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDateNote, setSelectedDateNote] = useState(null);
  const [selectedDate, setSelectedDate] = useState(null);
  const [selectedSubProductId, setSelectedSubProductId] = useState('ALL');
  const [scheduleTypeFilter, setScheduleTypeFilter] = useState('ALL'); // 'ALL' | 'yogurt' | 'sub'

  // 근무 기록 (docs/work-records-design.md): 모든 활성 팀원이 읽고 쓴다. 수정·삭제는 본인과 관리자만.
  const workRecords = useWorkRecords({ enabled: !!profile?.is_active });
  const [showWorkRecords, setShowWorkRecords] = useState(loadShowWorkRecords);
  const [workModal, setWorkModal] = useState(null); // { dateStr, record } | null
  const [workDeleteTarget, setWorkDeleteTarget] = useState(null);
  const toggleShowWorkRecords = useCallback(() => {
    setShowWorkRecords(prev => {
      saveShowWorkRecords(!prev);
      return !prev;
    });
  }, []);
  const workerName = useCallback((id) => resolveWorkerName(id, '', profilesById), [profilesById]);
  // 그날의 근무 기록 (표시 순서대로, 칩 문구·수정 가능 여부 포함)
  const workItemsOn = useCallback((dateStr) => sortWorkRecords(recordsOnDate(workRecords.records, dateStr), workerName)
    .map(record => ({
      record,
      name: workerName(record.memberId),
      label: workRecordLabel(record, workerName(record.memberId)),
      canEdit: canEditWorkRecord(profile, record),
      pending: workRecords.pendingIds.has(record.id)
    })), [workRecords.records, workRecords.pendingIds, workerName, profile]);
  const openWorkRecord = useCallback((dateStr, record = null) => setWorkModal({ dateStr, record }), []);

  // Find inventory record for the selected plan
  const selectedInvRecord = useMemo(() => {
    if (!selectedPlan) return null;
    return inventory.find(i => i.planId === selectedPlan.id) || null;
  }, [selectedPlan, inventory]);

  const nextMonth = useCallback(() => {
    setCurrentDate(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  }, []);

  const prevMonth = useCallback(() => {
    setCurrentDate(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  }, []);

  const setToday = useCallback(() => {
    setCurrentDate(new Date());
  }, []);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  // Plans in the currently viewed month
  const currentMonthPlans = useMemo(() => {
    const monthStart = new Date(year, month, 1);
    const monthEnd = new Date(year, month + 1, 0, 23, 59, 59);

    return plans.filter(p => {
      if (!p.startDate) return false;
      const start = new Date(p.startDate + 'T00:00:00');
      const end = p.bottlingDate ? new Date(p.bottlingDate + 'T00:00:00') : start;
      return start <= monthEnd && end >= monthStart;
    });
  }, [plans, year, month]);

  // Filter plans according to active scheduleTypeFilter ('ALL', 'yogurt', 'sub')
  const filteredPlans = useMemo(() => {
    if (scheduleTypeFilter === 'yogurt') {
      return plans.filter(p => p.planType !== 'sub_ingredient');
    }
    if (scheduleTypeFilter === 'sub') {
      return plans.filter(p => p.planType === 'sub_ingredient');
    }
    return plans;
  }, [plans, scheduleTypeFilter]);

  // Generate calendar days
  const calendarCells = useMemo(() => {
    const firstDayOfMonth = new Date(year, month, 1).getDay(); // 0 (Sun) to 6 (Sat)
    const totalDays = new Date(year, month + 1, 0).getDate();
    const prevMonthTotalDays = new Date(year, month, 0).getDate();
    const totalCells = Math.ceil((firstDayOfMonth + totalDays) / 7) * 7;

    const cells = [];
    for (let i = 0; i < totalCells; i++) {
      let cellDate;
      let isCurrentMonth = true;

      if (i < firstDayOfMonth) {
        const dayNum = prevMonthTotalDays - firstDayOfMonth + i + 1;
        cellDate = new Date(year, month - 1, dayNum);
        isCurrentMonth = false;
      } else if (i >= firstDayOfMonth + totalDays) {
        const dayNum = i - (firstDayOfMonth + totalDays) + 1;
        cellDate = new Date(year, month + 1, dayNum);
        isCurrentMonth = false;
      } else {
        const dayNum = i - firstDayOfMonth + 1;
        cellDate = new Date(year, month, dayNum);
      }

      cells.push({
        date: cellDate,
        dateStr: formatYmd(cellDate),
        isCurrentMonth
      });
    }
    return cells;
  }, [year, month]);

  const todayStr = useMemo(() => getTodayStr(), []);

  // Calculate layout slot indices to prevent overlapping plan blocks from snapping vertical positions
  const planSlots = useMemo(() => {
    const sortedPlans = [...filteredPlans].sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));
    
    const slots = [];
    const planToSlotMap = {};
    
    sortedPlans.forEach(plan => {
      let assignedSlotIdx = -1;
      
      for (let i = 0; i < slots.length; i++) {
        const isOverlap = slots[i].some(existingPlan => {
          const startA = existingPlan.startDate || '';
          const endA = existingPlan.bottlingDate || startA;
          const startB = plan.startDate || '';
          const endB = plan.bottlingDate || startB;
          if (!startA || !startB) return false;
          return startA <= endB && startB <= endA;
        });
        
        if (!isOverlap) {
          assignedSlotIdx = i;
          break;
        }
      }
      
      if (assignedSlotIdx === -1) {
        assignedSlotIdx = slots.length;
        slots.push([plan]);
      } else {
        slots[assignedSlotIdx].push(plan);
      }
      
      planToSlotMap[plan.id] = assignedSlotIdx;
    });

    return {
      map: planToSlotMap,
      maxSlotCount: slots.length
    };
  }, [filteredPlans]);

  // 한 계획이 그날 어떤 일정인지 (없으면 null)
  const buildDayEvent = useCallback((plan, planIdx, dateStr) => {
    if (plan.planType === 'sub_ingredient') {
      const subProd = products.find(p => p.id === plan.subProductId);
      const targetYogurt = products.find(p => p.id === plan.targetYogurtProductId);
      const subProdName = subProd ? subProd.name : '반제품';
      const targetYogurtName = targetYogurt ? targetYogurt.name : '';

      if (dateStr !== plan.startDate) return null;
      return {
        plan,
        prod: subProd,
        prodName: subProdName,
        dayLabel: `🍞 [반제품] ${subProdName}`,
        fullTitle: `🍞 [반제품 생산] ${subProdName} (${targetYogurtName} ${plan.targetYogurtQty || 0}개분)`,
        dayClass: 'event-day-sub',
        planIdx,
        isMulti: false
      };
    }

    const planItems = plan.items && Array.isArray(plan.items) && plan.items.length > 0 ? plan.items : [{ productId: plan.productId }];
    const isMulti = planItems.length > 1;

    const prodNames = planItems.map(it => {
      const p = products.find(prod => prod.id === it.productId);
      return p ? p.name : '';
    }).filter(Boolean).join(' + ');

    const prod = products.find(p => p.id === plan.productId);
    const prodName = isMulti ? prodNames : (prod ? prod.name : '알수없음');
    
    const d1 = plan.startDate;
    const d3 = plan.bottlingDate;

    let isPlanDay = false;
    let dayLabel = '';
    let dayClass = '';

    if (dateStr === d1) {
      isPlanDay = true;
      dayLabel = isMulti ? `✨ 2종 동시 | 🧪 발효 | ${prodName}` : `🧪 발효 | ${prodName}`;
      dayClass = 'event-day-1';
    } else if (dateStr === d3) {
      isPlanDay = true;
      dayLabel = isMulti ? `✨ 2종 동시 | 🍼 병입` : `🍼 병입 | 완료`;
      dayClass = 'event-day-3';
    } else if (dateStr > d1 && dateStr < d3) {
      isPlanDay = true;
      dayLabel = isMulti ? `✨ 2종 동시 | 🌀 유청분리` : `🌀 유청분리`;
      dayClass = 'event-day-2';
    }

    if (!isPlanDay) return null;
    return {
      plan,
      prod,
      prodName,
      dayLabel,
      fullTitle: `${plan.name} (${prodName})\n1일차: 발효 | 2일차: 유청분리 | 3일차: 병입`,
      dayClass,
      planIdx,
      isMulti
    };
  }, [products]);

  // Pre-calculate active plan events on all days
  const cellEventsMap = useMemo(() => {
    const map = {};
    calendarCells.forEach(cell => {
      const cellEvents = Array(planSlots.maxSlotCount).fill(null);
      filteredPlans.forEach((plan, planIdx) => {
        const evt = buildDayEvent(plan, planIdx, cell.dateStr);
        const assignedSlotIdx = planSlots.map[plan.id];
        if (evt && assignedSlotIdx !== undefined && assignedSlotIdx >= 0) {
          cellEvents[assignedSlotIdx] = evt;
        }
      });
      map[cell.dateStr] = cellEvents;
    });
    return map;
  }, [calendarCells, filteredPlans, planSlots, buildDayEvent]);

  // 모바일 목록: 고른 날(없으면 오늘)부터 7일
  const agendaDays = useMemo(() => {
    if (!isMobile) return [];
    const start = selectedDate || todayStr;
    return Array.from({ length: 7 }, (_, i) => {
      const dateStr = addDays(start, i);
      const events = filteredPlans
        .map((plan, planIdx) => buildDayEvent(plan, planIdx, dateStr))
        .filter(Boolean)
        .map(evt => ({ ...evt, color: getEventColor(evt.prod, evt.prodName, evt.planIdx) }));
      const note = calendarNotes.find(n => n.dateStr === dateStr) || null;
      const works = showWorkRecords ? workItemsOn(dateStr) : [];
      return { dateStr, events, note, works };
    });
  }, [isMobile, selectedDate, todayStr, filteredPlans, buildDayEvent, calendarNotes, showWorkRecords, workItemsOn]);

  // 달력 칸별 근무 기록 (켜져 있을 때만)
  const cellWorkMap = useMemo(() => {
    const map = {};
    if (!showWorkRecords) return map;
    calendarCells.forEach(cell => { map[cell.dateStr] = workItemsOn(cell.dateStr); });
    return map;
  }, [showWorkRecords, calendarCells, workItemsOn]);

  // Right sidebar details calculations for all items
  const selectedPlanDetails = useMemo(() => {
    if (!selectedPlan) return null;
    const plan = plans.find(p => p.id === selectedPlan.id) || selectedPlan;
    if (!plan) return null;

    if (plan.planType === 'sub_ingredient') {
      const subProd = products.find(p => p.id === plan.subProductId);
      const targetYogurt = products.find(p => p.id === plan.targetYogurtProductId);
      return {
        plan,
        isSubIngredientPlan: true,
        subProduct: subProd,
        targetYogurt,
        subProdName: subProd ? subProd.name : '반제품',
        targetYogurtName: targetYogurt ? targetYogurt.name : '',
        items: []
      };
    }

    const planItems = plan.items && Array.isArray(plan.items) && plan.items.length > 0
      ? plan.items
      : [{
          productId: plan.productId,
          expectedOrderQty: plan.expectedOrderQty,
          marketingQty: plan.marketingQty,
          bufferQty: plan.bufferQty,
          totalQty: plan.totalQty,
          bottlingDate: plan.bottlingDate,
          shippingLimit: plan.shippingLimit,
          expiryDate: plan.expiryDate
        }];

    const invRecord = inventory.find(i => i.planId === plan.id) || { actualQty: plan.totalQty, history: [] };
    const isMulti = planItems.length > 1;

    const itemDetails = planItems.map(it => {
      const prod = products.find(p => p.id === it.productId);
      const prodName = prod ? prod.name : '알 수 없음';
      const weight = prod ? prod.weight : 0;
      const yieldRate = prod ? (prod.yield || 28) : 0;

      const { plannedQty, itemActualQty, itemOutflows, currentStock, isReportConfirmed } = calculateItemStock(plan, it, planItems, invRecord, reports);

      const botDate = it.bottlingDate || plan.bottlingDate;
      const shipLimit = it.shippingLimit || (botDate ? addDays(botDate, prod ? (prod.shippingLimitDays ?? 7) : 7) : plan.shippingLimit);
      const expDate = it.expiryDate || (botDate ? addDays(botDate, prod ? (prod.expiryDays ?? 22) : 22) : plan.expiryDate);

      return {
        ...it,
        prod,
        prodName,
        weight,
        yieldRate,
        plannedQty,
        itemActualQty,
        itemOutflows,
        currentStock,
        isReportConfirmed,
        bottlingDate: botDate,
        shippingLimit: shipLimit,
        expiryDate: expDate
      };
    });

    let calculatedTotalVolumeL = plan.totalVolumeL || 0;
    // 배합 데이터를 받지 못한(권한 없는) 경우 비율을 추정하지 않고 계획 등록 때 저장된 원유량을 그대로 쓴다
    const recipeUnavailable = itemDetails.some(it => it.prod && (it.prod.recipeHidden || (it.prod.isFlavor && !(it.prod.ingredients || []).length)));
    if (itemDetails.length > 0 && !recipeUnavailable) {
      let totalBaseYogurtG = 0;
      itemDetails.forEach(it => {
        const prod = it.prod;
        if (prod) {
          const itemTotalWeightG = (it.plannedQty || 0) * prod.weight;
          if (prod.isFlavor) {
            const flavorYield = prod.yield || 100;
            const inputWeightG = itemTotalWeightG / (flavorYield / 100);
            totalBaseYogurtG += inputWeightG * (getBaseRatio(prod, products) / 100);
          } else {
            totalBaseYogurtG += itemTotalWeightG;
          }
        }
      });

      if (totalBaseYogurtG > 0) {
        const baseProduct = resolveBaseProduct(itemDetails.map(d => d.prod), products);
        calculatedTotalVolumeL = baseYogurtToMilkLiters(totalBaseYogurtG, baseProduct);
      }
    }

    return {
      plan,
      isSubIngredientPlan: false,
      items: itemDetails,
      totalVolumeL: calculatedTotalVolumeL
    };
  }, [selectedPlan, plans, products, inventory, reports]);

  // Active highlights per cell based on selected sub-product filter
  const activeHighlights = useMemo(() => {
    if (!selectedPlanDetails) return { shipping: [], expiry: [] };
    
    const shipping = [];
    const expiry = [];

    selectedPlanDetails.items.forEach((it, idx) => {
      if (selectedSubProductId !== 'ALL' && selectedSubProductId !== it.productId) return;

      if (it.shippingLimit) {
        shipping.push({
          productId: it.productId,
          prodName: it.prodName,
          dateStr: it.shippingLimit,
          currentStock: it.currentStock,
          itemIndex: idx + 1
        });
      }
      if (it.expiryDate) {
        expiry.push({
          productId: it.productId,
          prodName: it.prodName,
          dateStr: it.expiryDate,
          itemIndex: idx + 1
        });
      }
    });

    return { shipping, expiry };
  }, [selectedPlanDetails, selectedSubProductId]);

  const handleDayClick = useCallback((dateStr) => {
    setSelectedPlan(null);
    setSelectedSubProductId('ALL');
    setSelectedDate(dateStr);
    const note = calendarNotes.find(n => n.dateStr === dateStr) || null;
    setSelectedDateNote(note);
  }, [setSelectedPlan, setSelectedDate, calendarNotes, setSelectedDateNote]);

  const handleDayDoubleClick = useCallback((dateStr) => {
    const existing = calendarNotes.find(n => n.dateStr === dateStr) || null;
    onOpenNoteModal(dateStr, existing);
  }, [calendarNotes, onOpenNoteModal]);

  // 반제품 원료 사용 확정 (설계 문서 4장: 반제품 배합 계산값을 제안)
  // 생산 시작일이 오늘이거나 지난 반제품 계획에만 버튼을 둔다 (서버 계산 조건과 같다)
  const canConfirmSemiUsage = (plan) => usageSource !== null && !!plan?.startDate && plan.startDate <= getTodayStr();

  return (
    <div className="dashboard-grid">
      {/* Left: Calendar Area */}
      <div className="glass-card" style={{ padding: '20px' }}>
        <div className="calendar-header-wrapper" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', flexWrap: 'wrap', gap: '12px' }}>
            <div className="calendar-title" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                  <line x1="16" y1="2" x2="16" y2="6"></line>
                  <line x1="8" y1="2" x2="8" y2="6"></line>
                  <line x1="3" y1="10" x2="21" y2="10"></line>
                </svg>
                {year}년 {month + 1}월 생산 일정
              </div>
              {selectedPlan && (
                <div className="calendar-info-banner" style={{ margin: '0 0 0 12px', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                  <span style={{ fontSize: '0.95rem' }}>💡</span>
                  <span>선택 차수: <strong>{selectedPlan.id}</strong></span>
                  {selectedPlanDetails && selectedPlanDetails.items.length > 1 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginLeft: '6px' }}>
                      <button
                        type="button"
                        className={`btn-secondary ${selectedSubProductId === 'ALL' ? 'active' : ''}`}
                        onClick={() => setSelectedSubProductId('ALL')}
                        style={{ padding: '2px 7px', fontSize: '0.72rem', borderRadius: '10px' }}
                      >
                        🌐 전체 보기
                      </button>
                      {selectedPlanDetails.items.map((it, idx) => (
                        <button
                          key={it.productId}
                          type="button"
                          className={`btn-secondary ${selectedSubProductId === it.productId ? 'active' : ''}`}
                          onClick={() => setSelectedSubProductId(it.productId)}
                          style={{ padding: '2px 7px', fontSize: '0.72rem', borderRadius: '10px' }}
                        >
                          품목 {idx + 1}: {it.prodName}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="calendar-controls">
              <button className="btn-icon" onClick={prevMonth} title="이전 달">
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="15 18 9 12 15 6"></polyline>
                </svg>
              </button>
              <button className="btn-secondary" onClick={setToday} style={{ padding: '6px 12px', fontSize: '0.8rem', whiteSpace: 'nowrap', flexShrink: 0 }}>오늘</button>
              <button className="btn-icon" onClick={nextMonth} title="다음 달">
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="9 18 15 12 9 6"></polyline>
                </svg>
              </button>
            </div>
          </div>

          {/* Schedule Type Filter Chips (전체 / 요거트 생산 / 반제품 생산) */}
          <div className="schedule-filter-bar" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', width: '100%', borderTop: '1px dashed var(--border-color)', paddingTop: '8px', marginTop: '4px' }}>
            <button
              type="button"
              className={`chip-button ${scheduleTypeFilter === 'ALL' ? 'active' : ''}`}
              onClick={() => setScheduleTypeFilter('ALL')}
              style={{ padding: '4px 10px', fontSize: '0.78rem', borderRadius: '12px' }}
            >
              <span className="chip-emoji">🌐 </span>전체 일정 ({currentMonthPlans.length})
            </button>
            <button
              type="button"
              className={`chip-button ${scheduleTypeFilter === 'yogurt' ? 'active' : ''}`}
              onClick={() => setScheduleTypeFilter('yogurt')}
              style={{ padding: '4px 10px', fontSize: '0.78rem', borderRadius: '12px' }}
            >
              <span className="chip-emoji">🥛 </span>요거트 생산 ({currentMonthPlans.filter(p => p.planType !== 'sub_ingredient').length})
            </button>
            <button
              type="button"
              className={`chip-button ${scheduleTypeFilter === 'sub' ? 'active' : ''}`}
              onClick={() => setScheduleTypeFilter('sub')}
              style={{ padding: '4px 10px', fontSize: '0.78rem', borderRadius: '12px', background: scheduleTypeFilter === 'sub' ? '#ea580c' : '', borderColor: scheduleTypeFilter === 'sub' ? '#ea580c' : '' }}
            >
              <span className="chip-emoji">🍞 </span>반제품 생산 ({currentMonthPlans.filter(p => p.planType === 'sub_ingredient').length})
              {(() => {
                const n = currentMonthPlans.filter(p => p.planType === 'sub_ingredient' && semiUsageState(p.id)).length;
                return n > 0 ? <span title="원료 사용량을 확정하지 않은 반제품 계획" style={{ marginLeft: '4px', background: '#ef4444', color: '#fff', borderRadius: '10px', padding: '1px 6px', fontSize: '0.68rem', fontWeight: 700, whiteSpace: 'nowrap' }}>미확정 {n}</span> : null;
              })()}
            </button>
            <button
              type="button"
              className={`chip-button work-records-toggle ${showWorkRecords ? 'active' : ''}`}
              onClick={toggleShowWorkRecords}
              aria-pressed={showWorkRecords}
              title="달력에 근무 기록(연차·반차 등)을 보여 줄지 정합니다. 이 기기에만 기억됩니다."
              style={{ padding: '4px 10px', fontSize: '0.78rem', borderRadius: '12px', marginLeft: 'auto' }}
            >
              <span className="chip-emoji">🗓️ </span>근무 기록 보기 {showWorkRecords ? '켜짐' : '꺼짐'}
            </button>
          </div>
        </div>

        <div className="calendar-grid">
          {/* Weekday headers */}
          {['일', '월', '화', '수', '목', '금', '토'].map((day, idx) => (
            <div key={idx} className="calendar-weekday-cell">
              {day}
            </div>
          ))}

          {/* Calendar day cells */}
          {calendarCells.map((cell, idx) => {
            const isToday = cell.dateStr === todayStr;

            const dayShippingList = activeHighlights.shipping.filter(h => h.dateStr === cell.dateStr);
            const dayExpiryList = activeHighlights.expiry.filter(h => h.dateStr === cell.dateStr);

            const isShippingHighlight = dayShippingList.length > 0;
            const isExpiryHighlight = dayExpiryList.length > 0;

            // Retrieve pre-calculated cell events slots in O(1) time
            const cellEvents = (cellEventsMap && cellEventsMap[cell.dateStr]) || Array(planSlots.maxSlotCount).fill(null);

            // Filter outflows related to the selected plan and sub-product on this day
            const dayOutflows = selectedInvRecord?.history
              ? selectedInvRecord.history.filter(h => {
                  const hDate = (h.date || '').split(' ')[0];
                  if (hDate !== cell.dateStr) return false;
                  if (selectedSubProductId !== 'ALL' && h.productId && h.productId !== selectedSubProductId) return false;
                  return true;
                })
              : [];

            return (
              <div 
                key={idx} 
                className={`calendar-day-cell ${!cell.isCurrentMonth ? 'other-month' : ''} ${isToday ? 'today' : ''} ${isShippingHighlight ? 'highlight-shipping' : ''} ${isExpiryHighlight ? 'highlight-expiry' : ''} ${calendarNotes.some(n => n.dateStr === cell.dateStr) ? 'has-note' : ''} ${selectedDate === cell.dateStr ? 'is-selected-date' : ''}`}
                onClick={() => handleDayClick(cell.dateStr)}
                onDoubleClick={() => handleDayDoubleClick(cell.dateStr)}
                style={{ cursor: 'pointer' }}
              >
                <div className="day-number-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', marginBottom: '4px' }}>
                  {(() => {
                    const cellNote = calendarNotes.find(n => n.dateStr === cell.dateStr);
                    return cellNote ? (
                      <span 
                        className="day-note-badge" 
                        title={`제목: ${cellNote.title}\n내용: ${cellNote.content}`}
                        style={{ 
                          fontSize: '0.72rem', 
                          fontWeight: 600, 
                          color: 'var(--color-primary)', 
                          background: 'rgba(14, 165, 233, 0.1)', 
                          padding: '1px 5px', 
                          borderRadius: '4px', 
                          maxWidth: '70%', 
                          overflow: 'hidden', 
                          textOverflow: 'ellipsis', 
                          whiteSpace: 'nowrap',
                          display: 'inline-block'
                        }}
                      >
                        📌 {cellNote.title}
                      </span>
                    ) : null;
                  })()}
                  <div className="day-number" style={{ marginLeft: 'auto' }}>{cell.date.getDate()}</div>
                </div>
                
                <div className="calendar-events-container">
                  {/* Rendered slots (events or placeholders) */}
                  {cellEvents.map((evt, slotIdx) => {
                    if (evt === null) {
                      return (
                        <div 
                          key={`empty-${slotIdx}`} 
                          className="calendar-event" 
                          style={{ 
                            visibility: 'hidden', 
                            pointerEvents: 'none', 
                            border: '1px solid transparent',
                            padding: '4px 8px',
                            fontSize: '0.75rem',
                            lineHeight: '1.5',
                            margin: '0'
                          }}
                        >
                          &nbsp;
                        </div>
                      );
                    }

                    const { plan, prod, prodName, dayLabel, fullTitle, dayClass, planIdx } = evt;
                    const eventColor = getEventColor(prod, prodName, planIdx);
                    const isSelected = selectedPlan?.id === plan.id;
                    const isDimmed = selectedPlan && selectedPlan.id !== plan.id;
                    const usagePending = plan.planType === 'sub_ingredient' ? semiUsageState(plan.id) : null;

                    return (
                      <div
                        key={plan.id}
                        className={`calendar-event ${dayClass} event-color-${eventColor} ${isSelected ? 'selected' : ''} ${isDimmed ? 'dimmed' : ''}`}
                        title={`${fullTitle || `${plan.name} (${prodName})`}${usagePending ? (usagePending === 'partial' ? ' · 원료 일부 미확정' : ' · 원료 사용 미확정') : ''}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedPlan(plan);
                          setSelectedSubProductId('ALL');
                          setSelectedDate(null);
                          setSelectedDateNote(null);
                        }}
                      >
                        {usagePending && <span aria-label="원료 사용 미확정" style={{ color: '#dc2626', fontWeight: 800 }}>● </span>}
                        {dayLabel}
                      </div>
                    );
                  })}

                  {/* 근무 기록 칩: 생산 일정 아래, 최대 2개 + 나머지 +N */}
                  {(() => {
                    const works = cellWorkMap[cell.dateStr] || [];
                    if (works.length === 0) return null;
                    const shown = works.slice(0, WORK_CHIPS_PER_CELL);
                    const rest = works.length - shown.length;
                    return (
                      <div className="work-record-chip-row" aria-label={`근무 기록 ${works.length}건`}>
                        {shown.map(w => (
                          <WorkRecordChip key={w.record.id} record={w.record} label={w.label} pending={w.pending} />
                        ))}
                        {rest > 0 && <WorkRecordMoreChip count={rest} />}
                      </div>
                    );
                  })()}

                  {/* Selected Plan Highlights per item */}
                  {dayShippingList.map((h, i) => (
                    <div key={`ship-${i}`} className="day-highlight-tag shipping" title={`${h.prodName} 남은 출고 가능 수량: ${h.currentStock}개`}>
                      🚚 {selectedPlanDetails.items.length > 1 ? `[품목${h.itemIndex}] ` : ''}최종출고 ({h.currentStock.toLocaleString()}개)
                    </div>
                  ))}
                  {dayExpiryList.map((h, i) => (
                    <div key={`exp-${i}`} className="day-highlight-tag expiry">
                      ⚠️ {selectedPlanDetails.items.length > 1 ? `[품목${h.itemIndex}] ` : ''}소비기한
                    </div>
                  ))}

                  {/* Render Outflow Histories for Selected Plan on this day */}
                  {dayOutflows.map(outflow => (
                    <div 
                      key={outflow.id} 
                      className="day-outflow-tag" 
                      title={`용도: ${outflow.purpose}\n출고 수량: ${outflow.qty}개`}
                    >
                      📉 {outflow.purpose} -{outflow.qty}개
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 모바일: 달력 아래 날짜별 일정 목록 */}
      {isMobile && (
        <CalendarMobileAgenda
          days={agendaDays}
          todayStr={todayStr}
          selectedPlanId={selectedPlan?.id}
          canManagePlans={canManagePlans}
          canEditNotes={canEditNotes}
          onSelectPlan={(plan) => {
            setSelectedPlan(plan);
            setSelectedSubProductId('ALL');
          }}
          onOpenNote={onOpenNoteModal}
          onRegister={() => onOpenRegisterModal(selectedDate)}
          usageStateOf={(plan) => (plan.planType === 'sub_ingredient' ? semiUsageState(plan.id) : null)}
          canAddWorkRecord={!!profile?.is_active && !workRecords.missing}
          onAddWorkRecord={(dateStr) => openWorkRecord(dateStr)}
          onOpenWorkRecord={(dateStr, record) => openWorkRecord(dateStr, record)}
        />
      )}

      {/* Right: Detail Panel (모바일에서는 일정을 고르면 하단 시트로 열린다) */}
      {(!isMobile || selectedPlanDetails) && (
      <>
      {isMobile && (
        <div className="mobile-sheet-backdrop" onClick={() => setSelectedPlan(null)} />
      )}
      <div className={`dashboard-detail-panel ${isMobile ? 'mobile-sheet' : ''}`} role={isMobile ? 'dialog' : undefined} aria-label={isMobile ? '일정 상세' : undefined}>
        <div className="glass-card" style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
          <div className="detail-header">
            <h3>상세 정보</h3>
            {isMobile && (
              <button type="button" className="mobile-sheet-close" onClick={() => setSelectedPlan(null)} aria-label="닫기">✕</button>
            )}
          </div>
          
          <div id="plan-detail-content" style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', marginTop: '16px' }}>
            {!selectedPlanDetails && !selectedDate ? (
              <div className="empty-state">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <p>달력에서 일정을 클릭하여 상세 정보를 확인하거나, 일반 날짜를 터치하여 새 메모를 등록해 보세요.</p>
              </div>
            ) : selectedPlanDetails ? (
              selectedPlanDetails.isSubIngredientPlan ? (
                <>
                  <div className="info-grid">
                    <div className="info-row">
                      <span className="label">차수 ID</span>
                      <span className="value highlight" style={{ color: 'var(--color-primary)' }}>{selectedPlanDetails.plan.id}</span>
                    </div>
                    <div className="info-row">
                      <span className="label">생산 계획명</span>
                      <span className="value" style={{ fontWeight: 600 }}>{selectedPlanDetails.plan.name}</span>
                    </div>
                    <div className="info-row">
                      <span className="label">구분</span>
                      <span className="value highlight" style={{ color: '#ea580c' }}>🍞 반제품 생산계획</span>
                    </div>
                    <div className="info-row">
                      <span className="label">반제품 품목명</span>
                      <span className="value" style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{selectedPlanDetails.subProdName}</span>
                    </div>
                    <div className="info-row">
                      <span className="label">대상 요거트 제품</span>
                      <span className="value">{selectedPlanDetails.targetYogurtName || '전 품목'}</span>
                    </div>
                    <div className="info-row">
                      <span className="label">생산 배치 목표량</span>
                      <span className="value highlight" style={{ color: '#ea580c', fontWeight: 600 }}>
                        {selectedPlanDetails.targetYogurtName} {selectedPlanDetails.plan.targetYogurtQty || 0}개분
                      </span>
                    </div>
                    <div className="info-row">
                      <span className="label">제조 시작일</span>
                      <span className="value">{selectedPlanDetails.plan.startDate}</span>
                    </div>

                    {selectedPlanDetails.plan.memo && (
                      <div style={{ marginTop: '14px', padding: '12px', background: 'rgba(249, 115, 22, 0.05)', border: '1px solid rgba(249, 115, 22, 0.2)', borderRadius: '8px', fontSize: '0.82rem', color: 'var(--text-secondary)', textAlign: 'left', whiteSpace: 'pre-wrap' }}>
                        <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#ea580c', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          💡 반제품 생산 메모
                        </div>
                        <div style={{ lineHeight: '1.4', color: 'var(--text-primary)' }}>{selectedPlanDetails.plan.memo}</div>
                      </div>
                    )}
                  </div>

                  {canConfirmSemiUsage(selectedPlanDetails.plan) && (
                    <div style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {pendingUsage.loaded && pendingUsage.startDate && (() => {
                        const st = semiUsageState(selectedPlanDetails.plan.id)
                          || (usageStatus(selectedPlanDetails.plan.id, 'semi', pendingUsage.confirmations).state === 'done' ? 'done' : null);
                        if (!st) return null;
                        const look = st === 'done'
                          ? { text: '✓ 원료 사용 확정됨', bg: 'rgba(16, 185, 129, 0.15)', color: '#047857' }
                          : { text: st === 'partial' ? '⚠ 원료 일부 미확정 (로트 없음)' : '⚠ 원료 사용 미확정', bg: 'rgba(239, 68, 68, 0.12)', color: '#b91c1c' };
                        return <span style={{ alignSelf: 'flex-start', fontSize: '0.75rem', fontWeight: 700, padding: '2px 8px', borderRadius: '6px', background: look.bg, color: look.color }}>{look.text}</span>;
                      })()}
                      <button type="button" className="btn-secondary" onClick={() => setUsagePlanId(selectedPlanDetails.plan.id)}
                        style={{ width: '100%', justifyContent: 'center', fontSize: '0.85rem', padding: '8px 4px', fontWeight: 700 }}>
                        생산 완료 · 원료 사용 확정
                      </button>
                    </div>
                  )}

                  {(canManagePlans || canViewRecipe) && (
                    <div style={{ marginTop: '16px', display: 'flex', gap: '10px' }}>
                      {canViewRecipe && (
                      <button className="btn-success" onClick={() => onOpenRecipeDrawer(selectedPlanDetails.plan.id)} style={{ flex: 1.2, justifyContent: 'center', fontSize: '0.85rem', padding: '8px 4px', background: '#ea580c', borderColor: '#c2410c' }}>
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M12 2L2 7l10 5 10-5-10-5z"></path>
                          <path d="M2 17l10 5 10-5"></path>
                          <path d="M2 12l10 5 10-5"></path>
                        </svg>
                        반제품 배합표 보기
                      </button>
                      )}
                      {canManagePlans && (
                      <>
                      <button className="btn-primary" onClick={() => onOpenEditModal(selectedPlanDetails.plan.id)} style={{ flex: 1.2, justifyContent: 'center', fontSize: '0.85rem', padding: '8px 4px' }}>
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                          <path d="M18.5 2.5a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4z"></path>
                        </svg>
                        수정하기
                      </button>
                      <button className="btn-secondary btn-delete-plan" onClick={() => onDeletePlan(selectedPlanDetails.plan.id)} style={{ borderColor: 'rgba(248,113,113,0.3)', color: 'var(--color-danger)', padding: '0 10px' }} title="계획 삭제">
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="3 6 5 6 21 6"></polyline>
                          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                          <line x1="10" y1="11" x2="10" y2="17"></line>
                          <line x1="14" y1="11" x2="14" y2="17"></line>
                        </svg>
                      </button>
                      </>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="info-grid">
                    <div className="info-row">
                      <span className="label">차수 ID</span>
                      <span className="value highlight" style={{ color: 'var(--color-primary)' }}>{selectedPlanDetails.plan.id}</span>
                    </div>
                    <div className="info-row">
                      <span className="label">생산 계획명</span>
                      <span className="value" style={{ fontWeight: 600 }}>{selectedPlanDetails.plan.name}</span>
                    </div>
                    <div className="info-row">
                      <span className="label">가동 발효기</span>
                      <span className="value fermenter">{selectedPlanDetails.plan.fermenterType === 'small' ? '소형 발효기' : '대형 발효기'}</span>
                    </div>
                    <div className="info-row">
                      <span className="label">원재료 총 투입량</span>
                      <span className="value highlight" style={{ color: 'var(--color-success)' }}>{(selectedPlanDetails.totalVolumeL || selectedPlanDetails.plan.totalVolumeL || 0).toFixed(2)} L</span>
                    </div>
                    <div className="info-row">
                      <span className="label">1일차 [발효 시작]</span>
                      <span className="value">{selectedPlanDetails.plan.startDate}</span>
                    </div>
                    
                    {selectedPlanDetails.items.length > 1 && (
                      <div style={{ margin: '10px 0 6px 0', background: 'rgba(255,255,255,0.02)', padding: '8px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginBottom: '6px', fontWeight: 600 }}>
                          🎯 캘린더 달력 기한/재고 하이라이트 선택:
                        </div>
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className={`btn-secondary ${selectedSubProductId === 'ALL' ? 'active' : ''}`}
                            onClick={() => setSelectedSubProductId('ALL')}
                            style={{ padding: '3px 9px', fontSize: '0.75rem', borderRadius: '12px', background: selectedSubProductId === 'ALL' ? 'var(--color-primary)' : '', color: selectedSubProductId === 'ALL' ? '#fff' : '' }}
                          >
                            🌐 전체 품목 보기
                          </button>
                          {selectedPlanDetails.items.map((it, idx) => (
                            <button
                              key={it.productId}
                              type="button"
                              className={`btn-secondary ${selectedSubProductId === it.productId ? 'active' : ''}`}
                              onClick={() => setSelectedSubProductId(it.productId)}
                              style={{ padding: '3px 9px', fontSize: '0.75rem', borderRadius: '12px', background: selectedSubProductId === it.productId ? (idx === 0 ? 'var(--color-primary)' : '#a855f7') : '', color: selectedSubProductId === it.productId ? '#fff' : '' }}
                            >
                              품목 {idx + 1}: {it.prodName}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Detailed Card for Each Item */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '10px' }}>
                      {selectedPlanDetails.items.map((it, idx) => (
                        <div 
                          key={idx}
                          style={{
                            background: idx === 0 ? 'rgba(2, 132, 199, 0.04)' : 'rgba(168, 85, 247, 0.04)',
                            border: `1px solid ${idx === 0 ? 'rgba(2, 132, 199, 0.2)' : 'rgba(168, 85, 247, 0.2)'}`,
                            borderRadius: '10px',
                            padding: '12px'
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                            <span style={{ 
                              fontSize: '0.72rem', 
                              fontWeight: 700, 
                              background: idx === 0 ? 'var(--color-primary)' : '#a855f7', 
                              color: '#fff', 
                              padding: '2px 8px', 
                              borderRadius: '10px' 
                            }}>
                              품목 {idx + 1}
                            </span>
                            <strong style={{ fontSize: '0.9rem', color: 'var(--text-primary)' }}>{it.prodName}</strong>
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>({it.weight}g, 수율 {it.yieldRate}%)</span>
                          </div>

                          <div className="info-grid" style={{ gap: '6px' }}>
                            <div className="info-row" style={{ padding: '2px 0' }}>
                              <span className="label" style={{ fontSize: '0.78rem' }}>병입 일자</span>
                              <span className="value" style={{ fontSize: '0.82rem', fontWeight: 600 }}>{it.bottlingDate}</span>
                            </div>
                            <div className="info-row" style={{ padding: '4px 6px', border: '1px dashed var(--color-warning)', borderRadius: '6px' }}>
                              <span className="label" style={{ color: 'var(--color-warning)', fontSize: '0.75rem' }}>🚚 최종 출고기한</span>
                              <span className="value" style={{ color: 'var(--color-warning)', fontWeight: 600, fontSize: '0.82rem' }}>{it.shippingLimit}</span>
                            </div>
                            <div className="info-row" style={{ padding: '4px 6px', border: '1px dashed var(--color-danger)', borderRadius: '6px' }}>
                              <span className="label" style={{ color: 'var(--color-danger)', fontSize: '0.75rem' }}>⚠️ 최종 소비기한</span>
                              <span className="value" style={{ color: 'var(--color-danger)', fontWeight: 600, fontSize: '0.82rem' }}>{it.expiryDate}</span>
                            </div>
                          </div>

                          <div style={{ marginTop: '8px', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px', background: 'rgba(255,255,255,0.03)', padding: '6px', borderRadius: '6px' }}>
                            <div style={{ textAlign: 'center' }}>
                              <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>주문예상</div>
                              <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>{it.expectedOrderQty || 0}</div>
                            </div>
                            <div style={{ textAlign: 'center', borderLeft: '1px solid var(--border-color)', borderRight: '1px solid var(--border-color)' }}>
                              <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>마케팅</div>
                              <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>{it.marketingQty || 0}</div>
                            </div>
                            <div style={{ textAlign: 'center' }}>
                              <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>여유분</div>
                              <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>{it.bufferQty || 0}</div>
                            </div>
                          </div>

                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px', paddingTop: '6px', borderTop: '1px dashed var(--border-color)' }}>
                            <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>목표 수량: <strong>{(it.plannedQty || 0).toLocaleString()}개</strong></span>
                            <span style={{ fontSize: '0.82rem', fontWeight: 700, color: (it.currentStock || 0) < 30 ? 'var(--color-danger)' : 'var(--color-primary)' }}>
                              현재 재고: {(it.currentStock || 0).toLocaleString()}개
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>

                    {selectedPlanDetails.plan.memo && (
                      <div style={{ marginTop: '10px', padding: '10px', background: 'rgba(255,255,255,0.02)', border: '1px dashed var(--border-color)', borderRadius: '6px', fontSize: '0.8rem', color: 'var(--text-secondary)', textAlign: 'left', whiteSpace: 'pre-wrap' }}>
                        <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-primary)', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                            <path d="M12 20h9"></path>
                            <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
                          </svg>
                          생산 메모
                        </div>
                        <div style={{ lineHeight: '1.4' }}>{selectedPlanDetails.plan.memo}</div>
                      </div>
                    )}
                  </div>
                  
                  {(canManagePlans || canViewRecipe) && (
                    <div style={{ marginTop: '16px', display: 'flex', gap: '10px' }}>
                      {canViewRecipe && (
                      <button className="btn-success" onClick={() => onOpenRecipeDrawer(selectedPlanDetails.plan.id)} style={{ flex: 1.2, justifyContent: 'center', fontSize: '0.85rem', padding: '6px 4px' }}>
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M12 2L2 7l10 5 10-5-10-5z"></path>
                          <path d="M2 17l10 5 10-5"></path>
                          <path d="M2 12l10 5 10-5"></path>
                        </svg>
                        배합표 보기
                      </button>
                      )}
                      {canManagePlans && (
                      <>
                      <button className="btn-primary" onClick={() => onOpenEditModal(selectedPlanDetails.plan.id)} style={{ flex: 1.2, justifyContent: 'center', fontSize: '0.85rem', padding: '6px 4px' }}>
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                          <path d="M18.5 2.5a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4z"></path>
                        </svg>
                        수정하기
                      </button>
                      <button className="btn-secondary btn-delete-plan" onClick={() => onDeletePlan(selectedPlanDetails.plan.id)} style={{ borderColor: 'rgba(248,113,113,0.3)', color: 'var(--color-danger)', padding: '0 10px' }} title="계획 삭제">
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="3 6 5 6 21 6"></polyline>
                          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                          <line x1="10" y1="11" x2="10" y2="17"></line>
                          <line x1="14" y1="11" x2="14" y2="17"></line>
                        </svg>
                      </button>
                      </>
                      )}
                    </div>
                  )}
                </>
              )
            ) : (
              <>
                <div className="info-grid">
                  <div className="info-row" style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>구분</span>
                    <strong style={{ color: 'var(--color-primary)' }}>📅 일반 날짜 메모</strong>
                  </div>
                  <div className="info-row">
                    <span className="label">메모 일자</span>
                    <span className="value" style={{ fontWeight: 600 }}>{selectedDate}</span>
                  </div>
                  {selectedDateNote ? (
                    <>
                      <div className="info-row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '6px' }}>
                        <span className="label">메모 제목</span>
                        <span className="value" style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{selectedDateNote.title}</span>
                      </div>
                      <div className="info-row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '6px', marginTop: '8px', borderBottom: 'none' }}>
                        <span className="label">메모 상세 내용</span>
                        <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '12px', width: '100%', fontSize: '0.85rem', lineHeight: '1.5', whiteSpace: 'pre-wrap', color: 'var(--text-secondary)' }}>
                          {selectedDateNote.content || '(입력된 상세 내용이 없습니다)'}
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="empty-state" style={{ minHeight: '100px', padding: '20px 10px' }}>
                      <p style={{ fontSize: '0.85rem' }}>이 날짜에 등록된 메모가 없습니다.</p>
                    </div>
                  )}
                </div>

                <div style={{ marginTop: '16px' }}>
                  {selectedDateNote ? (
                    <button 
                      className="btn-secondary"
                      style={{ width: '100%', justifyContent: 'center' }}
                      onClick={() => onOpenNoteModal(selectedDate, selectedDateNote)}
                    >
                      📝 {canEditNotes ? '메모 수정 / 삭제' : '메모 상세보기'}
                    </button>
                  ) : (
                    canEditNotes && (
                      <button 
                        className="btn-primary"
                        style={{ width: '100%', justifyContent: 'center' }}
                        onClick={() => onOpenNoteModal(selectedDate, selectedDateNote)}
                      >
                        📝 새 메모 등록하기
                      </button>
                    )
                  )}
                </div>

                <WorkRecordsDaySection
                  items={workItemsOn(selectedDate)}
                  missing={workRecords.missing}
                  loadError={workRecords.error}
                  onAdd={() => openWorkRecord(selectedDate)}
                  onEdit={(record) => openWorkRecord(selectedDate, record)}
                  onDelete={(record) => setWorkDeleteTarget(record)}
                />
              </>
            )}
          </div>
          
          {canManagePlans && !isMobile && (
            <div style={{ marginTop: '20px' }}>
              <button className="btn-primary" onClick={() => onOpenRegisterModal(selectedPlan ? null : selectedDate)} style={{ width: '100%', justifyContent: 'center' }}>
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="12" y1="5" x2="12" y2="19"></line>
                  <line x1="5" y1="12" x2="19" y2="12"></line>
                </svg>
                새 생산계획 등록하기
              </button>
            </div>
          )}
        </div>
      </div>
      </>
      )}

      <WorkRecordModal
        isOpen={!!workModal}
        onClose={() => setWorkModal(null)}
        dateStr={workModal?.dateStr}
        record={workModal?.record || null}
        profile={profile}
        profiles={profiles}
        onSave={workRecords.saveRecord}
        onDelete={workRecords.deleteRecord}
      />

      <ConfirmModal
        isOpen={!!workDeleteTarget}
        title="근무 기록을 삭제할까요?"
        message={workDeleteTarget ? `${workRecordLabel(workDeleteTarget, workerName(workDeleteTarget.memberId))} (${workDeleteTarget.startDate}${workDeleteTarget.endDate !== workDeleteTarget.startDate ? ` ~ ${workDeleteTarget.endDate}` : ''}) 기록을 지웁니다. 되돌릴 수 없습니다.` : ''}
        onConfirm={() => workRecords.deleteRecord(workDeleteTarget.id)}
        onClose={() => setWorkDeleteTarget(null)}
      />

      <UsageConfirmLauncher
        target={usagePlanId ? { planId: usagePlanId, source: 'semi' } : null}
        onClose={() => setUsagePlanId(null)}
      />
    </div>
  );
};

export default CalendarView;
