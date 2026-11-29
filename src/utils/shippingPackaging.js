// 원료 수불부 3단계: 출고 포장재 계산 (docs/material-ledger-design.md 5장, 8장 3단계 PR H).
// 출고표(shipping_charts.results: [{ orderType, count }])와 박스 규칙표·상품명 연결표로 박스·부자재 사용량을 제안한다.
// 순수 함수만 둔다. 화면·서버 호출은 components/ledger, services 에서 한다.
import {
  unitFamily, roundQty, correctedIds, correctionBlocker, buildCorrection, usableLots, allocateLots, USAGE_LINE_STATUS
} from './materialLedger.js';

// ---------------------------------------------------------------------------
// 주문 구성 되살리기
// ---------------------------------------------------------------------------

const isBlank = (v) => v === '' || v === null || v === undefined;

const ORDER_ITEM_RE = /\s*(.+?)\s*\[(\d+)개\]\s*(?:,|$)/gy;

/**
 * 출고표 구성 문자열 → 주문 1건의 상품 목록. orderParser.parseRawOrderRows 가 만든 모양을 거꾸로 읽는다.
 * "위시그릭 019 [1개], 위시크림 블랙카카오밀키웨이 [2개]" → [{ name: '위시그릭 019', qty: 1 }, { name: '…', qty: 2 }]
 * 상품명 안에 쉼표가 있어도 "[n개]" 로 끝나는 곳까지를 한 상품으로 본다. 모양이 맞지 않으면 [].
 */
export const parseOrderType = (orderType) => {
  const text = String(orderType || '').trim();
  if (!text) return [];
  const items = [];
  ORDER_ITEM_RE.lastIndex = 0;
  let m;
  let end = 0;
  while ((m = ORDER_ITEM_RE.exec(text)) !== null) {
    items.push({ name: m[1].trim(), qty: Number(m[2]) });
    end = ORDER_ITEM_RE.lastIndex;
    if (end >= text.length) break;
  }
  if (end < text.length || items.some(i => !i.name || !(i.qty > 0))) return [];
  return items;
};

// ---------------------------------------------------------------------------
// 상품명 연결표 (order_item_mappings)
// ---------------------------------------------------------------------------

/** 연결표 키: 앞뒤 공백을 뺀 정리된 상품명(cleanItemName 결과) */
export const orderNameKey = (name) => String(name || '').trim();

const mappingIndex = (mappings = []) => new Map(mappings.map(m => [orderNameKey(m.orderName), m]));

/** 연결의 "요거트 몇 개로 칠지" (없거나 잘못된 값은 1) */
export const yogurtsPerUnitOf = (mapping) => {
  const n = Number(mapping?.yogurtsPerUnit);
  return mapping && Number.isFinite(n) && n >= 0 ? n : 1;
};

/**
 * 주문 1건의 총 요거트 개수. 연결된 상품명은 수량 × 요거트 몇 개로 칠지, 연결 안 된 상품명은 수량 그대로 센다.
 * @returns {{ count: number, unmapped: string[] }}
 */
export const orderYogurtCount = (items = [], mappings = []) => {
  const byName = mappings instanceof Map ? mappings : mappingIndex(mappings);
  let count = 0;
  const unmapped = [];
  items.forEach(({ name, qty }) => {
    const mapping = byName.get(orderNameKey(name));
    if (!mapping && !unmapped.includes(name)) unmapped.push(name);
    count += (Number(qty) || 0) * yogurtsPerUnitOf(mapping);
  });
  return { count: Math.round(count * 1000) / 1000, unmapped };
};

/** 출고표에서 연결표에 없는 상품명 (출고표 저장 때 물어볼 목록) */
export const unmappedOrderNames = (results = [], mappings = []) => {
  const byName = mappingIndex(mappings);
  const out = [];
  results.forEach(r => parseOrderType(r.orderType).forEach(({ name }) => {
    if (!byName.has(orderNameKey(name)) && !out.includes(name)) out.push(name);
  }));
  return out;
};

export const rowToMapping = (r) => ({
  orderName: r.order_name,
  productId: r.product_id || null,
  yogurtsPerUnit: r.yogurts_per_unit === null || r.yogurts_per_unit === undefined ? 1 : Number(r.yogurts_per_unit),
  updatedBy: r.updated_by || null,
  updatedAt: r.updated_at || null
});

