// 제품 개발(R&D) 순수 로직 (docs/rnd-design.md 2·3·4·7장, PR R2·R3).
// UI·Supabase 와 분리한다. 화면은 src/components/RndView.jsx·rnd/TastingModal.jsx,
// 저장은 services/outbox.js 의 rndProject·rndVersion·rndTasting·rndFeedback.
//
// 버전 레시피 형식 (rnd_versions.base_product_id + ingredients jsonb)
//   base_product_id: 베이스 제품 id (플레이버 제품의 baseProductId 와 같은 뜻)
//   ingredients: 줄 목록. 배합표 플레이버 제품 ingredients 와 같은 순서·의미로 둔다.
//     - 베이스 줄   { productId, name, ratio }   productId = 베이스 제품 id (맨 앞 한 줄)
//     - 원재료 줄   { materialId, name, ratio }  단가표(material_costs) 연결
//     - 새 원재료   { name, ratio }              단가표에 없는 원재료(2단계 AI 제안용, 1단계 화면에서는 만들지 않음)
import { computeProductUnitCost } from './costCalculator.js';

export const RND_STATUSES = [
  { key: 'active', label: '진행' },
  { key: 'on_hold', label: '보류' },
  { key: 'done', label: '완료' },
  { key: 'dropped', label: '중단' }
];

export const RND_STATUS_LABEL = Object.fromEntries(RND_STATUSES.map(s => [s.key, s.label]));

export const TASTING_STATUS_LABEL = { none: '시식 요청 전', open: '시식 중', closed: '시식 마감' };

// 저장 대기열 종류 (services/outbox.js PUSHERS 와 같은 키)
//   rndTasting: 시식 요청·마감. key = `${versionId}:${status}` (열기·마감이 한 항목으로 합쳐지지 않게)
//   rndFeedback: 내 피드백. key = versionId (버전·작성자당 하나, 로그아웃 때 대기열을 비우므로 작성자는 나뿐)
//   rndRegister: 배합표 등록 뒤 프로젝트에 제품 연결 + 완료 (R4). key = projectId. 바로 앞에 product 추가가 들어간다(외래 키)
export const RND_OUTBOX_KINDS = { rndProject: true, rndVersion: true, rndTasting: true, rndFeedback: true, rndRegister: true };

const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

const numOrNull = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

// --- 레시피 줄 ---------------------------------------------------------------

/** 줄 정리: 알 수 없는 칸은 버리고 비율은 숫자로 */
export const normalizeLine = (line = {}) => {
  const out = { name: String(line.name || '').trim(), ratio: num(line.ratio) };
  if (line.productId) out.productId = String(line.productId);
  else if (line.materialId) out.materialId = String(line.materialId);
  return out;
};

export const isBaseLine = (line) => !!line?.productId;

/** 단가표에 연결되지 않은 줄 (베이스 줄은 제외) */
export const isUnlinkedLine = (line) => !line?.productId && !line?.materialId;

/** 베이스 줄을 맨 앞으로, 베이스 줄은 하나만 둔다 */
const orderLines = (lines) => {
  const base = lines.find(isBaseLine);
  const rest = lines.filter(l => !isBaseLine(l));
  return base ? [base, ...rest] : rest;
};

/**
 * 베이스 제품을 바꾼다. 베이스 줄의 이름·id 를 새 베이스로 맞추고 비율은 유지한다.
 * 베이스 줄이 없으면 비율 0 으로 맨 앞에 넣는다. baseProduct 가 없으면 베이스 줄을 뺀다.
 */
export const setRecipeBase = (recipe, baseProduct) => {
  const lines = (recipe?.ingredients || []).map(normalizeLine);
  const rest = lines.filter(l => !isBaseLine(l));
  if (!baseProduct) return { baseProductId: null, ingredients: rest };
  const prev = lines.find(isBaseLine);
  return {
    baseProductId: baseProduct.id,
    ingredients: [{ productId: baseProduct.id, name: baseProduct.name, ratio: prev ? prev.ratio : 0 }, ...rest]
  };
};

/** 비율 합계(%) */
export const recipeRatioSum = (ingredients = []) =>
  Math.round(ingredients.reduce((s, l) => s + num(l.ratio), 0) * 1000) / 1000;

