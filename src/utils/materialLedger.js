// 원료 수불부 순수 함수. docs/material-ledger-design.md 참고.
// 수량은 기본 단위(g, ml, 개)로 저장한다.

// 단위 계열. SQL public.material_unit_family() 와 같은 규칙.
export const unitFamily = (unit) => {
  switch (String(unit || '').toLowerCase()) {
    case 'g':
    case 'kg':
      return 'mass';
    case 'ml':
    case 'l':
      return 'volume';
    default:
      return 'count';
  }
};

// 단가표 단위 1에 들어 있는 기본 단위 수 (kg → 1000 g, L → 1000 ml)
export const baseUnitFactor = (unit) => {
  const u = String(unit || '').toLowerCase();
  return u === 'kg' || u === 'l' ? 1000 : 1;
};

// 기본 단위 이름 (화면 표시용)
export const baseUnitLabel = (unit) => {
  const family = unitFamily(unit);
  if (family === 'mass') return 'g';
  if (family === 'volume') return 'ml';
  return unit || '개';
};

// 포장 단위 수량 → 기본 단위 수량. material: { packageQty, unit } (예: 25 kg 1포대)
export const packagesToBase = (packages, material) => {
  const n = Number(packages);
  const size = Number(material?.packageQty);
  if (!Number.isFinite(n) || !Number.isFinite(size) || size <= 0) return null;
  return n * size * baseUnitFactor(material.unit);
};

// ---------------------------------------------------------------------------
// 수불부 탭 (1단계 PR C): 원료 목록, 로트·잔량 계산, 입고·기초 재고 기록 만들기
// ---------------------------------------------------------------------------

export const LEDGER_KIND_LABELS = {
  opening: '기초 재고',
  receipt: '입고',
  use: '사용',
  adjust: '실사 조정',
  correction: '정정',
  reject: '부적합·반품'
};

// 수량 합산의 소수 오차 정리 (0.1 + 0.2 같은 값)
export const roundQty = (n) => Math.round(Number(n) * 1000) / 1000;

const numOrNull = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const isBlank = (v) => v === '' || v === null || v === undefined;
// 대기 중(아직 서버 시각이 없는) 항목은 가장 나중으로 본다
const LATEST = '￿';

// rpc('material_catalog') 한 줄 → 화면용 원료
export const mapCatalogRow = (r) => ({
  id: r.id,
  category: r.category || 'raw',
  name: r.name || '',
  manufacturer: r.manufacturer || '',
  supplier: r.supplier || '',
  packageQty: Number(r.package_qty) || 0,
  unit: r.unit || 'g',
  ledgerExcluded: !!r.ledger_excluded,
  isInactive: !!r.is_inactive,
  safetyStock: numOrNull(r.safety_stock),
  expiryAlertDays: isBlank(r.expiry_alert_days) ? 7 : Number(r.expiry_alert_days),
  materialCode: r.material_code || ''
});

// 수불부에 보이는 원료: 관리 제외는 늘 빼고, 사용 중지는 기본으로 숨긴다
export const ledgerMaterials = (catalog = [], { includeInactive = false } = {}) =>
  catalog.filter(m => !m.ledgerExcluded && (includeInactive || !m.isInactive));

// --- DB 행 ↔ 화면 객체 -------------------------------------------------------

export const rowToLot = (r) => ({
  id: r.id,
  materialId: r.material_id,
  lotNo: r.lot_no,
  lotNoInternal: !!r.lot_no_internal,
  receivedDate: r.received_date,
  expiryDate: r.expiry_date,
  manufacturedDate: r.manufactured_date || null,
  supplier: r.supplier || '',
  receivedQty: Number(r.received_qty) || 0,
  isOpening: !!r.is_opening,
  inspectionAppearance: r.inspection_appearance ?? null,
  inspectionTemperature: r.inspection_temperature ?? null,
  inspectionLabeling: r.inspection_labeling ?? null,
  inspectionNote: r.inspection_note || '',
  inspectedBy: r.inspected_by || null,
  status: r.status || 'accepted',
  rejectReason: r.reject_reason || '',
  createdBy: r.created_by || null,
  createdAt: r.created_at || null
});