export const mappingToRow = (m) => ({
  order_name: orderNameKey(m.orderName),
  product_id: m.productId || null,
  yogurts_per_unit: yogurtsPerUnitOf(m),
  ...(m.updatedBy ? { updated_by: m.updatedBy } : {}),
  updated_at: m.updatedAt || new Date().toISOString()
});

/** 서버 연결표 위에 저장 대기 중인 연결을 덮어 보인다 (같은 상품명은 대기 값이 이김). 대기 항목에는 pending: true */
export const applyPendingMappings = (mappings = [], pending = []) => {
  const out = mappings.slice();
  pending.forEach(p => {
    const key = orderNameKey(p.orderName);
    const idx = out.findIndex(m => orderNameKey(m.orderName) === key);
    const next = { ...p, orderName: key, pending: true };
    if (idx === -1) out.push(next);
    else out[idx] = next;
  });
  return out;
};

/**
 * 연결 입력 검사. forms: [{ orderName, productId, yogurtsPerUnit }]
 * 요거트 몇 개로 칠지는 0 이상 숫자 (0 = 박스 개수에 세지 않는 상품, 예: 스푼)
 */
export const validateMappings = (forms = []) => {
  const errors = [];
  forms.forEach(f => {
    const n = Number(f.yogurtsPerUnit);
    if (isBlank(f.yogurtsPerUnit) || !Number.isFinite(n) || n < 0 || n > 999) {
      errors.push(`${f.orderName}: 요거트 몇 개로 칠지 0~999 사이 숫자로 입력하세요.`);
    }
  });
  return errors;
};

/** 입력 → 저장할 연결 */
export const buildMappings = (forms = [], { userId = null, now = new Date().toISOString() } = {}) =>
  forms.map(f => ({
    orderName: orderNameKey(f.orderName),
    productId: f.productId || null,
    yogurtsPerUnit: Number(f.yogurtsPerUnit),
    updatedBy: userId,
    updatedAt: now
  }));

// ---------------------------------------------------------------------------
// 박스 규칙표 (shipping_pack_rules): 박스 1종 = 1행
// ---------------------------------------------------------------------------

/** 박스·함께 쓰는 부자재로 고를 수 있는 단가표 항목: 관리 제외가 아니고 개 계열 단위 */
export const packableMaterials = (catalog = []) =>
  catalog.filter(m => !m.ledgerExcluded && unitFamily(m.unit) === 'count');

const materialProblem = (material) => {
  if (!material) return 'unlinked';
  if (material.ledgerExcluded) return 'excluded';
  if (unitFamily(material.unit) !== 'count') return 'otherUnit';
  return null;
};

/**
 * 계산에 쓸 박스: 사용 중이고, 최대 개수가 1 이상 정수이고, 박스 원료가 단가표의 개 단위 관리 항목인 것. 최대 개수 작은 순.
 * 박스 원료에 문제가 있는 규칙은 invalid 로 따로 돌려준다.
 * @returns {{ boxes: object[], invalid: { rule, problem }[] }}
 */
export const usableBoxes = (rules = [], catalog = []) => {
  const byId = new Map(catalog.map(m => [m.id, m]));
  const boxes = [];
  const invalid = [];
  rules.forEach(rule => {
    if (!rule || rule.isActive === false) return;
    const capacity = Number(rule.capacity);
    if (!Number.isInteger(capacity) || capacity < 1) return;
    const material = byId.get(rule.materialId);
    const problem = materialProblem(material);
    if (problem) { invalid.push({ rule, problem }); return; }
    boxes.push({ ...rule, capacity, material });
  });
  boxes.sort((a, b) => a.capacity - b.capacity || String(a.id).localeCompare(String(b.id)));
  return { boxes, invalid };
};

/**
 * 주문 1건(총 요거트 count 개)에 쓰는 박스 (5장).
 * - 들어가는 가장 작은 박스 1개.
 * - 가장 큰 박스보다 많으면 가장 큰 박스를 채울 만큼 쓰고, 나머지는 그 개수가 들어가는 가장 작은 박스.
 * boxes: usableBoxes().boxes (최대 개수 작은 순)
 * @returns {{ box, n }[] | null} 박스가 하나도 없으면 null, count 가 0 이하면 []
 */