/** 같은 원재료가 두 번 들어간 materialId 목록 */
export const duplicateMaterialIds = (ingredients = []) => {
  const seen = new Set();
  const dup = new Set();
  ingredients.forEach(l => {
    if (!l.materialId) return;
    if (seen.has(l.materialId)) dup.add(l.materialId);
    seen.add(l.materialId);
  });
  return [...dup];
};

// --- 버전 레시피 ↔ 배합표 플레이버 제품 ----------------------------------------

/**
 * 버전 레시피 → 배합표 플레이버 제품 형식 (원가 계산·R4 배합표 등록용).
 * 베이스 줄이 맨 앞(index 0)에 오고, 이름은 베이스 제품의 지금 이름으로 맞춘다
 * (costCalculator.resolveIngredientSource 가 플레이버 제품의 0번 줄을 baseProductId 로 본다).
 * 베이스 제품이 정해지지 않았으면 베이스 줄은 이름만 있는 줄이 된다.
 */
export const versionToFlavorProduct = (version, products = [], extra = {}) => {
  const baseProductId = version?.baseProductId || null;
  const base = baseProductId ? products.find(p => p.id === baseProductId) : null;
  const lines = orderLines((version?.ingredients || []).map(normalizeLine));
  const ingredients = lines.map(l => {
    if (isBaseLine(l)) return { name: base?.name || l.name, ratio: l.ratio };
    return l.materialId ? { name: l.name, ratio: l.ratio, materialId: l.materialId } : { name: l.name, ratio: l.ratio };
  });
  return {
    id: extra.id || `rnd-version-${version?.id || 'draft'}`,
    name: extra.name || '',
    category: 'flavor',
    isFlavor: true,
    isSubIngredient: false,
    baseProductId: base ? base.id : null,
    weight: num(extra.weight),
    yield: 100,
    packaging: [],
    ingredients
  };
};

/**
 * 배합표 플레이버 제품 → 버전 레시피. 0번 줄이 베이스 줄이다(배합표 규칙).
 * 반제품 줄(subProductId)은 이름만 있는 줄로 옮긴다(1단계 버전 레시피는 반제품을 다루지 않음).
 */
export const flavorProductToRecipe = (product) => {
  const src = Array.isArray(product?.ingredients) ? product.ingredients : [];
  const baseProductId = product?.isFlavor && product.baseProductId ? product.baseProductId : null;
  const ingredients = src.map((ing, idx) => {
    if (baseProductId && idx === 0) return { productId: baseProductId, name: String(ing.name || '').trim(), ratio: num(ing.ratio) };
    const line = { name: String(ing.name || '').trim(), ratio: num(ing.ratio) };
    if (ing.materialId && !ing.subProductId) line.materialId = ing.materialId;
    return line;
  });
  return { baseProductId, ingredients };
};

// --- 버전 ---------------------------------------------------------------------

/** 프로젝트 안의 다음 버전 번호 (1부터) */
export const nextVersionNo = (versions = []) =>
  versions.reduce((max, v) => Math.max(max, Number(v.versionNo) || 0), 0) + 1;

/** 프로젝트의 버전 (번호 오름차순) */
export const projectVersions = (versions = [], projectId) =>
  versions.filter(v => v.projectId === projectId).sort((a, b) => a.versionNo - b.versionNo);

/** 첫 버전: 빈 레시피. 프로젝트에 베이스 제품이 정해져 있으면 베이스 줄만 둔다. */
export const newFirstVersion = ({ id, project, products = [] }) => {
  const base = project?.baseProductId ? products.find(p => p.id === project.baseProductId) : null;
  const recipe = setRecipeBase({ ingredients: [] }, base || null);
  return {
    id,
    projectId: project.id,
    versionNo: 1,
    baseProductId: recipe.baseProductId,
    ingredients: recipe.ingredients,
    memo: '',
    tastingStatus: 'none'
  };
};

/** 이전 버전을 복사한 새 버전 (레시피·메모 복사, 시식 상태는 요청 전) */
export const copyVersion = ({ id, from, versions = [] }) => ({
  id,
  projectId: from.projectId,
  versionNo: nextVersionNo(versions.filter(v => v.projectId === from.projectId)),
  baseProductId: from.baseProductId || null,
  ingredients: (from.ingredients || []).map(l => ({ ...normalizeLine(l) })),
  memo: from.memo || '',
  tastingStatus: 'none'
});