export const lotToRow = (l) => ({
  id: l.id,
  material_id: l.materialId,
  lot_no: l.lotNo,
  lot_no_internal: !!l.lotNoInternal,
  received_date: l.receivedDate,
  expiry_date: l.expiryDate,
  manufactured_date: l.manufacturedDate || null,
  supplier: l.supplier || null,
  received_qty: l.receivedQty,
  is_opening: !!l.isOpening,
  inspection_appearance: l.inspectionAppearance ?? null,
  inspection_temperature: l.inspectionTemperature ?? null,
  inspection_labeling: l.inspectionLabeling ?? null,
  inspection_note: l.inspectionNote || null,
  inspected_by: l.inspectedBy || null,
  status: l.status || 'accepted',
  reject_reason: l.rejectReason || null,
  ...(l.createdBy ? { created_by: l.createdBy } : {})
});

export const rowToEntry = (r) => ({
  id: r.id,
  materialId: r.material_id,
  lotId: r.lot_id,
  entryDate: r.entry_date,
  kind: r.kind,
  quantity: Number(r.quantity) || 0,
  source: r.source || 'manual',
  sourceId: r.source_id || null,
  planId: r.plan_id || null,
  reason: r.reason || '',
  correctsId: r.corrects_id || null,
  createdBy: r.created_by || null,
  createdAt: r.created_at || null
});

export const entryToRow = (e) => ({
  id: e.id,
  material_id: e.materialId,
  lot_id: e.lotId,
  entry_date: e.entryDate,
  kind: e.kind,
  quantity: e.quantity,
  source: e.source || 'manual',
  source_id: e.sourceId || null,
  plan_id: e.planId || null,
  reason: e.reason || null,
  corrects_id: e.correctsId || null,
  ...(e.createdBy ? { created_by: e.createdBy } : {})
});

export const rowToLotPrice = (r) => ({
  id: r.id,
  lotId: r.lot_id,
  priceVatInclusive: Number(r.price_vat_inclusive) || 0,
  createdBy: r.created_by || null,
  createdAt: r.created_at || null
});

export const lotPriceToRow = (p) => ({
  id: p.id,
  lot_id: p.lotId,
  price_vat_inclusive: p.priceVatInclusive,
  ...(p.createdBy ? { created_by: p.createdBy } : {})
});

// --- 저장 대기열 위에 덮어 보기 ---------------------------------------------------

// 저장 대기열(outbox)의 종류 이름 → 목록. services/outbox.js 의 PUSHERS 와 같은 이름.
export const LEDGER_OUTBOX_KINDS = {
  ledgerLot: 'lots',
  ledgerEntry: 'entries',
  ledgerLotPrice: 'prices'
};

/**
 * 서버에서 읽은 로트·기록·단가에, 아직 전송되지 않은(대기 중인) 항목을 더해 보여 준다.
 * 추가만 하는 기록이므로 id 가 이미 있으면 서버 값을 쓴다. 대기 항목에는 pending: true.
 */
export const applyPendingLedger = ({ lots = [], entries = [], prices = [] }, queue = []) => {
  const out = { lots: lots.slice(), entries: entries.slice(), prices: prices.slice() };
  queue.forEach(({ kind, op, key, payload }) => {
    const list = LEDGER_OUTBOX_KINDS[kind];
    if (!list || op !== 'upsert' || !payload) return;
    if (out[list].some(x => x.id === key)) return;
    out[list].push({ ...payload, pending: true });
  });
  return out;
};

// --- 잔량·로트 -------------------------------------------------------------------

const sumBy = (entries, keyOf) => {
  const map = new Map();
  entries.forEach(e => {
    const k = keyOf(e);
    map.set(k, roundQty((map.get(k) || 0) + (Number(e.quantity) || 0)));
  });
  return map;
};

/** 로트별 잔량 (기록 합산) */
export const lotBalances = (entries = []) => sumBy(entries, e => e.lotId);

/** 원료별 잔량 (기록 합산) */
export const materialBalances = (entries = []) => sumBy(entries, e => e.materialId);

/** 로트별 가장 최근 입고 단가 (단가는 추가만 하고 마지막 값이 그 로트의 단가) */
export const latestLotPrices = (prices = []) => {
  const map = new Map();
  prices.forEach(p => {
    const prev = map.get(p.lotId);
    if (!prev || (p.createdAt || LATEST) >= (prev.createdAt || LATEST)) map.set(p.lotId, p);
  });
  return map;
};

/**
 * 로트 목록 + 잔량 + 최근 단가. 유통기한이 빠른 순, 같으면 입고일·로트번호 순.
 * @returns {{...lot, balance:number, price:object|null}[]}
 */
