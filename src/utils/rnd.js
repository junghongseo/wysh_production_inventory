// 제품 개발(R&D) 순수 로직 (docs/rnd-design.md 2·3·7장, PR R2).
// UI·Supabase 와 분리한다. 화면은 src/components/RndView.jsx, 저장은 services/outbox.js 의 rndProject·rndVersion.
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
export const RND_OUTBOX_KINDS = { rndProject: true, rndVersion: true };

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
      }
    }
  });
  // 프로젝트가 사라진 버전은 숨긴다
  const liveVersions = [...versionMap.values()].filter(v => projectMap.has(v.projectId));
  return { projects: [...projectMap.values()], versions: liveVersions, pendingIds };
};