export const pickBoxes = (count, boxes = []) => {
  const want = Math.ceil(Number(count) || 0);
  if (want <= 0) return [];
  if (boxes.length === 0) return null;
  const largest = boxes[boxes.length - 1];
  const out = [];
  let left = want;
  const fullLargest = left > largest.capacity ? Math.floor((left - 1) / largest.capacity) : 0;
  if (fullLargest > 0) {
    out.push({ box: largest, n: fullLargest });
    left -= fullLargest * largest.capacity;
  }
  const fit = boxes.find(b => b.capacity >= left);
  const same = out.find(o => o.box.id === fit.id);
  if (same) same.n += 1;
  else out.push({ box: fit, n: 1 });
  return out;
};

/** 규칙표 미리보기: 1~upTo 개 주문이면 어떤 박스를 쓰는지. [{ count, boxes: [{ name, n }] | null }] */
export const boxPreview = (boxes = [], upTo = 10) => {
  const rows = [];
  for (let count = 1; count <= upTo; count++) {
    const picked = pickBoxes(count, boxes);
    rows.push({ count, boxes: picked ? picked.map(p => ({ id: p.box.id, name: p.box.material?.name || '', n: p.n })) : null });
  }
  return rows;
};

/**
 * 박스 규칙 입력 검사.
 * form: { id?, materialId, capacity, extras: [{ materialId, qty }], isActive }
 * others: 다른 규칙들 (사용 중인 규칙끼리 박스 원료·최대 개수가 겹치면 안 된다)
 */
export const validateBoxRule = (form, others = [], catalog = []) => {
  const errors = [];
  const byId = new Map(catalog.map(m => [m.id, m]));
  const material = byId.get(form.materialId);
  if (!form.materialId) errors.push('박스를 고르세요.');
  else if (materialProblem(material)) errors.push('박스는 단가표의 개 단위 항목 중 수불부 관리 제외가 아닌 것만 고를 수 있습니다.');
  const capacity = Number(form.capacity);
  if (isBlank(form.capacity) || !Number.isInteger(capacity) || capacity < 1 || capacity > 999) {
    errors.push('최대 개수는 1~999 사이 정수로 입력하세요.');
  }
  if (form.isActive !== false) {
    const active = others.filter(o => o.id !== form.id && o.isActive !== false);
    if (form.materialId && active.some(o => o.materialId === form.materialId)) errors.push('같은 박스의 규칙이 이미 있습니다.');
    if (Number.isInteger(capacity) && active.some(o => Number(o.capacity) === capacity)) {
      errors.push(`최대 ${capacity}개인 박스가 이미 있습니다. 박스마다 최대 개수를 다르게 정하세요.`);
    }
  }
  const seen = new Set();
  (form.extras || []).forEach((x, i) => {
    const label = `함께 쓰는 부자재 ${i + 1}`;
    if (!x.materialId) { errors.push(`${label}: 부자재를 고르세요.`); return; }
    if (materialProblem(byId.get(x.materialId))) errors.push(`${label}: 개 단위 관리 항목만 고를 수 있습니다.`);
    if (x.materialId === form.materialId) errors.push(`${label}: 박스 자신은 고를 수 없습니다.`);
    if (seen.has(x.materialId)) errors.push(`${label}: 같은 부자재가 두 번 있습니다.`);
    seen.add(x.materialId);
    const qty = Number(x.qty);
    if (isBlank(x.qty) || !Number.isFinite(qty) || qty <= 0) errors.push(`${label}: 박스 1개당 개수를 0보다 크게 입력하세요.`);
  });
  return errors;
};

/** 입력 → 저장할 규칙 */
export const buildBoxRule = (form, { newId, userId = null, now = new Date().toISOString() }) => ({
  id: form.id || newId(),
  materialId: form.materialId,
  capacity: Number(form.capacity),
  extras: (form.extras || []).map(x => ({ materialId: x.materialId, qty: Number(x.qty) })),
  isActive: form.isActive !== false,
  updatedBy: userId,
  updatedAt: now
});