/** 잠금: 시식 요청을 보냈거나(시식 상태가 요청 전이 아님) 피드백이 하나라도 있으면 레시피를 고칠 수 없다 */
export const isVersionLocked = (version, feedbackCount = 0) =>
  !!version && ((version.tastingStatus || 'none') !== 'none' || feedbackCount > 0);

/** 버전 삭제: 피드백이 없을 때만 */
export const canDeleteVersion = (feedbackCount = 0) => !(feedbackCount > 0);

/** 프로젝트 삭제: 어느 버전에도 피드백이 없을 때만. feedbackCounts: { [versionId]: n } */
export const canDeleteProject = (projectId, versions = [], feedbackCounts = {}) =>
  versions.filter(v => v.projectId === projectId).every(v => !(feedbackCounts[v.id] > 0));

/** 피드백 행(version_id 만 있어도 됨) → { [versionId]: 건수 } */
export const countFeedbackByVersion = (rows = []) => {
  const out = {};
  rows.forEach(r => {
    const id = r.version_id || r.versionId;
    if (id) out[id] = (out[id] || 0) + 1;
  });
  return out;
};

// --- 예상 원가 ------------------------------------------------------------------

/**
 * 버전 예상 원가 (원재료비, VAT 제외). 부자재비는 넣지 않는다.
 * weight(g)를 주면 1개 원가도 계산한다.
 * 반환: { per100g, unitCost, complete, missing, partialPer100g, partialUnitCost }
 */
export const estimateVersionCost = (version, products = [], materials = [], weight = 0) => {
  const w = num(weight);
  const product = versionToFlavorProduct(version, products, { weight: w });
  if (product.ingredients.length === 0) {
    return { per100g: null, unitCost: null, complete: false, missing: [], partialPer100g: 0, partialUnitCost: 0, empty: true };
  }
  const r = computeProductUnitCost(product, products, materials);
  const per100g = r.ingredientsComplete ? r.costPerGram * 100 : null;
  return {
    per100g,
    unitCost: r.ingredientsComplete && w > 0 ? r.ingredientUnitCost : null,
    complete: r.ingredientsComplete,
    missing: r.missing,
    partialPer100g: r.partialCostPerGram * 100,
    partialUnitCost: w > 0 ? r.partialIngredientUnitCost : null,
    empty: false
  };
};

/**
 * 1개 원가 계산에 쓸 기본 중량(g): 같은 베이스를 쓰는 플레이버 제품 중 가장 흔한 중량 → 아무 플레이버 제품 → 베이스 제품 → 0
 */
export const defaultUnitWeight = (baseProductId, products = []) => {
  const mostCommon = (list) => {
    const counts = new Map();
    list.forEach(p => {
      const w = num(p.weight);
      if (w > 0) counts.set(w, (counts.get(w) || 0) + 1);
    });
    let best = 0;
    let bestCount = 0;
    counts.forEach((c, w) => { if (c > bestCount || (c === bestCount && w < best)) { best = w; bestCount = c; } });
    return best;
  };
  const flavors = products.filter(p => p.isFlavor && !p.isSubIngredient);
  const sameBase = mostCommon(flavors.filter(p => baseProductId && p.baseProductId === baseProductId));
  if (sameBase) return sameBase;
  const anyFlavor = mostCommon(flavors);
  if (anyFlavor) return anyFlavor;
  const base = products.find(p => p.id === baseProductId);
  return num(base?.weight);
};

// --- 프로젝트 -------------------------------------------------------------------

/** 프로젝트 입력 검사. 오류 문구 또는 null */
export const validateProject = (p) => {
  if (!String(p?.name || '').trim()) return '프로젝트 이름을 입력하세요.';
  if (!RND_STATUS_LABEL[p.status]) return '상태를 고르세요.';
  if (p.targetCost !== null && p.targetCost !== undefined && p.targetCost !== '') {
    const n = Number(p.targetCost);
    if (!Number.isFinite(n) || n < 0) return '목표 원가는 0 이상의 숫자로 입력하세요.';
  }
  return null;
};

/** 상태 필터 + 정렬(시작일 최근 순, 같으면 이름) */
export const filterProjects = (projects = [], statusFilter = 'active') =>
  projects
    .filter(p => statusFilter === 'all' || p.status === statusFilter)
    .sort((a, b) => String(b.startDate || '').localeCompare(String(a.startDate || '')) || String(a.name).localeCompare(String(b.name), 'ko'));

