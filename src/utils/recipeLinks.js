// 레시피 원재료 ↔ 단가표·반제품 연결 규칙 (순수 함수).
// 원료 수불부는 원재료를 단가표 id 로 추적하므로, 이름으로만 연결된 원재료를 없앤다.
// docs/material-ledger-design.md 6장 "레시피 연결".
import { FREE_MATERIAL_ID, normalizeName, resolveIngredientSource, buildLearnedLinks } from './costCalculator.js';

const isSubProduct = (p) => !!p && (p.isSubIngredient || p.category === 'sub_ingredient');

// 맛 요거트의 첫 줄(베이스 요거트)은 baseProductId 로 연결되므로 따로 연결하지 않는다.
export const isBaseRow = (owner, index) =>
  index === 0 && !!owner && !!owner.isFlavor && !isSubProduct(owner) && !!owner.baseProductId;

// 연결 선택 값: 'mat:<단가표 id>' | 'sub:<반제품·제품 id>' | FREE_MATERIAL_ID | '' (없음)
export const linkValueOf = (ing) => {
  if (!ing) return '';
  if (ing.subProductId) return `sub:${ing.subProductId}`;
  if (ing.materialId === FREE_MATERIAL_ID) return FREE_MATERIAL_ID;
  if (ing.materialId) return `mat:${ing.materialId}`;
  return '';
};

// 이 줄이 id 로 연결되어 있지 않은지 (삭제된 단가표·제품을 가리키는 줄도 미연결로 본다)
export const ingredientNeedsLink = (ing, index, owner, materials = [], products = []) => {
  if (!ing || isBaseRow(owner, index)) return false;
  if (ing.subProductId) return !products.some(p => p.id === ing.subProductId);
  if (ing.materialId === FREE_MATERIAL_ID) return false;
  if (ing.materialId) return !materials.some(m => m.id === ing.materialId);
  return true;
};

// 연결 값을 원재료 줄에 적용한다. 단가표에 연결하면 이름을 단가표 이름으로 바꾸고 옛 이름은 originalName 으로 남긴다.
export const applyIngredientLink = (ing, value, materials = [], products = []) => {
  const { materialId: _m, subProductId: _s, ...rest } = ing || {};
  if (!value) return rest;
  if (value === FREE_MATERIAL_ID) return { ...rest, materialId: FREE_MATERIAL_ID };
  if (value.startsWith('sub:')) {
    const id = value.slice(4);
    const prod = products.find(p => p.id === id);
    return { ...rest, name: prod ? prod.name : rest.name, subProductId: id };
  }
  if (value.startsWith('mat:')) {
    const id = value.slice(4);
    const mat = materials.find(m => m.id === id);
    if (!mat) return { ...rest, materialId: id };
    const prevName = String(rest.name || '').trim();
    const originalName = rest.originalName || (prevName && prevName !== mat.name ? prevName : undefined);
    return { ...rest, name: mat.name, materialId: id, ...(originalName ? { originalName } : {}) };
  }
  return rest;
};

// 지금 원가 계산이 찾아 주는 연결(이름 매칭·다른 제품 연결·같은 이름 반제품)을 추천값으로 돌려준다.
const suggestLink = (ing, index, owner, products, materials, learned) => {
  const source = resolveIngredientSource(ing, index, owner, products, materials, learned);
  if (source.type === 'material' && source.material) return { value: `mat:${source.material.id}`, status: source.matchStatus };
  if (source.type === 'free') return { value: FREE_MATERIAL_ID, status: source.matchStatus };
  if (source.type === 'product' && source.product && source.product.id !== owner?.id) {
    return { value: `sub:${source.product.id}`, status: 'product' };
  }
  return { value: '', status: source.matchStatus, candidates: source.candidates || [] };
};

// 모든 제품에서 id 로 연결되지 않은 원재료를 이름별로 묶는다.
// 반환: [{ key, name, rows: [{ productId, productName, index }], suggestion: { value, status, candidates? } }]
export const findUnlinkedIngredients = (products = [], materials = []) => {
  const learned = buildLearnedLinks(products, materials);
  const groups = new Map();
  products.forEach(owner => {
    (owner.ingredients || []).forEach((ing, index) => {
      if (!ingredientNeedsLink(ing, index, owner, materials, products)) return;
      const key = normalizeName(ing.name) || `__empty__${owner.id}:${index}`;
      if (!groups.has(key)) {
        groups.set(key, {
          key,
          name: String(ing.name || '').trim() || '(이름 없음)',
          rows: [],
          suggestion: suggestLink(ing, index, owner, products, materials, learned)
        });
      }
      groups.get(key).rows.push({ productId: owner.id, productName: owner.name, index });
    });
  });
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
};

// 한 제품의 원재료 목록에 이름별 연결을 적용한다. links: { [그룹 key]: 연결 값 }
// 이미 id 로 연결된 줄은 건드리지 않는다. 바뀐 것이 없으면 같은 배열을 돌려준다.
export const linkIngredients = (owner, ingredients = [], links = {}, materials = [], products = []) => {
  let changed = false;
  const next = ingredients.map((ing, index) => {
    if (!ingredientNeedsLink(ing, index, owner, materials, products)) return ing;
    const key = normalizeName(ing.name) || `__empty__${owner?.id}:${index}`;
    const value = links[key];
    if (!value) return ing;
    changed = true;
    return applyIngredientLink(ing, value, materials, products);
  });
  return changed ? next : ingredients;
};

// 일괄 연결: 바뀐 제품만 돌려준다.
export const applyLinksToProducts = (products = [], links = {}, materials = []) =>
  products
    .map(p => {
      const ingredients = linkIngredients(p, p.ingredients || [], links, materials, products);
      return ingredients === p.ingredients ? null : { ...p, ingredients };
    })
    .filter(Boolean);

// 레시피 저장 전에 연결이 빠진 원재료 이름 목록 (비어 있으면 저장 가능)
export const missingLinkNames = (owner, materials = [], products = []) =>
  (owner?.ingredients || [])
    .map((ing, index) => (ingredientNeedsLink(ing, index, owner, materials, products) ? String(ing.name || '').trim() || `${index + 1}번째 줄` : null))
    .filter(Boolean);
