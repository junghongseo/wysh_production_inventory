// 원료 수불부 순수 함수. docs/material-ledger-design.md 참고.
// 수량은 기본 단위(g, ml, 개)로 저장한다.
import { computeStandardYogurtRecipe, computeSubIngredientRecipe } from './recipeCalculator.js';
import { findBaseIngredient } from './baseYogurt.js';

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

// 반출: 생산이 아닌 다른 곳(원료를 함께 쓰는 다른 브랜드 등)으로 가져간 양.
// DB 에는 사용(use) 기록에 출처 'transfer' 로 남기고, 반출처·메모는 사유 칸에 "반출처 · 메모" 로 적는다.
export const TRANSFER_SOURCE = 'transfer';
export const isTransferEntry = (e) => e?.kind === 'use' && e?.source === TRANSFER_SOURCE;

/** 기록의 구분 이름 (사용 중 반출은 "반출") */
export const entryKindLabel = (e) => (isTransferEntry(e) ? '반출' : (LEDGER_KIND_LABELS[e?.kind] || e?.kind || ''));

/** 기록 조회 "구분" 거르기 항목. 'use' 는 반출을 뺀 생산 사용만, 'transfer' 는 반출만 */
// (상수 목록으로 둔다: 계산식으로 만들면 사용량 제안 Edge Function 묶음에 딸려 들어가 다시 배포해야 한다)
export const ENTRY_KIND_FILTERS = [
  { value: 'opening', label: '기초 재고' },
  { value: 'receipt', label: '입고' },
  { value: 'use', label: '사용' },
  { value: 'transfer', label: '반출' },
  { value: 'adjust', label: '실사 조정' },
  { value: 'correction', label: '정정' },
  { value: 'reject', label: '부적합·반품' }
];
export const entryMatchesKind = (e, key) => {
  if (!key) return true;
  if (key === 'transfer') return isTransferEntry(e);
  if (key === 'use') return e.kind === 'use' && !isTransferEntry(e);
  return e.kind === key;
};

// 수량 합산의 소수 오차 정리 (0.1 + 0.2 같은 값)
/** 소비기한이 필수인 원료인지. 부자재(용기·스티커·박스 등)는 소비기한이 없어 비워 둘 수 있다. */
export const expiryRequired = (material) => material?.category !== 'packaging';

/** 소비기한 비교: 빠른 순, 소비기한 없는 로트는 맨 뒤 */
const compareExpiry = (a, b) => (!a && !b ? 0 : !a ? 1 : !b ? -1 : a.localeCompare(b));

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
  expiryDate: r.expiry_date || '',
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
  expiry_date: l.expiryDate || null,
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
  ledgerLotPrice: 'prices',
  ledgerUsageConfirmation: 'confirmations'
};

/**
 * 서버에서 읽은 로트·기록·단가에, 아직 전송되지 않은(대기 중인) 항목을 더해 보여 준다.
 * 추가만 하는 기록이므로 id 가 이미 있으면 서버 값을 쓴다. 대기 항목에는 pending: true.
 */