export const countProjectsByStatus = (projects = []) => {
  const out = { all: projects.length };
  RND_STATUSES.forEach(s => { out[s.key] = 0; });
  projects.forEach(p => { if (out[p.status] !== undefined) out[p.status]++; });
  return out;
};

// --- DB 행 ↔ 화면 객체 --------------------------------------------------------

export const rowToProject = (r) => ({
  id: r.id,
  name: r.name || '',
  concept: r.concept || '',
  developerId: r.developer_id || null,
  startDate: r.start_date || '',
  status: r.status || 'active',
  baseProductId: r.base_product_id || null,
  targetCost: numOrNull(r.target_cost),
  registeredProductId: r.registered_product_id || null,
  createdBy: r.created_by || null,
  createdAt: r.created_at || null,
  updatedAt: r.updated_at || null
});

/**
 * 프로젝트 저장 행. 만든 사람·등록 제품은 보내지 않는다(DB 기본값·R4).
 * 목표 원가 칸(targetCost)이 아예 없으면 보내지 않아 서버 값을 그대로 둔다(원가 권한 없는 사람의 저장).
 */
export const projectToRow = (p) => {
  const includeTargetCost = Object.prototype.hasOwnProperty.call(p, 'targetCost');
  const row = {
    id: p.id,
    name: String(p.name || '').trim(),
    concept: String(p.concept || '').trim(),
    developer_id: p.developerId || null,
    start_date: p.startDate || null,
    status: p.status || 'active',
    base_product_id: p.baseProductId || null
  };
  if (!row.start_date) delete row.start_date;
  if (includeTargetCost) row.target_cost = numOrNull(p.targetCost);
  return row;
};

export const rowToVersion = (r) => ({
  id: r.id,
  projectId: r.project_id,
  versionNo: Number(r.version_no) || 0,
  baseProductId: r.base_product_id || null,
  ingredients: Array.isArray(r.ingredients) ? r.ingredients.map(normalizeLine) : [],
  memo: r.memo || '',
  tastingStatus: r.tasting_status || 'none',
  tastingOpenedAt: r.tasting_opened_at || null,
  tastingClosedAt: r.tasting_closed_at || null,
  createdBy: r.created_by || null,
  createdAt: r.created_at || null,
  updatedAt: r.updated_at || null
});

/**
 * 버전 저장 행. 시식 상태는 보내지 않는다(R3 버튼·트리거가 바꾼다. 새 행은 DB 기본값 'none').
 * 잠긴 버전에서 레시피가 그대로면 DB 잠금 트리거에 걸리지 않는다(메모만 고침).
 */
export const versionToRow = (v) => ({
  id: v.id,
  project_id: v.projectId,
  version_no: v.versionNo,
  base_product_id: v.baseProductId || null,
  ingredients: orderLines((v.ingredients || []).map(normalizeLine)),
  memo: String(v.memo || '')
});

// --- 시식 요청·피드백 (4장, PR R3) ------------------------------------------------

/** 피드백 점수 항목 (rnd_feedback 열 이름 = key). hint: 1점·5점이 뜻하는 것 */
export const FEEDBACK_ITEMS = [
  { key: 'sweetness', label: '단맛', low: '약함', high: '강함' },
  { key: 'acidity', label: '산미', low: '약함', high: '강함' },
  { key: 'texture', label: '질감', low: '묽음', high: '되직함' },
  { key: 'aroma', label: '향', low: '약함', high: '강함' },
  { key: 'overall', label: '전체 만족도', low: '불만족', high: '만족' }
];

/** 시식 요청을 열 수 있는지: 요청 전이고 레시피가 있을 때 */
export const canOpenTasting = (version) =>
  !!version && (version.tastingStatus || 'none') === 'none' && (version.ingredients || []).length > 0;

/** 시식 마감할 수 있는지: 시식 중일 때 */
export const canCloseTasting = (version) => !!version && version.tastingStatus === 'open';

const isScore = (v) => Number.isInteger(v) && v >= 1 && v <= 5;

/** 피드백 입력 검사. 오류 문구 또는 null */
export const validateFeedback = (f) => {
  const missing = FEEDBACK_ITEMS.filter(it => !isScore(Number(f?.[it.key]))).map(it => it.label);
  if (missing.length > 0) return `${missing.join(', ')} 점수를 고르세요.`;
  return null;
};