export const boxRuleToForm = (rule = null) => ({
  id: rule?.id || null,
  materialId: rule?.materialId || '',
  capacity: rule ? String(rule.capacity) : '',
  extras: (rule?.extras || []).map(x => ({ materialId: x.materialId, qty: String(x.qty) })),
  isActive: rule ? rule.isActive !== false : true
});

export const rowToBoxRule = (r) => ({
  id: r.id,
  materialId: r.material_id,
  capacity: Number(r.capacity) || 0,
  extras: Array.isArray(r.extras) ? r.extras.map(x => ({ materialId: x.material_id, qty: Number(x.qty) || 0 })) : [],
  isActive: r.is_active !== false,
  updatedBy: r.updated_by || null,
  updatedAt: r.updated_at || null
});

export const boxRuleToRow = (rule) => ({
  id: rule.id,
  material_id: rule.materialId,
  capacity: rule.capacity,
  extras: (rule.extras || []).map(x => ({ material_id: x.materialId, qty: x.qty })),
  is_active: rule.isActive !== false,
  ...(rule.updatedBy ? { updated_by: rule.updatedBy } : {}),
  updated_at: rule.updatedAt || new Date().toISOString()
});

/** 서버 규칙 위에 저장 대기 중인 규칙을 덮어 보인다 (같은 id 는 대기 값이 이김). 대기 항목에는 pending: true */
export const applyPendingBoxRules = (rules = [], pending = []) => {
  const out = rules.slice();
  pending.forEach(p => {
    const idx = out.findIndex(r => r.id === p.id);
    if (idx === -1) out.push({ ...p, pending: true });
    else out[idx] = { ...p, pending: true };
  });
  return out;
};

// ---------------------------------------------------------------------------
// 출고표 → 포장재 제안값
// ---------------------------------------------------------------------------

/**
 * 출고표 1장의 포장재 제안값. 2단계 확정 화면과 같은 모양.
 * chart: { date, results: [{ orderType, count }] }
 * @returns {{
 *   lines: { materialId, name, unit, suggested }[],
 *   skipped: { unmapped: string[], unparsed: string[], noBoxOrders: number, invalidRules: string[], unlinked: string[], excluded: string[], otherUnit: string[] },
 *   orders: number
 * }}
 *   - unmapped: 연결표에 없는 상품명 (수량 그대로 세어 계산은 했음)
 *   - unparsed: 구성 문자열을 읽지 못한 줄 (계산에서 뺌)
 *   - noBoxOrders: 사용할 박스 규칙이 없어 계산하지 못한 주문 수
 *   - invalidRules: 박스 원료가 단가표에 없거나 관리 제외·개 단위가 아닌 규칙의 이름
 *   - unlinked·excluded·otherUnit: 함께 쓰는 부자재 중 뺀 것
 */
export const suggestShippingUsage = (chart, { boxRules = [], mappings = [], catalog = [] } = {}) => {
  const byId = new Map(catalog.map(m => [m.id, m]));
  const byName = mappingIndex(mappings);
  const { boxes, invalid } = usableBoxes(boxRules, catalog);
  const skipped = { unmapped: [], unparsed: [], noBoxOrders: 0, invalidRules: [], unlinked: [], excluded: [], otherUnit: [] };
  const note = (list, name) => { if (name && !list.includes(name)) list.push(name); };
  invalid.forEach(({ rule }) => note(skipped.invalidRules, byId.get(rule.materialId)?.name || '단가표에 없는 박스'));

  const lines = new Map();
  const add = (material, qty) => {
    const prev = lines.get(material.id);
    lines.set(material.id, { materialId: material.id, name: material.name, unit: material.unit, raw: (prev ? prev.raw : 0) + qty });
  };

  let orders = 0;
  (chart?.results || []).forEach(r => {
    const n = Math.max(0, Math.floor(Number(r.count) || 0));
    if (n === 0) return;
    const items = parseOrderType(r.orderType);
    if (items.length === 0) { note(skipped.unparsed, String(r.orderType || '')); return; }
    orders += n;
    const { count, unmapped } = orderYogurtCount(items, byName);
    unmapped.forEach(name => note(skipped.unmapped, name));
    const picked = pickBoxes(count, boxes);
    if (picked === null) { skipped.noBoxOrders += n; return; }
    picked.forEach(({ box, n: boxCount }) => {
      add(box.material, boxCount * n);
      (box.extras || []).forEach(x => {
        const material = byId.get(x.materialId);
        const problem = materialProblem(material);
        if (problem === 'unlinked') { note(skipped.unlinked, '단가표에 없는 부자재'); return; }
        if (problem) { note(skipped[problem], material.name); return; }
        add(material, (Number(x.qty) || 0) * boxCount * n);
      });
    });
  });

  return {
    lines: [...lines.values()]
      .map(({ raw, ...l }) => ({ ...l, suggested: Math.round(raw * 10) / 10 }))
      .filter(l => l.suggested > 0),
    skipped,
    orders
  };
};