export const summarizeLots = (lots = [], entries = [], prices = []) => {
  const balances = lotBalances(entries);
  const latest = latestLotPrices(prices);
  return lots
    .map(l => ({ ...l, balance: balances.get(l.id) || 0, price: latest.get(l.id) || null }))
    .sort((a, b) => (a.expiryDate || '').localeCompare(b.expiryDate || '')
      || (a.receivedDate || '').localeCompare(b.receivedDate || '')
      || (a.lotNo || '').localeCompare(b.lotNo || ''));
};

/** 원료별 현황: 잔량, 남은 정상 로트 수, 그중 가장 빠른 유통기한, 로트가 있는지 */
export const materialSummaries = (materials = [], lots = [], entries = []) => {
  const byMaterial = materialBalances(entries);
  const byLot = lotBalances(entries);
  return materials.map(m => {
    const mine = lots.filter(l => l.materialId === m.id);
    const open = mine.filter(l => l.status === 'accepted' && (byLot.get(l.id) || 0) > 0);
    const nearestExpiry = open.reduce((min, l) => (!min || l.expiryDate < min ? l.expiryDate : min), null);
    return {
      material: m,
      balance: byMaterial.get(m.id) || 0,
      openLotCount: open.length,
      nearestExpiry,
      hasRecords: mine.length > 0
    };
  });
};

/** 기록 정렬: 일자 → 작성 시각(대기 중은 맨 뒤) → id */
export const compareEntries = (a, b) =>
  (a.entryDate || '').localeCompare(b.entryDate || '')
  || (a.createdAt || LATEST).localeCompare(b.createdAt || LATEST)
  || String(a.id).localeCompare(String(b.id));

/** 기록마다 그 기록 뒤의 원료 잔량(원료별 누계). Map: entryId → 잔량 */
export const runningBalances = (entries = []) => {
  const totals = new Map();
  const result = new Map();
  entries.slice().sort(compareEntries).forEach(e => {
    const next = roundQty((totals.get(e.materialId) || 0) + (Number(e.quantity) || 0));
    totals.set(e.materialId, next);
    result.set(e.id, next);
  });
  return result;
};

/** 기간(양 끝 포함)·원료로 기록을 고른다. 비어 있는 조건은 제한 없음 */
export const entriesInPeriod = (entries = [], { from = '', to = '', materialId = '' } = {}) =>
  entries
    .filter(e => (!from || e.entryDate >= from) && (!to || e.entryDate <= to) && (!materialId || e.materialId === materialId))
    .sort(compareEntries);

// --- 시작일 -----------------------------------------------------------------------

/**
 * 수불부 시작일 = 기초 재고 기록의 일자. 따로 저장하지 않고 첫 기초 재고 기록이 정한다.
 * 기초 재고 기록이 없으면 null.
 */
export const ledgerStartDate = (entries = []) =>
  entries.filter(e => e.kind === 'opening').reduce((min, e) => (!min || e.entryDate < min ? e.entryDate : min), null);

/** 기초 재고 일자 검사. 시작일이 있으면 그날만, 없으면 오늘 이전이고 가장 이른 기록보다 늦지 않아야 한다 */
export const validateStartDate = (date, entries = [], today = '') => {
  if (!date) return '시작일을 입력하세요.';
  const start = ledgerStartDate(entries);
  if (start) return date === start ? null : `수불부 시작일은 ${start} 입니다. 기초 재고는 그날로만 입력합니다.`;
  if (today && date > today) return '시작일은 오늘 이후로 정할 수 없습니다.';
  const earliest = entries.reduce((min, e) => (!min || e.entryDate < min ? e.entryDate : min), null);
  if (earliest && date > earliest) return `이미 ${earliest} 기록이 있어 시작일은 그날이나 그 이전이어야 합니다.`;
  return null;
};

// --- 로트번호 ---------------------------------------------------------------------

/** 내부 로트번호에 쓰는 원료코드. 원료코드가 비어 있으면 단가표 id 의 숫자 끝 6자리로 대신한다(M123456) */
export const lotCodeFor = (material) => {
  const code = String(material?.materialCode || '').trim();
  if (code) return code;
  const digits = String(material?.id || '').replace(/\D/g, '');
  return digits ? `M${digits.slice(-6)}` : String(material?.id || 'M');
};