export const rowToFeedback = (r) => ({
  id: r.id || null,
  versionId: r.version_id,
  authorId: r.author_id,
  sweetness: Number(r.sweetness) || 0,
  acidity: Number(r.acidity) || 0,
  texture: Number(r.texture) || 0,
  aroma: Number(r.aroma) || 0,
  overall: Number(r.overall) || 0,
  comment: r.comment || '',
  createdAt: r.created_at || null,
  updatedAt: r.updated_at || null
});

/** 피드백 저장 행. (version_id, author_id) 가 같으면 덮어쓴다. id·시각은 DB 가 정한다 */
export const feedbackToRow = (f) => {
  const row = { version_id: f.versionId, author_id: f.authorId, comment: String(f.comment || '').trim() };
  FEEDBACK_ITEMS.forEach(it => { row[it.key] = Number(f[it.key]); });
  return row;
};

/** 항목별 평균(소수 첫째 자리까지 쓰도록 숫자 그대로). 피드백이 없으면 null */
export const summarizeFeedback = (list = []) => {
  const averages = {};
  FEEDBACK_ITEMS.forEach(it => {
    const scores = list.map(f => Number(f[it.key])).filter(isScore);
    averages[it.key] = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
  });
  return { count: list.length, averages };
};

/** 피드백 목록 → { [versionId]: [피드백…] } (수정 시각 오래된 순) */
export const groupFeedbackByVersion = (list = []) => {
  const out = {};
  list.forEach(f => { (out[f.versionId] = out[f.versionId] || []).push(f); });
  Object.values(out).forEach(arr => arr.sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || ''))));
  return out;
};

/** rnd_tasting_requests() 한 줄 → 화면 객체 */
export const rowToTastingRequest = (r) => ({
  versionId: r.version_id,
  projectId: r.project_id,
  projectName: r.project_name || '',
  concept: r.concept || '',
  versionNo: Number(r.version_no) || 0,
  openedAt: r.tasting_opened_at || null,
  myFeedback: !!r.my_feedback
});

/**
 * 시식 요청 목록 위에 저장 대기 중인 내 피드백·시식 상태 변경을 덮는다.
 * - 보내는 중인 내 피드백이 있는 요청은 "남김"으로 본다
 * - 보내는 중인 시식 마감은 목록에서 뺀다 (열기는 프로젝트 이름을 몰라 서버 조회 뒤에 나타난다)
 */
export const applyPendingTastings = (requests = [], queue = []) => {
  const fed = new Set(queue.filter(e => e.kind === 'rndFeedback' && e.op === 'upsert').map(e => e.key));
  const closed = new Set(queue.filter(e => e.kind === 'rndTasting' && e.payload?.status === 'closed').map(e => e.payload.versionId));
  const deleted = new Set(queue.filter(e => e.kind === 'rndVersion' && e.op === 'delete').map(e => e.key));
  return requests
    .filter(r => !closed.has(r.versionId) && !deleted.has(r.versionId))
    .map(r => (fed.has(r.versionId) && !r.myFeedback ? { ...r, myFeedback: true } : r));
};

/** 배지 수: 내가 아직 피드백을 남기지 않은 열린 시식 요청 */
export const countPendingTastings = (requests = []) => requests.filter(r => !r.myFeedback).length;

/**
 * 서버 피드백 목록 위에 저장 대기 중인 내 피드백을 덮는다 (같은 버전·작성자는 바꾼다).
 * 버전 삭제·프로젝트 삭제로 사라진 버전의 피드백은 화면에서 버전과 함께 사라지므로 여기서 따로 거르지 않는다.
 */
export const applyPendingFeedback = (feedback = [], queue = []) => {
  const map = new Map(feedback.map(f => [`${f.versionId}:${f.authorId}`, f]));
  const pending = new Set();
  queue.forEach(e => {
    if (e.kind !== 'rndFeedback' || e.op !== 'upsert' || !e.payload) return;
    const k = `${e.payload.versionId}:${e.payload.authorId}`;
    const prev = map.get(k);
    map.set(k, { ...(prev || { createdAt: null }), ...e.payload, pending: true });
    pending.add(e.payload.versionId);
  });
  return { feedback: [...map.values()], pendingVersionIds: pending };
};

