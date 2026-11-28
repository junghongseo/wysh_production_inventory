import React, { useMemo } from 'react';
import { useWysh } from '../WyshContext';
import { calculateItemStock } from '../utils/stockUtils';
import { getTodayStr, addDays } from '../utils/date';

const HeaderStats = () => {
  const { products, plans, inventory, reports } = useWysh();

  const stats = useMemo(() => {
    // A. Product count
    const productCount = (products || []).length;

    // B. Pending Plans count
    // 현지(한국) 날짜. toISOString() 은 UTC 라 0~9시에 어제 날짜가 됐다
    const todayStr = getTodayStr();
    const pendingCount = (plans || []).filter(p => p && p.startDate && p.startDate >= todayStr).length;

    // C. Total Available Stock count (100% matching InventoryView's "출고 가능 계획만 보기" filter)
    let totalStock = 0;

    (plans || []).forEach(plan => {
      if (!plan || plan.planType === 'sub_ingredient') return;

      const planItems = plan.items && Array.isArray(plan.items) && plan.items.length > 0 
        ? plan.items 
        : [{ productId: plan.productId, totalQty: plan.totalQty }];

      const invRecord = (inventory || []).find(i => i.planId === plan.id) || { history: [] };

      planItems.forEach(it => {
        const prod = (products || []).find(p => p.id === it.productId);
        const itemBotDate = it.bottlingDate || plan.bottlingDate;
        if (!itemBotDate) return;

        const shippingLimit = it.shippingLimit || (itemBotDate ? addDays(itemBotDate, prod ? (prod.shippingLimitDays ?? 7) : 7) : plan.shippingLimit);

        // Filter: 출고 가능 계획만 (오늘 >= 병입일 AND 오늘 <= 출고기한)
        const isActive = shippingLimit >= todayStr && todayStr >= itemBotDate;
        if (!isActive) return;

        const { currentStock, isReportConfirmed } = calculateItemStock(plan, it, planItems, invRecord, reports);
        if (isReportConfirmed) {
          totalStock += currentStock;
        }
      });
    });

    return {
      productCount,
      pendingCount,
      totalStock: isNaN(totalStock) ? 0 : totalStock
    };
  }, [products, plans, inventory, reports]);

  return (
    <div className="header-stats" id="header-stats-panel">
      <div className="stat-mini-card">
        <span className="label">등록 제품수</span>
        <span className="value blue" id="stat-products-count">{stats.productCount}개</span>
      </div>
      <div className="stat-mini-card">
        <span className="label">대기중인 계획</span>
        <span className="value purple" id="stat-pending-plans">{stats.pendingCount}건</span>
      </div>
      <div className="stat-mini-card">
        <span className="label">총 현재 재고</span>
        <span className="value green" id="stat-total-stock">{stats.totalStock.toLocaleString()}개</span>
      </div>
    </div>
  );
};

export default HeaderStats;