/** 내부 로트번호 `원료코드-입고일(YYYYMMDD)-순번(2자리)`. 같은 원료·같은 날 내부 번호의 다음 순번 */
export const nextInternalLotNo = (material, receivedDate, lots = []) => {
  const prefix = `${lotCodeFor(material)}-${String(receivedDate || '').replace(/-/g, '')}-`;
  const maxSeq = lots
    .filter(l => l.materialId === material?.id && String(l.lotNo || '').startsWith(prefix))
    .reduce((max, l) => {
      const n = parseInt(String(l.lotNo).slice(prefix.length), 10);
      return Number.isFinite(n) && n > max ? n : max;
    }, 0);
  return `${prefix}${String(maxSeq + 1).padStart(2, '0')}`;
};

// --- 입력 수량 ---------------------------------------------------------------------

/** 입력 수량 → 기본 단위. qtyMode: 'package'(포장 단위) | 'base'(g·ml·개). 잘못되면 null */
export const inputToBase = (qty, qtyMode, material) => {
  if (isBlank(qty)) return null;
  const base = qtyMode === 'package' ? packagesToBase(qty, material) : Number(qty);
  return Number.isFinite(base) ? roundQty(base) : null;
};

// --- 입고 ---------------------------------------------------------------------------

export const INSPECTION_ITEMS = [
  { key: 'appearance', label: '외관' },
  { key: 'temperature', label: '온도' },
  { key: 'labeling', label: '표시사항' }
];

/** 검사 3항목 중 하나라도 부적합(false)이면 부적합 */
export const isRejected = (inspection = {}) => INSPECTION_ITEMS.some(i => inspection?.[i.key] === false);

const quantityErrors = (qty, qtyMode, material, label = '') => {
  if (!material) return [];
  if (qtyMode === 'package' && !(material.packageQty > 0)) {
    return [`${label}단가표에 포장 용량이 없어 포장 단위로 입력할 수 없습니다.`];
  }
  return inputToBase(qty, qtyMode, material) > 0 ? [] : [`${label}수량을 0보다 크게 입력하세요.`];
};

/**
 * 입고 입력 검사. 오류 문구 배열(없으면 빈 배열).
 * form: { receivedDate, qty, qtyMode, supplier, supplierLotNo, expiryDate, manufacturedDate,
 *         inspection: { appearance, temperature, labeling } (true·false·null), inspectionNote, inspectedBy, rejectReason, price }
 */
export const validateReceipt = (form, material, { startDate = null, today = '' } = {}) => {
  const errors = [];
  if (!material) errors.push('원료를 고르세요.');
  if (!form.receivedDate) errors.push('입고일을 입력하세요.');
  else {
    if (startDate && form.receivedDate < startDate) errors.push(`입고일이 수불부 시작일(${startDate})보다 빠릅니다.`);
    if (today && form.receivedDate > today) errors.push('입고일은 오늘 이후로 입력할 수 없습니다.');
  }
  errors.push(...quantityErrors(form.qty, form.qtyMode, material));
  if (!form.expiryDate) errors.push('유통기한을 입력하세요.');
  else if (form.receivedDate && form.expiryDate < form.receivedDate) errors.push('유통기한이 입고일보다 빠릅니다.');
  if (form.manufacturedDate && form.receivedDate && form.manufacturedDate > form.receivedDate) {
    errors.push('제조일자가 입고일보다 늦습니다.');
  }
  const inspection = form.inspection || {};
  if (INSPECTION_ITEMS.some(i => inspection[i.key] !== true && inspection[i.key] !== false)) {
    errors.push('입고 검사 3항목(외관·온도·표시사항)을 모두 판정하세요.');
  }
  if (!form.inspectedBy) errors.push('확인자를 고르세요.');
  if (isRejected(inspection) && !String(form.rejectReason || '').trim()) errors.push('부적합 사유를 입력하세요.');
  if (!isBlank(form.price)) {
    const p = Number(form.price);
    if (!Number.isFinite(p) || p < 0) errors.push('입고 단가를 0 이상 숫자로 입력하세요.');
  }
  return errors;
};

/**
 * 입고 1건 → 로트 + 기록 (+ 단가). 부적합이면 rejected 로트 + reject 기록(수량 0), 단가는 넣지 않는다.
 * @param {object} ctx { lots: 기존 로트(대기 포함), newId: () => string, userId }
 * @returns {{ lot, entry, price: object|null, rejected: boolean }}
 */