export const applyPendingLedger = ({ lots = [], entries = [], prices = [], confirmations = [] }, queue = []) => {
  const out = { lots: lots.slice(), entries: entries.slice(), prices: prices.slice(), confirmations: confirmations.slice() };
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
 * 로트 목록 + 잔량 + 최근 단가. 소비기한이 빠른 순, 같으면 입고일·로트번호 순.
 * @returns {{...lot, balance:number, price:object|null}[]}
 */
export const summarizeLots = (lots = [], entries = [], prices = []) => {
  const balances = lotBalances(entries);
  const latest = latestLotPrices(prices);
  return lots
    .map(l => ({ ...l, balance: balances.get(l.id) || 0, price: latest.get(l.id) || null }))
    .sort((a, b) => compareExpiry(a.expiryDate, b.expiryDate)
      || (a.receivedDate || '').localeCompare(b.receivedDate || '')
      || (a.lotNo || '').localeCompare(b.lotNo || ''));
};

/** 원료별 현황: 잔량, 남은 정상 로트 수, 그중 가장 빠른 소비기한, 로트가 있는지 */
export const materialSummaries = (materials = [], lots = [], entries = []) => {
  const byMaterial = materialBalances(entries);
  const byLot = lotBalances(entries);
  return materials.map(m => {
    const mine = lots.filter(l => l.materialId === m.id);
    const open = mine.filter(l => l.status === 'accepted' && (byLot.get(l.id) || 0) > 0);
    const nearestExpiry = open.reduce((min, l) => (l.expiryDate && (!min || l.expiryDate < min) ? l.expiryDate : min), null);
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
export const entriesInPeriod = (entries = [], { from = '', to = '', materialId = '', planId = '' } = {}) =>
  entries
    .filter(e => (!from || e.entryDate >= from) && (!to || e.entryDate <= to) && (!materialId || e.materialId === materialId)
      && (!planId || e.planId === planId))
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
  if (!form.expiryDate) { if (expiryRequired(material)) errors.push('소비기한을 입력하세요.'); }
  else if (form.receivedDate && form.expiryDate < form.receivedDate) errors.push('소비기한이 입고일보다 빠릅니다.');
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
    expiryDate: form.expiryDate || null,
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
    if (!r.expiryDate && expiryRequired(material)) errors.push(`${label}소비기한을 입력하세요.`);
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
      expiryDate: r.expiryDate || null,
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

// ---------------------------------------------------------------------------
// 1단계 PR D: 원료 설정, 정정·취소, 실사 조정, 알림, 월간 수불부 출력
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;
const ymdToUtc = (ymd) => {
  const [y, m, d] = String(ymd || '').split('-').map(Number);
  return Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d) ? Date.UTC(y, m - 1, d) : NaN;
};

/** 두 날짜(YYYY-MM-DD) 사이 일수 (to - from). 잘못된 날짜면 null */
export const daysBetween = (from, to) => {
  const diff = ymdToUtc(to) - ymdToUtc(from);
  return Number.isFinite(diff) ? Math.round(diff / DAY_MS) : null;
};

// --- 원료 설정 (material_costs 의 수불부 칸) --------------------------------------

export const DEFAULT_EXPIRY_ALERT_DAYS = 7;

/** 단가표 항목(camelCase)의 수불부 설정 칸 */
export const LEDGER_SETTING_FIELDS = ['ledgerExcluded', 'isInactive', 'safetyStock', 'expiryAlertDays', 'materialCode'];

/** 원료코드 정리: 앞뒤 공백 제거, 영문 대문자. 비면 '' */
export const normalizeMaterialCode = (code) => String(code || '').trim().toUpperCase();

/**
 * 원료 설정 입력 검사.
 * form: { ledgerExcluded, isInactive, safetyStock(문자열·숫자·빈값), expiryAlertDays, materialCode }
 * others: 다른 원료 목록 (원료코드 중복 검사)
 */
export const validateMaterialSettings = (form, material, others = []) => {
  const errors = [];
  const code = normalizeMaterialCode(form.materialCode);
  if (code) {
    if (!/^[A-Z0-9]{1,12}$/.test(code)) errors.push('원료코드는 영문·숫자 12자 이내로 입력하세요 (하이픈·공백 없이).');
    const dup = others.find(o => o.id !== material?.id && normalizeMaterialCode(o.materialCode) === code);
    if (dup) errors.push(`원료코드 ${code} 는 이미 "${dup.name}" 에 쓰고 있습니다.`);
  }
  if (!isBlank(form.safetyStock)) {
    const n = Number(form.safetyStock);
    if (!Number.isFinite(n) || n < 0) errors.push('안전 재고량은 0 이상 숫자로 입력하세요 (비우면 알림 없음).');
  }
  const days = isBlank(form.expiryAlertDays) ? DEFAULT_EXPIRY_ALERT_DAYS : Number(form.expiryAlertDays);
  if (!Number.isInteger(days) || days < 0 || days > 365) errors.push('임박 알림 일수는 0~365 사이 정수로 입력하세요.');
  return errors;
};

/** 설정 입력 → 단가표 항목에 넣을 값 */
export const settingsToMaterialPatch = (form) => ({
  ledgerExcluded: !!form.ledgerExcluded,
  isInactive: !!form.isInactive,
  safetyStock: isBlank(form.safetyStock) ? null : roundQty(form.safetyStock),
  expiryAlertDays: isBlank(form.expiryAlertDays) ? DEFAULT_EXPIRY_ALERT_DAYS : Number(form.expiryAlertDays),
  materialCode: normalizeMaterialCode(form.materialCode)
});

/** 원료 → 설정 입력 초기값 */
export const materialToSettingsForm = (m = {}) => ({
  ledgerExcluded: !!m.ledgerExcluded,
  isInactive: !!m.isInactive,
  safetyStock: m.safetyStock === null || m.safetyStock === undefined ? '' : String(m.safetyStock),
  expiryAlertDays: String(m.expiryAlertDays ?? DEFAULT_EXPIRY_ALERT_DAYS),
  materialCode: m.materialCode || ''
});

/** 설정 입력이 원래 값과 다른지 */
export const settingsChanged = (form, material) => {
  const a = settingsToMaterialPatch(form);
  const b = settingsToMaterialPatch(materialToSettingsForm(material));
  return LEDGER_SETTING_FIELDS.some(f => a[f] !== b[f]);
};

/**
 * 원료 목록(rpc 결과)에 단가표(WyshContext, 저장 대기 포함)의 값을 덮어 보인다.
 * 원가 권한자가 설정을 바꾸면 수불부 목록이 바로 따라오게 하기 위함. 단가표에 그 칸이 없으면 목록 값을 둔다.
 */
export const mergeCatalogSettings = (catalog = [], priceTable = []) => {
  if (!priceTable || priceTable.length === 0) return catalog;
  const byId = new Map(priceTable.map(p => [p.id, p]));
  const fields = [...LEDGER_SETTING_FIELDS, 'name', 'manufacturer', 'supplier', 'packageQty', 'unit', 'category'];
  return catalog.map(m => {
    const p = byId.get(m.id);
    if (!p) return m;
    const patch = {};
    fields.forEach(f => { if (p[f] !== undefined) patch[f] = p[f]; });
    return { ...m, ...patch };
  });
};

/** 수불 기록이 있는 원료는 단위 계열(g·ml·개)을 바꿀 수 없다 (kg ↔ g 처럼 같은 계열은 된다) */
export const canChangeUnit = (oldUnit, newUnit, hasRecords) =>
  !hasRecords || unitFamily(oldUnit) === unitFamily(newUnit);

// --- 정정·취소 -------------------------------------------------------------------

/** 이미 정정(취소)된 기록 id 모음 */
export const correctedIds = (entries = []) => new Set(entries.filter(e => e.kind === 'correction' && e.correctsId).map(e => e.correctsId));

/**
 * 이 기록을 정정할 수 있는지. 정정 기록·부적합 기록은 안 되고, 한 기록은 한 번만 정정한다.
 * @returns {string|null} 안 되는 이유 (되면 null)
 */
export const correctionBlocker = (entry, entries = []) => {
  if (!entry) return '정정할 기록을 고르세요.';
  if (entry.kind === 'correction') return '정정 기록은 다시 정정할 수 없습니다. 새 기록으로 바로잡으세요.';
  if (entry.kind === 'reject') return '부적합·반품 기록은 정정할 수 없습니다. 잘못 판정했다면 새로 입고 등록하세요.';
  if (entry.pending) return '아직 서버로 전송되지 않은 기록입니다. 전송된 뒤 정정하세요.';
  if (correctedIds(entries).has(entry.id)) return '이미 정정(취소)된 기록입니다.';
  return null;
};

/** 바른 수량 입력 → 그 구분의 부호 있는 수량. 사용은 음수, 입고·기초는 양수, 실사 조정은 입력 부호 그대로 */
export const signedQuantityFor = (kind, qty) => {
  const n = roundQty(qty);
  if (kind === 'use') return -Math.abs(n);
  if (kind === 'adjust') return n;
  return Math.abs(n);
};

/** 정정 입력 검사. form: { reason, replaceQty } (replaceQty 가 비면 취소만) */
export const validateCorrection = (target, form, { entries = [], material = null } = {}) => {
  const errors = [];
  const blocker = correctionBlocker(target, entries);
  if (blocker) errors.push(blocker);
  if (!String(form.reason || '').trim()) errors.push('정정 사유를 입력하세요.');
  if (target && !blocker && !isBlank(form.replaceQty)) {
    const n = Number(form.replaceQty);
    if (!Number.isFinite(n)) errors.push('바른 수량을 숫자로 입력하세요.');
    else if (target.kind === 'adjust' ? n === 0 : n <= 0) {
      errors.push(target.kind === 'adjust'
        ? '바른 조정 수량은 0이 아니어야 합니다 (취소만 하려면 비워 두세요).'
        : '바른 수량은 0보다 크게 입력하세요 (취소만 하려면 비워 두세요).');
    } else if (signedQuantityFor(target.kind, n) === roundQty(target.quantity)) {
      errors.push('바른 수량이 원래 기록과 같습니다.');
    }
    if (material?.ledgerExcluded) errors.push('수불부 관리 제외 원료라 새 기록은 남길 수 없습니다. 취소만 할 수 있습니다.');
  }
  return errors;
};

/**
 * 정정 → [정정 기록(원래 수량을 정확히 취소)] + (바른 수량이 있으면) [같은 구분·같은 로트·같은 일자의 새 기록].
 * 원래 기록은 그대로 둔다. 작성 시각은 서버가 따로 남긴다.
 */
export const buildCorrection = (target, form, { newId, userId = null }) => {
  const reason = String(form.reason || '').trim();
  // 반출의 바른 기록은 반출처(사유 첫 칸)를 그대로 가져간다
  const replaceReason = isTransferEntry(target) && target.reason
    ? `${transferDestinationOf(target)} · 정정: ${reason}`
    : `정정: ${reason}`;
  const base = {
    materialId: target.materialId,
    lotId: target.lotId,
    entryDate: target.entryDate,
    source: target.source || 'manual',
    sourceId: target.sourceId || null,
    planId: target.planId || null,
    createdBy: userId
  };
  const out = [{ ...base, id: newId(), kind: 'correction', quantity: roundQty(-target.quantity), reason, correctsId: target.id }];
  if (!isBlank(form.replaceQty)) {
    out.push({ ...base, id: newId(), kind: target.kind, quantity: signedQuantityFor(target.kind, form.replaceQty), reason: replaceReason });
  }
  return out;
};

// --- 실사 조정 -------------------------------------------------------------------

/** 그날까지(그날 포함)의 로트별 잔량 */
export const lotBalancesAsOf = (entries = [], date = '') =>
  lotBalances(date ? entries.filter(e => e.entryDate <= date) : entries);

/** 실사 입력 검사. form: { date, reason, counts: { [lotId]: 입력값 } } — 빈 칸은 세지 않은 로트 */
export const validateStocktake = (form, { startDate = null, today = '' } = {}) => {
  const errors = [];
  if (!startDate) errors.push('기초 재고가 없어 실사를 할 수 없습니다. 기초 재고부터 입력하세요.');
  if (!form.date) errors.push('실사일을 입력하세요.');
  else {
    if (startDate && form.date < startDate) errors.push(`실사일이 수불부 시작일(${startDate})보다 빠릅니다.`);
    if (today && form.date > today) errors.push('실사일은 오늘 이후로 입력할 수 없습니다.');
  }
  const counted = Object.values(form.counts || {}).filter(v => !isBlank(v));
  if (counted.length === 0) errors.push('실사 수량을 한 로트 이상 입력하세요.');
  if (counted.some(v => !Number.isFinite(Number(v)) || Number(v) < 0)) errors.push('실사 수량은 0 이상 숫자로 입력하세요.');
  if (!String(form.reason || '').trim()) errors.push('실사 사유(예: 월간 실사)를 입력하세요.');
  return errors;
};

/**
 * 실사 → 로트마다 실사 조정 기록 (수량 = 실사 수량 - 그날까지 장부 잔량).
 * 차이가 없어도 0 으로 남긴다(그날 실사했다는 기록. 월 1회 실사 알림이 이것을 본다).
 * @returns {{ entry, lot, book:number, counted:number, diff:number }[]}
 */
export const buildStocktake = (form, lots = [], entries = [], { newId, userId = null }) => {
  const balances = lotBalancesAsOf(entries, form.date);
  const reason = String(form.reason || '').trim();
  const lotById = new Map(lots.map(l => [l.id, l]));
  return Object.entries(form.counts || {})
    .filter(([lotId, v]) => !isBlank(v) && lotById.has(lotId))
    .map(([lotId, v]) => {
      const lot = lotById.get(lotId);
      const book = balances.get(lotId) || 0;
      const counted = roundQty(v);
      const diff = roundQty(counted - book);
      return {
        lot, book, counted, diff,
        entry: { id: newId(), materialId: lot.materialId, lotId, entryDate: form.date, kind: 'adjust', quantity: diff, source: 'manual', reason, createdBy: userId }
      };
    });
};

export const STOCKTAKE_INTERVAL_DAYS = 30;

/** 마지막 실사일 (실사 조정 기록의 가장 늦은 일자). 없으면 null */
export const lastStocktakeDate = (entries = []) =>
  entries.filter(e => e.kind === 'adjust').reduce((max, e) => (!max || e.entryDate > max ? e.entryDate : max), null);

/**
 * 월 1회 실사 권장 알림. 마지막 실사(없으면 시작일)부터 30일이 지나면 due.
 * @returns {{ due:boolean, lastDate:string|null, since:string|null, days:number|null }}
 */
export const stocktakeReminder = (entries = [], today = '', intervalDays = STOCKTAKE_INTERVAL_DAYS) => {
  const start = ledgerStartDate(entries);
  if (!start) return { due: false, lastDate: null, since: null, days: null };
  const lastDate = lastStocktakeDate(entries);
  const since = lastDate || start;
  const days = daysBetween(since, today);
  return { due: days !== null && days >= intervalDays, lastDate, since, days };
};

// --- 알림 -----------------------------------------------------------------------

/**
 * 안전 재고 미만 원료, 소비기한 임박(지남 포함) 로트, 잔량이 음수인 "실사 필요" 로트.
 * materials: 수불부 원료(관리 제외·사용 중지를 뺀 목록). 로트가 하나도 없는 원료는 안전 재고 알림에서 뺀다.
 */
export const ledgerAlerts = (materials = [], lots = [], entries = [], today = '') => {
  const byMaterial = materialBalances(entries);
  const byLot = lotBalances(entries);
  const lowStock = [];
  const expiring = [];
  const overdrawn = [];
  materials.forEach(m => {
    const mine = lots.filter(l => l.materialId === m.id);
    // 실사 필요: 장부보다 많이 써서 잔량이 0보다 작은 로트 (설계 문서 4장·8장 PR G)
    mine.forEach(l => {
      const balance = byLot.get(l.id) || 0;
      if (balance < 0) overdrawn.push({ lot: l, material: m, balance });
    });
    if (m.safetyStock !== null && m.safetyStock !== undefined && mine.length > 0) {
      const balance = byMaterial.get(m.id) || 0;
      if (balance < m.safetyStock) lowStock.push({ material: m, balance });
    }
    const alertDays = Number.isFinite(Number(m.expiryAlertDays)) ? Number(m.expiryAlertDays) : DEFAULT_EXPIRY_ALERT_DAYS;
    mine.forEach(l => {
      const balance = byLot.get(l.id) || 0;
      if (l.status !== 'accepted' || balance <= 0) return;
      const daysLeft = daysBetween(today, l.expiryDate);
      if (daysLeft !== null && daysLeft <= alertDays) expiring.push({ lot: l, material: m, balance, daysLeft, expired: daysLeft < 0 });
    });
  });
  expiring.sort((a, b) => a.daysLeft - b.daysLeft);
  return {
    lowStock,
    expiring,
    overdrawn,
    count: lowStock.length + expiring.length + overdrawn.length,
    lowStockIds: new Set(lowStock.map(x => x.material.id)),
    expiringLotIds: new Set(expiring.map(x => x.lot.id)),
    expiringMaterialIds: new Set(expiring.map(x => x.material.id)),
    overdrawnLotIds: new Set(overdrawn.map(x => x.lot.id)),
    overdrawnMaterialIds: new Set(overdrawn.map(x => x.material.id))
  };
};

// --- 월간 수불부 (인쇄·엑셀) --------------------------------------------------------

/** 'YYYY-MM' → { from: 'YYYY-MM-01', to: 그달 마지막 날 }. 잘못되면 null */
export const monthRange = (month) => {
  const [y, m] = String(month || '').split('-').map(Number);
  if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) return null;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, '0')}` };
};

/**
 * 원료 1개의 월간 수불부. 잔량은 그 원료의 누계(전월 이월 포함).
 * 확인자: 입고·부적합은 입고 검사 확인자, 그 밖에는 기록 작성자. nameOf(userId) 로 이름을 만든다.
 */
export const monthlyLedger = (material, lots = [], entries = [], month = '', nameOf = (id) => id || '') => {
  const range = monthRange(month);
  if (!material || !range) return null;
  const mine = entries.filter(e => e.materialId === material.id).sort(compareEntries);
  const lotById = new Map(lots.map(l => [l.id, l]));
  const corrected = correctedIds(entries);
  const carried = roundQty(mine.filter(e => e.entryDate < range.from).reduce((s, e) => s + e.quantity, 0));
  let balance = carried;
  let totalIn = 0;
  let totalOut = 0;
  const rows = mine.filter(e => e.entryDate >= range.from && e.entryDate <= range.to).map(e => {
    balance = roundQty(balance + e.quantity);
    if (e.quantity > 0) totalIn = roundQty(totalIn + e.quantity);
    if (e.quantity < 0) totalOut = roundQty(totalOut - e.quantity);
    const lot = lotById.get(e.lotId);
    const checkerId = (e.kind === 'receipt' || e.kind === 'reject') && lot?.inspectedBy ? lot.inspectedBy : e.createdBy;
    return {
      id: e.id,
      date: e.entryDate,
      kind: e.kind,
      kindLabel: entryKindLabel(e),
      quantity: roundQty(e.quantity),
      balance,
      lotNo: lot?.lotNo || '',
      expiryDate: lot?.expiryDate || '',
      checker: nameOf(checkerId) || '',
      reason: e.reason || '',
      corrected: corrected.has(e.id)
    };
  });
  return { material, month, ...range, carried, closing: balance, totalIn, totalOut, rows };
};

export const MONTHLY_LEDGER_HEADER = ['일자', '구분', '수량', '잔량', '로트', '소비기한', '확인자', '비고'];

/** 월간 수불부 비고 칸: 정정됨 표시 + 사유 */
export const monthlyRowNote = (r) => [r.corrected ? '정정됨' : '', r.reason].filter(Boolean).join(' · ');

/** 월간 수불부 → 엑셀 시트 줄. 제목, 머리글, 전월 이월, 기록, 월 합계 */
export const monthlyLedgerSheetRows = (report) => {
  if (!report) return [];
  const unit = baseUnitLabel(report.material.unit);
  return [
    [`${report.material.name} 월간 수불부 (${report.month}, 단위 ${unit})`],
    MONTHLY_LEDGER_HEADER,
    [report.from, '전월 이월', '', report.carried, '', '', '', ''],
    ...report.rows.map(r => [r.date, r.kindLabel, r.quantity, r.balance, r.lotNo, r.expiryDate, r.checker, monthlyRowNote(r)]),
    [report.to, '월 합계', '', report.closing, '', '', '', `들어옴 ${report.totalIn} · 나감 ${report.totalOut}`]
  ];
};

// ---------------------------------------------------------------------------
// 2단계: 생산 연동 — 사용량 제안, 로트 자동 배정, 사용 확정 (설계 문서 4장)
// ---------------------------------------------------------------------------

export const USAGE_SOURCE_LABELS = {
  fermentation: '발효 리포트',
  bottling: '병입 리포트',
  semi: '반제품 생산',
  shipping: '출고표'
};

// 확정 줄 상태: 썼음 / 안 씀(0) / 로트가 없어 기록 못 함(미확정으로 남는다)
export const USAGE_LINE_STATUS = { used: 'used', notUsed: 'not_used', noLot: 'no_lot' };

const roundSuggest = (n) => Math.round(Number(n) * 10) / 10;

/**
 * 레시피 줄들을 원료별 제안값으로 모은다.
 * rows: [{ ing, grams }] — grams 는 그 줄에 드는 g (ml 원료는 1 g = 1 ml 로 본다. 원가 계산과 같은 규칙)
 * 무상·반제품 줄은 뺀다. 단가표에 연결되지 않은 줄, 관리 제외 원료, 개 단위 원료는 따로 알려 준다.
 */
const collectUsage = (rows, catalog) => {
  const byId = new Map(catalog.map(m => [m.id, m]));
  const lines = new Map();
  const skipped = { unlinked: [], excluded: [], countUnit: [] };
  const note = (list, name) => { if (name && !list.includes(name)) list.push(name); };
  rows.forEach(({ ing, grams }) => {
    if (!ing || ing.subProductId || ing.materialId === '__free__') return;
    const name = String(ing.name || '').trim();
    const material = ing.materialId ? byId.get(ing.materialId) : null;
    if (!material) { note(skipped.unlinked, name || '(이름 없음)'); return; }
    if (material.ledgerExcluded) { note(skipped.excluded, material.name); return; }
    if (unitFamily(material.unit) === 'count') { note(skipped.countUnit, material.name); return; }
    const prev = lines.get(material.id);
    const raw = (prev ? prev.raw : 0) + (Number(grams) || 0);
    lines.set(material.id, { materialId: material.id, name: material.name, unit: material.unit, raw });
  });
  return {
    lines: [...lines.values()]
      .map(({ raw, ...l }) => ({ ...l, suggested: roundSuggest(raw) }))
      .filter(l => l.suggested > 0),
    skipped
  };
};

/**
 * 요거트 생산계획의 원재료 제안값 (발효 리포트에서 확정).
 * 합산 베이스 배합(플레인 품목 + 맛 품목의 베이스 요거트분) + 맛 레시피의 원재료 줄.
 * 맛 레시피의 베이스 요거트 줄과 반제품 줄은 뺀다(반제품 원료는 반제품 계획에서 확정).
 * @returns {{ lines: {materialId,name,unit,suggested}[], skipped: { unlinked, excluded, countUnit } } | null}
 */
export const suggestFermentationUsage = (plan, products = [], catalog = []) => {
  if (!plan || plan.planType === 'sub_ingredient') return null;
  const recipe = computeStandardYogurtRecipe(plan, products);
  if (!recipe) return null;
  const rows = [];
  const { baseProduct, totalBaseInputWeightG } = recipe.combinedBaseDetails || {};
  (baseProduct?.ingredients || []).forEach(ing => {
    rows.push({ ing, grams: (totalBaseInputWeightG || 0) * ((Number(ing.ratio) || 0) / 100) });
  });
  (recipe.itemDetailsList || []).filter(d => d.product?.isFlavor).forEach(d => {
    const baseIng = findBaseIngredient(d.product, products);
    (d.product.ingredients || []).forEach(ing => {
      if (ing === baseIng) return;
      rows.push({ ing, grams: (d.itemInputWeightG || 0) * ((Number(ing.ratio) || 0) / 100) });
    });
  });
  return collectUsage(rows, catalog);
};

/**
 * 병입 리포트의 품목별 실제 병입 수량. 빠지는 병(차감)도 부자재는 썼으므로 병입 수량(count)을 쓴다.
 * 2종 동시 병입은 item1·item2, 단일 품목은 details.count (제품은 details.productId → 계획 첫 품목).
 * @returns {{ productId: string, count: number }[]}
 */
export const bottledCounts = (plan, report) => {
  const d = report?.details || {};
  const list = d.isMultiItem
    ? [d.item1, d.item2].filter(Boolean).map(it => ({ productId: it.productId, count: it.count }))
    : [{ productId: d.productId || plan?.items?.[0]?.productId || plan?.productId, count: d.count }];
  return list
    .map(x => ({ productId: x.productId || null, count: Math.max(0, Number(x.count) || 0) }))
    .filter(x => x.productId);
};

/**
 * 병입 리포트의 제품 부자재 제안값 = 실제 병입 수량 × 제품 1개의 부자재 구성(packaging).
 * 2종 동시 병입은 품목별로 계산해 같은 부자재끼리 합산한다. 부자재 구성은 개수 기준이라 개 단위 부자재만 제안한다.
 * 빠지는 줄은 따로 알려 준다: 단가표에 없는 부자재(unlinked), 관리 제외(excluded),
 * 개 단위가 아닌 부자재(otherUnit), 부자재 구성이 없는 제품(unconfigured).
 * @returns {{ lines, skipped: { unlinked, excluded, countUnit, otherUnit, unconfigured } } | null}
 *   반제품 계획, 병입 리포트가 아님, 병입 제품을 찾지 못함 → null
 */
export const suggestBottlingUsage = (plan, report, products = [], catalog = []) => {
  if (!plan || plan.planType === 'sub_ingredient' || !report || report.type !== 'bottling') return null;
  const counts = bottledCounts(plan, report);
  if (counts.length === 0) return null;
  const items = counts.map(c => ({ ...c, product: products.find(p => p.id === c.productId) || null }));
  if (items.some(it => !it.product)) return null;

  const byId = new Map(catalog.map(m => [m.id, m]));
  const lines = new Map();
  const skipped = { unlinked: [], excluded: [], countUnit: [], otherUnit: [], unconfigured: [] };
  const note = (list, name) => { if (name && !list.includes(name)) list.push(name); };
  items.forEach(({ product, count }) => {
    const packaging = Array.isArray(product.packaging) ? product.packaging : [];
    if (packaging.length === 0) { note(skipped.unconfigured, product.name || product.id); return; }
    packaging.forEach(item => {
      const material = item?.materialId ? byId.get(item.materialId) : null;
      if (!material) { note(skipped.unlinked, '단가표에 없는 부자재'); return; }
      if (material.ledgerExcluded) { note(skipped.excluded, material.name); return; }
      if (unitFamily(material.unit) !== 'count') { note(skipped.otherUnit, material.name); return; }
      const prev = lines.get(material.id);
      const raw = (prev ? prev.raw : 0) + (Number(item.qty) || 0) * count;
      lines.set(material.id, { materialId: material.id, name: material.name, unit: material.unit, raw });
    });
  });
  return {
    lines: [...lines.values()]
      .map(({ raw, ...l }) => ({ ...l, suggested: roundSuggest(raw) }))
      .filter(l => l.suggested > 0),
    skipped
  };
};

/**
 * 반제품 계획의 원료 제안값 = 반제품 배합 계산값(computeSubIngredientRecipe 의 계획 총량분).
 * 반제품 레시피 안의 반제품 줄·무상 줄·관리 제외·개 단위는 발효와 같은 규칙으로 뺀다.
 * @returns {{ lines, skipped } | null} 반제품 계획이 아니거나 반제품을 찾지 못하면 null
 */
export const suggestSemiUsage = (plan, products = [], catalog = []) => {
  if (!plan || plan.planType !== 'sub_ingredient') return null;
  const recipe = computeSubIngredientRecipe(plan, products);
  if (!recipe?.subProduct) return null;
  const totalG = Number(recipe.totalSubWeightG) || 0;
  const rows = (recipe.subProduct.ingredients || []).map(ing => ({ ing, grams: totalG * ((Number(ing.ratio) || 0) / 100) }));
  return collectUsage(rows, catalog);
};

/**
 * 출처별 제안값 (앱과 서버 함수가 함께 쓰는 입구).
 * source: 'fermentation' | 'bottling' | 'semi', report 는 병입에만 쓴다.
 */
export const suggestUsageFor = (source, { plan, report = null, products = [], catalog = [] }) => {
  if (source === 'fermentation') return suggestFermentationUsage(plan, products, catalog);
  if (source === 'bottling') return suggestBottlingUsage(plan, report, products, catalog);
  if (source === 'semi') return suggestSemiUsage(plan, products, catalog);
  throw new Error(`지원하지 않는 출처: ${source}`);
};

/** 로트 정렬: 소비기한 빠른 순 → 입고일 → 로트번호 */
const compareLotsFefo = (a, b) => compareExpiry(a.expiryDate, b.expiryDate)
  || (a.receivedDate || '').localeCompare(b.receivedDate || '')
  || (a.lotNo || '').localeCompare(b.lotNo || '');

/**
 * 그날 쓸 수 있는 로트: 정상 로트이고 그날까지 입고된 것. 소비기한 빠른 순.
 * available = min(그날까지 잔량, 지금 잔량) — 그날 뒤에 쓴 양까지 다시 쓰지 않도록.
 */
export const usableLots = (materialId, lots = [], entries = [], date = '') => {
  const asOf = lotBalancesAsOf(entries, date);
  const now = lotBalances(entries);
  return lots
    .filter(l => l.materialId === materialId && l.status === 'accepted' && (!date || !l.receivedDate || l.receivedDate <= date))
    .map(l => ({ ...l, available: Math.max(0, Math.min(asOf.get(l.id) || 0, now.get(l.id) || 0)) }))
    .sort(compareLotsFefo);
};

/**
 * 사용량을 로트에 자동 배정한다 (소비기한 빠른 순). 장부보다 많으면 막지 않고 남는 양을 마지막 로트에 얹는다.
 * usable: usableLots() 결과
 * @returns {{ allocations: {lotId, qty}[], overdraw: number, noLot: boolean }}
 */
export const allocateLots = (qty, usable = []) => {
  const want = roundQty(qty);
  if (usable.length === 0) return { allocations: [], overdraw: 0, noLot: true };
  if (!(want > 0)) return { allocations: [], overdraw: 0, noLot: false };
  const allocations = [];
  let left = want;
  usable.forEach(l => {
    if (left <= 0 || !(l.available > 0)) return;
    const take = roundQty(Math.min(left, l.available));
    allocations.push({ lotId: l.id, qty: take });
    left = roundQty(left - take);
  });
  const overdraw = left > 0 ? left : 0;
  if (overdraw > 0) {
    // 잔량을 쓴 마지막 로트(하나도 없으면 소비기한이 가장 늦은 로트)에 초과분을 얹는다
    if (allocations.length > 0) {
      const last = allocations[allocations.length - 1];
      last.qty = roundQty(last.qty + overdraw);
    } else {
      allocations.push({ lotId: usable[usable.length - 1].id, qty: overdraw });
    }
  }
  return { allocations, overdraw, noLot: false };
};

/** 배정 중 장부 잔량을 넘는 로트: [{ lotId, over }] (경고 + 실사 필요) */
export const overdrawnLots = (allocations = [], usable = []) => {
  const avail = new Map(usable.map(l => [l.id, l.available || 0]));
  return allocations
    .map(a => ({ lotId: a.lotId, over: roundQty((Number(a.qty) || 0) - (avail.get(a.lotId) || 0)) }))
    .filter(x => x.over > 0);
};

/**
 * 사용 확정 입력 검사.
 * form: { date, lines: [{ materialId, name, status, allocations: [{lotId, qty}] }] }
 * allowEmpty: 줄이 없는 확정(관리 원료 없음)을 허용
 */
export const validateUsage = (form, { startDate = null, today = '', allowEmpty = false } = {}) => {
  const errors = [];
  if (!startDate) errors.push('수불부 시작일(기초 재고)이 없어 사용량을 기록할 수 없습니다. 기초 재고부터 입력하세요.');
  if (!form.date) errors.push('사용 일자를 입력하세요.');
  else {
    if (startDate && form.date < startDate) errors.push(`사용 일자가 수불부 시작일(${startDate})보다 빠릅니다.`);
    if (today && form.date > today) errors.push('사용 일자는 오늘 이후로 입력할 수 없습니다.');
  }
  const lines = form.lines || [];
  // allowEmpty: 수불부로 관리하는 원료가 없는 계획을 "관리 원료 없음"으로 확정할 때 (미확정으로 계속 남지 않게)
  if (lines.length === 0 && !allowEmpty) errors.push('확정할 원료가 없습니다.');
  lines.forEach(l => {
    if (l.status !== USAGE_LINE_STATUS.used) return;
    const allocs = l.allocations || [];
    if (allocs.length === 0) errors.push(`${l.name}: 로트를 고르세요.`);
    else if (allocs.some(a => isBlank(a.qty) || !Number.isFinite(Number(a.qty)) || Number(a.qty) < 0)) {
      errors.push(`${l.name}: 로트별 수량은 0 이상 숫자로 입력하세요.`);
    } else if (!(allocs.reduce((s, a) => s + Number(a.qty), 0) > 0)) {
      errors.push(`${l.name}: 사용량을 0보다 크게 입력하세요 (쓰지 않았으면 "안 씀"을 고르세요).`);
    }
  });
  return errors;
};

/**
 * 사용 확정 → 사용 기록(로트마다 음수) + 확정 기록 1건.
 * 확정 기록 lines: [{ materialId, suggested, quantity, status }] — 로트 없는 줄은 no_lot 으로 남아 미확정으로 보인다.
 * @returns {{ entries: object[], confirmation: object }}
 */
export const buildUsage = (form, { planId, source, sourceId = null, newId, userId = null }) => {
  const entries = [];
  const lines = (form.lines || []).map(l => {
    if (l.status !== USAGE_LINE_STATUS.used) {
      return { materialId: l.materialId, suggested: l.suggested ?? null, quantity: 0, status: l.status };
    }
    let total = 0;
    (l.allocations || []).forEach(a => {
      const qty = roundQty(a.qty);
      if (!(qty > 0)) return;
      total = roundQty(total + qty);
      entries.push({
        id: newId(), materialId: l.materialId, lotId: a.lotId, entryDate: form.date, kind: 'use',
        quantity: -qty, source, sourceId, planId, reason: '', createdBy: userId
      });
    });
    return { materialId: l.materialId, suggested: l.suggested ?? null, quantity: total, status: USAGE_LINE_STATUS.used };
  });
  const confirmation = { id: newId(), planId, source, sourceId, usageDate: form.date, lines, createdBy: userId };
  return { entries, confirmation };
};

// --- 반출 (다른 브랜드 등으로 가져간 양) ------------------------------------------------

/** 반출 기록의 반출처 (사유 "반출처 · 메모" 의 첫 칸) */
export const transferDestinationOf = (e) => String(e?.reason || '').split(' · ')[0].trim();

/** 반출처 사유 칸: "반출처" 또는 "반출처 · 메모" */
export const transferReason = (destination, memo = '') =>
  [String(destination || '').trim(), String(memo || '').trim()].filter(Boolean).join(' · ');

/** 전에 쓴 반출처 (최근 순, 중복 없음) — 입력 칸 자동 완성용 */
export const recentTransferDestinations = (entries = []) => {
  const seen = new Set();
  return entries
    .filter(isTransferEntry)
    .sort((a, b) => compareEntries(b, a))
    .map(transferDestinationOf)
    .filter(d => d && !seen.has(d) && seen.add(d));
};

/**
 * 반출 입력 검사.
 * form: { date, materialId, destination, memo, allocations: [{ lotId, qty }] } (qty 는 기본 단위)
 */
export const validateTransfer = (form, material, { startDate = null, today = '' } = {}) => {
  const errors = [];
  if (!startDate) errors.push('수불부 시작일(기초 재고)이 없어 반출을 기록할 수 없습니다. 기초 재고부터 입력하세요.');
  if (!form.date) errors.push('반출일을 입력하세요.');
  else {
    if (startDate && form.date < startDate) errors.push(`반출일이 수불부 시작일(${startDate})보다 빠릅니다.`);
    if (today && form.date > today) errors.push('반출일은 오늘 이후로 입력할 수 없습니다.');
  }
  if (!material) errors.push('원료를 고르세요.');
  if (!String(form.destination || '').trim()) errors.push('반출처(예: 머드스콘)를 입력하세요.');
  const allocs = form.allocations || [];
  if (allocs.some(a => isBlank(a.qty) || !Number.isFinite(Number(a.qty)) || Number(a.qty) < 0)) {
    errors.push('로트별 반출량은 0 이상 숫자로 입력하세요.');
  } else if (material && !(allocs.reduce((s, a) => s + Number(a.qty), 0) > 0)) {
    errors.push(allocs.length === 0
      ? '이 날짜에 뺄 수 있는 로트가 없습니다. 입고·기초 재고를 먼저 확인하세요.'
      : '반출량을 0보다 크게 입력하세요.');
  }
  return errors;
};

/** 반출 → 로트마다 사용 기록(음수, 출처 transfer). 생산계획과는 묶지 않는다 */
export const buildTransfer = (form, material, { newId, userId = null }) => {
  const reason = transferReason(form.destination, form.memo);
  return (form.allocations || [])
    .map(a => ({ lotId: a.lotId, qty: roundQty(a.qty) }))
    .filter(a => a.qty > 0)
    .map(a => ({
      id: newId(), materialId: material.id, lotId: a.lotId, entryDate: form.date, kind: 'use',
      quantity: -a.qty, source: TRANSFER_SOURCE, sourceId: null, planId: null, reason, createdBy: userId
    }));
};

/**
 * 계획·출처의 확정 상태. 같은 원료는 가장 나중 확정 기록의 줄을 본다(로트가 생긴 뒤 다시 확정한 경우).
 * @returns {{ state: 'none'|'partial'|'done', confirmations: object[], lineByMaterial: Map, pendingMaterialIds: string[] }}
 */
export const usageStatus = (planId, source, confirmations = []) => {
  const mine = confirmations
    .filter(c => c.planId === planId && c.source === source)
    .sort((a, b) => (a.createdAt || LATEST).localeCompare(b.createdAt || LATEST) || String(a.id).localeCompare(String(b.id)));
  const lineByMaterial = new Map();
  mine.forEach(c => (c.lines || []).forEach(l => lineByMaterial.set(l.materialId, { ...l, confirmationId: c.id, usageDate: c.usageDate })));
  const pendingMaterialIds = [...lineByMaterial.values()].filter(l => l.status === USAGE_LINE_STATUS.noLot).map(l => l.materialId);
  const state = mine.length === 0 ? 'none' : (pendingMaterialIds.length > 0 ? 'partial' : 'done');
  return { state, confirmations: mine, lineByMaterial, pendingMaterialIds };
};

/** 사용량이 확정된(확정 기록이나 사용 기록이 있는) 생산계획 id */
export const plansWithUsage = (confirmations = [], entries = []) => new Set([
  ...confirmations.map(c => c.planId),
  ...entries.filter(e => e.planId).map(e => e.planId)
].filter(Boolean));

// --- 미확정 사용량·재확인 안내 (설계 문서 8장 PR G) --------------------------------

/** 출처별 기준일: 이 날이 수불부 시작일보다 빠르면 미확정 대상에서 뺀다. 확정 화면의 사용 일자 기본값과 같다. */
export const usageBaseDate = (source, plan) =>
  (source === 'bottling' ? (plan?.bottlingDate || plan?.startDate) : plan?.startDate) || null;

const USAGE_REPORT_SOURCES = ['fermentation', 'bottling'];

// --- 3단계: 출고표 포장재 (설계 문서 5장, 8장 3단계 PR I) ---
// 출고표에는 생산계획이 없으므로 확정 기록·사용 기록의 계획 id 를 `shipping:날짜` 로 둔다. 출처 id 는 출고표 날짜.
export const SHIPPING_PLAN_PREFIX = 'shipping:';
export const shippingPlanId = (date) => `${SHIPPING_PLAN_PREFIX}${date}`;
export const isShippingPlanId = (id) => String(id || '').startsWith(SHIPPING_PLAN_PREFIX);

/** 출고표 → 확정 화면·미확정 목록이 쓰는 계획 모양 { id, name, startDate(=출고표 날짜), planType: 'shipping' } */
export const shippingUsagePlan = (chart) => (chart?.date ? {
  id: shippingPlanId(chart.date),
  name: chart.title || `${chart.date} 출고표`,
  startDate: chart.date,
  planType: 'shipping'
} : null);

/**
 * 사용량을 확정하지 않은(또는 로트가 없어 일부 미확정인) 계획·출처 목록.
 * - 발효·병입: 그 종류 리포트가 있는 요거트 계획 (리포트가 여러 개여도 계획·출처마다 1건, reportId 는 가장 나중 리포트)
 * - 반제품: 생산 시작일이 오늘이거나 지난 반제품 계획
 * - 출고표(shippingCharts 를 넘길 때): 오늘까지의 출고표 날짜 (계획 id `shipping:날짜`, chartDate)
 * 수불부 시작일이 없거나, 기준일(usageBaseDate)이 시작일보다 빠른 계획은 뺀다.
 * @returns {{ key, planId, source, reportId, plan, date, state: 'none'|'partial', pendingMaterialIds: string[] }[]} 기준일 최근 순
 */
export const pendingUsages = ({ plans = [], reports = [], confirmations = [], startDate = null, today = '', shippingCharts = [] } = {}) => {
  if (!startDate) return [];
  const planById = new Map(plans.map(p => [p.id, p]));
  const targets = new Map();
  const add = (plan, source, report = null) => {
    if (!plan) return;
    const date = usageBaseDate(source, plan);
    if (!date || date < startDate) return;
    const key = `${plan.id}:${source}`;
    const prev = targets.get(key);
    if (prev && report && (prev.report?.createdAt || '') > (report.createdAt || '')) return;
    targets.set(key, { key, plan, source, report, date });
  };
  reports.forEach(r => {
    if (!USAGE_REPORT_SOURCES.includes(r.type)) return;
    const plan = planById.get(r.planId);
    if (!plan || plan.planType === 'sub_ingredient') return;
    add(plan, r.type, r);
  });
  plans.forEach(p => {
    if (p.planType === 'sub_ingredient' && p.startDate && (!today || p.startDate <= today)) add(p, 'semi');
  });
  // 출고표: 수불부 시작일 이후·오늘까지의 날짜 (주문 + 수불부 권한자만 넘긴다)
  shippingCharts.forEach(c => {
    if (c?.date && (!today || c.date <= today)) add(shippingUsagePlan(c), 'shipping');
  });
  const out = [];
  targets.forEach(t => {
    const st = usageStatus(t.plan.id, t.source, confirmations);
    if (st.state === 'done') return;
    out.push({
      key: t.key, planId: t.plan.id, source: t.source, reportId: t.report?.id || null, plan: t.plan, date: t.date,
      ...(t.source === 'shipping' ? { chartDate: t.plan.startDate } : {}),
      state: st.state, pendingMaterialIds: st.pendingMaterialIds
    });
  });
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
};

/** pendingUsages 결과를 출처별 수와, 계획·출처 키(`planId:source`) → 상태로 */
export const summarizePendingUsages = (pending = []) => {
  const bySource = { fermentation: 0, bottling: 0, semi: 0, shipping: 0 };
  const stateByKey = new Map();
  pending.forEach(p => {
    bySource[p.source] = (bySource[p.source] || 0) + 1;
    stateByKey.set(p.key, p.state);
  });
  return { count: pending.length, bySource, stateByKey };
};

const countsKey = (plan, report) => bottledCounts(plan, report)
  .map(x => `${x.productId}:${x.count}`).sort().join('|');

/**
 * 사용량을 확정한 뒤 리포트를 고쳤을 때 "사용량을 다시 확인하세요" 안내가 필요한지.
 * 사용량에 영향을 주는 내용만 본다: 계획이 바뀜, 병입은 품목별 병입 수량이 바뀜.
 * 발효 제안값은 리포트가 아니라 계획 배합에서 나오므로 계획을 바꾼 경우만 해당한다.
 * confirmations: 확정 기록. 고치기 전·후 계획 중 하나라도 확정 기록(일부 미확정 포함)이 있어야 안내한다.
 */
export const usageRecheckNeeded = (before, after, { plans = [], confirmations = [] } = {}) => {
  if (!before || !after) return false;
  const source = after.type;
  if (!USAGE_REPORT_SOURCES.includes(source)) return false;
  const confirmed = [before.planId, after.planId].some(id => id && usageStatus(id, source, confirmations).state !== 'none');
  if (!confirmed) return false;
  if (before.planId !== after.planId) return true;
  if (source !== 'bottling') return false;
  const plan = plans.find(p => p.id === after.planId) || null;
  return countsKey(plan, before) !== countsKey(plan, after);
};

// --- 확정 기록 DB 행 ↔ 화면 객체 --------------------------------------------------

export const rowToConfirmation = (r) => ({
  id: r.id,
  planId: r.plan_id,
  source: r.source,
  sourceId: r.source_id || null,
  usageDate: r.usage_date,
  lines: Array.isArray(r.lines)
    ? r.lines.map(l => ({ materialId: l.material_id, suggested: numOrNull(l.suggested), quantity: Number(l.quantity) || 0, status: l.status }))
    : [],
  createdBy: r.created_by || null,
  createdAt: r.created_at || null
});

export const confirmationToRow = (c) => ({
  id: c.id,
  plan_id: c.planId,
  source: c.source,
  source_id: c.sourceId || null,
  usage_date: c.usageDate,
  lines: (c.lines || []).map(l => ({ material_id: l.materialId, suggested: l.suggested ?? null, quantity: l.quantity, status: l.status })),
  ...(c.createdBy ? { created_by: c.createdBy } : {})
});