// --- 저장 대기 중인 변경 덮어 보이기 -----------------------------------------------

/**
 * 서버에서 읽은 프로젝트·버전 위에 저장 대기열 항목을 덮는다.
 * queue: [{ kind: 'rndProject' | 'rndVersion', op: 'upsert' | 'delete', key, payload }] (오래된 것부터)
 * 프로젝트 삭제는 그 프로젝트의 버전도 숨긴다(DB 에서 함께 지워짐).
 */
export const applyPendingRnd = ({ projects = [], versions = [] }, queue = []) => {
  const projectMap = new Map(projects.map(p => [p.id, { ...p }]));
  const versionMap = new Map(versions.map(v => [v.id, { ...v }]));
  const pendingIds = new Set();
  queue.forEach(e => {
    if (e.kind === 'rndProject') {
      if (e.op === 'delete') {
        projectMap.delete(e.key);
        [...versionMap.values()].forEach(v => { if (v.projectId === e.key) versionMap.delete(v.id); });
      } else if (e.payload) {
        projectMap.set(e.key, { ...(projectMap.get(e.key) || {}), ...e.payload, pending: true });
        pendingIds.add(e.key);
      }
    } else if (e.kind === 'rndVersion') {
      if (e.op === 'delete') {
        versionMap.delete(e.key);
      } else if (e.payload) {
        const prev = versionMap.get(e.key);
        // 시식 상태·시각은 서버 값을 따른다(저장 행에 없음)
        versionMap.set(e.key, {
          tastingStatus: 'none',
          ...(prev || {}),
          ...e.payload,
          tastingStatus: prev?.tastingStatus || 'none',
          pending: true
        });
        pendingIds.add(e.key);
        // 새 버전: 같은 프로젝트의 열린 시식 요청은 DB 트리거가 닫는다. 화면도 미리 닫아 보인다
        if (!prev) {
          versionMap.forEach((v, id) => {
            if (id !== e.key && v.projectId === e.payload.projectId && v.tastingStatus === 'open') {
              versionMap.set(id, { ...v, tastingStatus: 'closed' });
            }
          });
        }
      }
    } else if (e.kind === 'rndRegister' && e.payload) {
      const p = projectMap.get(e.payload.projectId);
      if (p) {
        projectMap.set(p.id, { ...p, registeredProductId: e.payload.productId, status: 'done' });
        pendingIds.add(p.id);
      }
    } else if (e.kind === 'rndTasting' && e.payload) {
      const v = versionMap.get(e.payload.versionId);
      // 요청 전 → 시식 중 → 마감 순서만 (DB 트리거와 같은 규칙)
      const from = v?.tastingStatus || 'none';
      const ok = (from === 'none' && e.payload.status === 'open') || (from === 'open' && e.payload.status === 'closed');
      if (v && ok) {
        versionMap.set(v.id, { ...v, tastingStatus: e.payload.status });
        pendingIds.add(v.id);
      }
    }
  });
  // 프로젝트가 사라진 버전은 숨긴다
  const liveVersions = [...versionMap.values()].filter(v => projectMap.has(v.projectId));
  return { projects: [...projectMap.values()], versions: liveVersions, pendingIds };
};

// --- 배합표 등록 (5장, PR R4) ------------------------------------------------------

/** 연결된 제품이 지금 배합표에 있는지 (배합표에서 지우면 DB 가 연결을 비운다: ON DELETE SET NULL) */
export const registeredProduct = (project, products = []) =>
  (project?.registeredProductId ? products.find(p => p.id === project.registeredProductId) || null : null);

/**
 * 배합표 등록을 막는 이유 목록 (비어 있으면 등록 가능).
 * - 이미 등록한 프로젝트, 마지막 버전이 아님, 레시피 없음, 베이스 제품 없음
 * - 단가표에 연결되지 않은 줄(이름만 있는 원재료), 단가표에서 사라진 원재료(materials 를 줄 때만 검사)
 * - 비율 합계가 100% 가 아님 (배합표 저장 규칙과 같다)
 */