export const buildReceipt = (form, material, { lots = [], newId, userId = null }) => {
  const rejected = isRejected(form.inspection);
  const qty = inputToBase(form.qty, form.qtyMode, material);
  const supplierLotNo = String(form.supplierLotNo || '').trim();
  const rejectReason = rejected ? String(form.rejectReason || '').trim() : '';
  const lot = {
    id: newId(),
    materialId: material.id,
    lotNo: supplierLotNo || nextInternalLotNo(material, form.receivedDate, lots),
    lotNoInternal: !supplierLotNo,
    receivedDate: form.receivedDate,
    expiryDate: form.expiryDate,
    manufacturedDate: form.manufacturedDate || null,
    supplier: String(form.supplier || '').trim(),
    receivedQty: qty,
    isOpening: false,
    inspectionAppearance: form.inspection.appearance,
    inspectionTemperature: form.inspection.temperature,
    inspectionLabeling: form.inspection.labeling,
    inspectionNote: String(form.inspectionNote || '').trim(),
    inspectedBy: form.inspectedBy,
    status: rejected ? 'rejected' : 'accepted',
    rejectReason,
    createdBy: userId
  };
  const entry = {
    id: newId(),
    materialId: material.id,
    lotId: lot.id,
    entryDate: form.receivedDate,
    kind: rejected ? 'reject' : 'receipt',
    quantity: rejected ? 0 : qty,
    source: 'manual',
    reason: rejectReason,
    createdBy: userId
  };
  const price = !rejected && !isBlank(form.price)
    ? { id: newId(), lotId: lot.id, priceVatInclusive: Number(form.price), createdBy: userId }
    : null;
  return { lot, entry, price, rejected };
};

/** 입고 단가가 단가표의 현재 단가와 다른지 (1원 미만 차이는 같다고 본다) */
export const priceDiffers = (price, currentPrice) =>
  !isBlank(price) && Number.isFinite(Number(price)) && Number.isFinite(Number(currentPrice))
  && Math.abs(Number(price) - Number(currentPrice)) >= 1;

// --- 기초 재고 -------------------------------------------------------------------

/**
 * 기초 재고 입력 검사. rows: [{ lotNo, expiryDate, manufacturedDate, qty, qtyMode }]
 * @returns {string[]} 오류 문구
 */
export const validateOpening = (rows = [], material, { startDate, entries = [], today = '' } = {}) => {
  const errors = [];
  if (!material) errors.push('원료를 고르세요.');
  const dateError = validateStartDate(startDate, entries, today);
  if (dateError) errors.push(dateError);
  if (rows.length === 0) errors.push('로트를 한 줄 이상 입력하세요.');
  rows.forEach((r, i) => {
    const label = `${i + 1}번 줄: `;
    if (!r.expiryDate) errors.push(`${label}유통기한을 입력하세요.`);
    errors.push(...quantityErrors(r.qty, r.qtyMode, material, label));
    if (r.manufacturedDate && startDate && r.manufacturedDate > startDate) errors.push(`${label}제조일자가 시작일보다 늦습니다.`);
  });
  return errors;
};

/**
 * 기초 재고 → 로트(is_opening, 입고일 = 시작일) + opening 기록. 로트번호가 비면 내부 번호를 붙인다.
 * @returns {{ lot, entry }[]}
 */
export const buildOpening = (rows, material, { startDate, lots = [], newId, userId = null }) => {
  const known = lots.slice();
  return rows.map(r => {
    const given = String(r.lotNo || '').trim();
    const qty = inputToBase(r.qty, r.qtyMode, material);
    const lot = {
      id: newId(),
      materialId: material.id,
      lotNo: given || nextInternalLotNo(material, startDate, known),
      lotNoInternal: !given,
      receivedDate: startDate,
      expiryDate: r.expiryDate,
      manufacturedDate: r.manufacturedDate || null,
      supplier: String(material.supplier || '').trim(),
      receivedQty: qty,
      isOpening: true,
      inspectionAppearance: null,
      inspectionTemperature: null,
      inspectionLabeling: null,
      inspectionNote: '',
      inspectedBy: null,
      status: 'accepted',
      rejectReason: '',
      createdBy: userId
    };
    known.push(lot);
    const entry = {
      id: newId(),
      materialId: material.id,
      lotId: lot.id,
      entryDate: startDate,
      kind: 'opening',
      quantity: qty,
      source: 'manual',
      reason: '',
      createdBy: userId
    };
    return { lot, entry };
  });
};

/** 기본 단위 수량 표시 (예: 1,234.5 g) */
export const formatQty = (qty, unit) =>
  `${roundQty(qty).toLocaleString('ko-KR', { maximumFractionDigits: 3 })} ${baseUnitLabel(unit)}`;