// ---------------------------------------------------------------------------
// 출고표 재저장 정정 (설계 문서 5장, 8장 3단계 PR J)
// 포장재를 확정한 날의 출고표를 다시 저장해 제안값이 바뀌면, 바뀐 포장재만 이전 사용 기록을 정확히 취소(정정)하고
// 새 수량으로 사용 기록을 다시 남긴다. 사유는 "출고표 재저장".
// ---------------------------------------------------------------------------

export const RESAVE_REASON = '출고표 재저장';

const sameQty = (a, b) => roundQty(Number(a) || 0) === roundQty(Number(b) || 0);

/**
 * 제안값이 바뀐 포장재 id. 원료마다 마지막 확정 줄의 제안값(suggested)과 새 제안값을 비교한다.
 * - 로트가 없어 미확정으로 남은 줄(no_lot)은 보지 않는다 (확정 화면이 새 제안값으로 처리한다).
 * - 새로 생긴 포장재는 0 → 새 값, 없어진 포장재는 이전 값 → 0 으로 본다.
 * - 작업자가 제안값과 다르게 확정했어도 제안값이 그대로면 바뀌지 않은 것으로 본다.
 * status: usageStatus() 결과, suggestion: suggestShippingUsage() 결과
 * @returns {string[]}
 */
export const shippingResaveChangedIds = (status, suggestion) => {
  if (!status || status.state === 'none' || !suggestion) return [];
  const prev = new Map();
  const noLot = new Set();
  status.lineByMaterial.forEach((l, id) => {
    if (l.status === USAGE_LINE_STATUS.noLot) noLot.add(id);
    else prev.set(id, l.suggested ?? 0);
  });
  const next = new Map((suggestion.lines || []).map(l => [l.materialId, l.suggested]));
  const ids = [...new Set([...prev.keys(), ...next.keys()])].filter(id => !noLot.has(id));
  return ids.filter(id => !sameQty(prev.get(id), next.get(id)));
};

/** 계획·출처의 아직 정정(취소)되지 않은 사용 기록. 수동 정정으로 다시 남긴 기록도 들어간다. */
export const liveUsageEntries = (planId, source, entries = []) => {
  const corrected = correctedIds(entries);
  return entries.filter(e => e.kind === 'use' && e.planId === planId && e.source === source && !corrected.has(e.id));
};

/**
 * 재저장 정정 화면의 줄. 바뀐 포장재마다 이전 제안값, 지금 기록된 양(정정되지 않은 사용 기록 합계), 새 제안값.
 * blocker: 이 포장재의 사용 기록이 아직 전송 대기 중이면 그 이유 (정정할 수 없음)
 * usageDate: 새 기록 일자 = 마지막 확정의 사용 일자 (정정 기록은 원래 기록의 일자를 따른다)
 * @returns {{ lines: { materialId, name, unit, prevSuggested, recorded, newSuggested, blocker }[], usageDate: string|null }}
 */
export const shippingResaveChanges = (status, suggestion, { planId, source = 'shipping', entries = [], catalog = [] } = {}) => {
  const ids = shippingResaveChangedIds(status, suggestion);
  const byId = new Map(catalog.map(m => [m.id, m]));
  const suggested = new Map((suggestion?.lines || []).map(l => [l.materialId, l]));
  const live = liveUsageEntries(planId, source, entries);
  const lines = ids.map(id => {
    const s = suggested.get(id);
    const m = byId.get(id);
    const mine = live.filter(e => e.materialId === id);
    const pending = mine.find(e => correctionBlocker(e, entries));
    return {
      materialId: id,
      name: s?.name || m?.name || id,
      unit: s?.unit || m?.unit || '개',
      prevSuggested: status.lineByMaterial.get(id)?.suggested ?? 0,
      recorded: roundQty(-mine.reduce((sum, e) => sum + (Number(e.quantity) || 0), 0)) || 0, // -0 이 아니게
      newSuggested: s?.suggested ?? 0,
      blocker: pending ? correctionBlocker(pending, entries) : null
    };
  });
  const last = status?.confirmations?.length ? status.confirmations[status.confirmations.length - 1] : null;
  return { lines, usageDate: last?.usageDate || null };
};