export const registrationBlockers = ({ project, version, versions = [], products = [], materials = null }) => {
  const out = [];
  if (!project || !version) return ['프로젝트·버전을 찾을 수 없습니다.'];
  if (project.registeredProductId) {
    const p = registeredProduct(project, products);
    out.push(`이미 배합표에 "${p?.name || '등록한 제품'}"으로 등록한 프로젝트입니다.`);
  }
  const mine = projectVersions(versions, project.id);
  const last = mine[mine.length - 1];
  if (last && last.id !== version.id) out.push(`마지막 버전(v${last.versionNo})만 등록할 수 있습니다.`);
  const lines = (version.ingredients || []).map(normalizeLine);
  if (lines.filter(l => !isBaseLine(l)).length === 0) {
    out.push('레시피에 원재료가 없습니다.');
    return out;
  }
  const base = version.baseProductId ? products.find(p => p.id === version.baseProductId) : null;
  if (!base) out.push('베이스 제품을 정하세요.');
  const unlinked = lines.filter(isUnlinkedLine).map(l => l.name || '(이름 없음)');
  if (unlinked.length) out.push(`단가표에 연결되지 않은 원재료: ${unlinked.join(', ')} — 단가표에 등록하거나 기존 원재료로 바꾸세요.`);
  if (Array.isArray(materials) && materials.length > 0) {
    const ids = new Set(materials.map(m => m.id));
    const gone = lines.filter(l => l.materialId && !ids.has(l.materialId)).map(l => l.name || l.materialId);
    if (gone.length) out.push(`단가표에서 찾을 수 없는 원재료: ${gone.join(', ')}`);
  }
  const dup = duplicateMaterialIds(lines);
  if (dup.length) {
    const names = dup.map(id => lines.find(l => l.materialId === id)?.name || id);
    out.push(`같은 원재료가 두 번 들어 있습니다: ${names.join(', ')}`);
  }
  const sum = recipeRatioSum(lines);
  if (Math.abs(sum - 100) > 0.001) out.push(`비율 합계가 100%가 아닙니다 (지금 ${sum}%).`);
  return out;
};

const PROCESS_DEFAULTS = {
  shippingLimitDays: 7,
  expiryDays: 22,
  defaultSterilizationTemp: 85,
  defaultSterilizationTime: 30,
  defaultCoolingTemp: 40,
  defaultInoculationTemp: 42,
  defaultHeatingTemp: 43,
  defaultHeaterTemp: 44
};

/**
 * 등록할 플레이버 제품 (id 는 WyshContext.addProduct 가 정한다).
 * 레시피는 버전 그대로, 출고·소비 기한과 공정 기본값은 같은 베이스의 플레이버 제품 → 베이스 제품 → 기본값 순으로 가져온다.
 * 부자재(packaging)는 비워 두고 배합표에서 정한다. 버전 메모는 레시피 메모로 옮기고 출처를 앞에 적는다.
 */
export const buildRegisteredProduct = ({ project, version, products = [], name, weight, color }) => {
  const core = versionToFlavorProduct(version, products, { name: String(name || '').trim(), weight });
  const sibling = products.find(p => p.isFlavor && !p.isSubIngredient && p.baseProductId === core.baseProductId);
  const base = products.find(p => p.id === core.baseProductId);
  const pick = (key) => {
    for (const src of [sibling, base]) {
      const v = src?.[key];
      if (v !== undefined && v !== null && v !== '') return v;
    }
    return PROCESS_DEFAULTS[key];
  };
  const source = `제품 개발 "${project?.name || ''}" v${version?.versionNo || '?'}에서 등록`;
  const memo = String(version?.memo || '').trim();
  const { id: _draftId, ...rest } = core;
  return {
    ...rest,
    weight: Math.round(num(weight)),
    color: color || sibling?.color || 'purple',
    ...Object.fromEntries(Object.keys(PROCESS_DEFAULTS).map(k => [k, pick(k)])),
    recipeMemo: memo ? `${source}\n${memo}` : source
  };
};

/** 등록 입력 검사. 오류 문구 또는 null */
export const validateRegistration = ({ name, weight }, products = []) => {
  const n = String(name || '').trim();
  if (!n) return '제품명을 입력하세요.';
  if (products.some(p => String(p.name || '').trim() === n)) return `"${n}" 제품이 이미 배합표에 있습니다. 다른 이름을 쓰세요.`;
  if (!(num(weight) >= 1)) return '1개 중량(g)을 1 이상으로 입력하세요.';
  return null;
};
