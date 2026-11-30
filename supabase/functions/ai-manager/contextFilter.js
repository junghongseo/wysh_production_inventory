// AI 매니저에게 보낼 업무 데이터를 줄인다 (순수 함수, Deno·Node 공용).
// 데이터가 쌓일수록 프롬프트가 끝없이 커져 비용이 늘고 언젠가 한도를 넘으므로,
// 최근 기간 + 아직 진행 중인 계획만 보내고, AI 에게 의미 없는 계정 id 같은 필드는 뺀다.

// 120일 → 60일: 120일치가 약 11만 토큰이라 Haiku 5.5 의 10만 토큰 단가 경계를 넘었다 (2026-11-30)
export const CONTEXT_WINDOW_DAYS = 60;

// AI 답변에 쓰이지 않는 필드 (계정 uuid, 내부 시각·연결 키). 보고서 날짜는 아래에서 date 로 따로 남긴다.
const DROP_KEYS = new Set([
  'created_by', 'updated_by', 'createdBy', 'updatedBy', 'verifiedBy', 'user_id',
  'created_at', 'updated_at', 'savedAt', 'confirmedAt', 'targetKey', 'isMultiItem'
]);

const isEmpty = (v) =>
  v === null || v === undefined || v === '' ||
  (Array.isArray(v) && v.length === 0) ||
  (typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0);

/** 빈 값과 쓰지 않는 필드를 재귀적으로 뺀다 (0·false 는 남긴다) */
export const compact = (value) => {
  if (Array.isArray(value)) return value.map(compact);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (DROP_KEYS.has(k)) continue;
      const c = compact(v);
      if (!isEmpty(c)) out[k] = c;
    }
    return out;
  }
  return value;
};

const day = (v) => (typeof v === 'string' ? v.slice(0, 10) : '');

/**
 * @param {object} data { products, plans, inventory, reports, events, calendarNotes }
 * @param {string} todayStr KST 기준 오늘 'YYYY-MM-DD'
 * @param {number} windowDays
 * @returns {{ data: object, cutoff: string }}
 */
export const filterAiContext = (data, todayStr, windowDays = CONTEXT_WINDOW_DAYS) => {
  const cutoffDate = new Date(`${todayStr}T00:00:00Z`);
  cutoffDate.setUTCDate(cutoffDate.getUTCDate() - windowDays);
  const cutoff = cutoffDate.toISOString().slice(0, 10);

  const plans = (data.plans || []).filter(p => {
    const dates = [p.start_date, p.bottling_date, p.shipping_limit, p.expiry_date]
      .concat((p.items || []).flatMap(it => [it?.bottlingDate, it?.shippingLimit, it?.expiryDate]))
      .map(day)
      .filter(Boolean);
    // 기간 안에 시작했거나, 아직 출고 기한·소비기한이 남은(진행 중인) 계획
    return day(p.start_date) >= cutoff || dates.some(d => d >= todayStr);
  });
  const planIds = new Set(plans.map(p => p.id));

  const inventory = (data.inventory || [])
    .filter(i => planIds.has(i.plan_id))
    .map(i => ({
      ...i,
      // 출고 이력의 내부 id(h-...)는 AI 에게 의미가 없다
      history: (i.history || [])
        .filter(h => !h?.date || day(h.date) >= cutoff)
        .map(({ id: _id, ...h }) => h)
    }));

  const reports = (data.reports || [])
    .filter(r => planIds.has(r.plan_id) || day(r.created_at) >= cutoff)
    // 보고서 id 는 빼고, 작성 시각은 날짜만 남긴다 (created_at 은 DROP_KEYS 로 빠진다)
    .map(({ id: _id, ...r }) => ({ ...r, date: day(r.created_at) }));
  const calendarNotes = (data.calendarNotes || []).filter(n => day(n.date_str) >= cutoff);
  const events = (data.events || []).filter(e => !e.event_date || day(e.event_date) >= cutoff);

  return {
    cutoff,
    data: compact({
      products: data.products || [],
      plans,
      inventory,
      reports,
      events,
      calendarNotes
    })
  };
};