/**
 * 재저장 정정 입력 검사. form: { date, lines: [{ materialId, name, qty, blocker }] }
 * canCorrect: 정정 기록은 "수불부 정정·조정" 권한자만 남길 수 있다(RLS).
 */
export const validateResave = (form, { canCorrect = false } = {}) => {
  const errors = [];
  if (!canCorrect) errors.push('정정 기록은 "수불부 정정·조정" 권한자만 남길 수 있습니다.');
  if (!form?.date) errors.push('사용 일자가 없습니다.');
  const lines = form?.lines || [];
  if (lines.length === 0) errors.push('바뀐 포장재가 없습니다.');
  lines.forEach(l => {
    if (l.blocker) errors.push(`${l.name}: ${l.blocker}`);
    if (isBlank(l.qty) || !Number.isFinite(Number(l.qty)) || Number(l.qty) < 0) errors.push(`${l.name}: 새 수량은 0 이상 숫자로 입력하세요.`);
  });
  return errors;
};

/**
 * 재저장 정정 기록 만들기.
 * 포장재마다 [정정되지 않은 사용 기록을 정확히 취소하는 정정 기록] + [새 수량을 유통기한 빠른 순으로 다시 배정한 사용 기록].
 * 배정은 취소분을 되돌린 잔량 기준이다. 새 수량 0 은 "안 씀", 로트가 없으면 "로트 없음"(미확정으로 남음).
 * 바뀐 포장재 줄만 담은 확정 기록을 더해, 다음 재저장 때는 새 제안값과 비교한다.
 * form: { date, lines: [{ materialId, newSuggested, qty }] }
 * @returns {{ entries: object[], confirmation: object, results: { materialId, cancelled, allocations, overdraw, status }[] }}
 */
export const buildResaveCorrection = (form, { planId, source = 'shipping', sourceId = null, entries = [], lots = [], newId, userId = null }) => {
  const live = liveUsageEntries(planId, source, entries);
  const out = [];
  const results = [];
  let after = entries.slice();
  const lines = (form.lines || []).map(l => {
    const cancels = live.filter(e => e.materialId === l.materialId)
      .map(e => buildCorrection(e, { reason: RESAVE_REASON }, { newId, userId })[0]);
    out.push(...cancels);
    after = [...after, ...cancels];
    const qty = roundQty(Number(l.qty) || 0);
    const cancelled = roundQty(cancels.reduce((s, e) => s + (Number(e.quantity) || 0), 0)); // 취소한 사용량 (양수)
    const usable = usableLots(l.materialId, lots, after, form.date);
    let status = USAGE_LINE_STATUS.used;
    let allocations = [];
    let overdraw = 0;
    if (!(qty > 0)) status = USAGE_LINE_STATUS.notUsed;
    else {
      const a = allocateLots(qty, usable);
      if (a.noLot) status = USAGE_LINE_STATUS.noLot;
      else {
        allocations = a.allocations;
        overdraw = a.overdraw;
        const uses = allocations.map(x => ({
          id: newId(), materialId: l.materialId, lotId: x.lotId, entryDate: form.date, kind: 'use',
          quantity: -x.qty, source, sourceId, planId, reason: RESAVE_REASON, createdBy: userId
        }));
        out.push(...uses);
        after = [...after, ...uses];
      }
    }
    results.push({ materialId: l.materialId, cancelled, allocations, overdraw, status });
    return { materialId: l.materialId, suggested: l.newSuggested ?? null, quantity: status === USAGE_LINE_STATUS.used ? qty : 0, status };
  });
  const confirmation = { id: newId(), planId, source, sourceId, usageDate: form.date, lines, createdBy: userId };
  return { entries: out, confirmation, results };
};
