// 맛 제품(위시크림 등)의 베이스 요거트 계산 공용 함수.
// 예전에는 캘린더·생산계획 등록에 같은 코드가 따로 있었고, 재료 이름("위시그릭"·"플레인")으로 베이스를 찾았다.
// 이제는 제품에 저장된 베이스 연결(baseProductId)로만 찾는다.

const DEFAULT_BASE_RATIO = 70; // 베이스 재료를 찾지 못했을 때의 비율(%) — 예전 동작과 같음
const DEFAULT_BASE_YIELD = 28; // 베이스 제품 수율(%) 기본값 — 예전 동작과 같음

/**
 * 맛 제품 레시피에서 베이스 요거트 재료를 찾는다.
 * 베이스 제품과 이름이 같은 재료 → 베이스 이름을 포함하는 재료 → 없으면 첫 번째 재료.
 * (제품 수정 시 첫 재료 이름이 베이스 제품 이름으로 맞춰진다: WyshContext.updateProduct)
 */
export const findBaseIngredient = (flavorProduct, products = []) => {
  const ingredients = Array.isArray(flavorProduct?.ingredients) ? flavorProduct.ingredients : [];
  if (ingredients.length === 0) return null;
  const base = products.find(p => p.id === flavorProduct.baseProductId);
  if (base?.name) {
    const exact = ingredients.find(i => i?.name === base.name);
    if (exact) return exact;
    const partial = ingredients.find(i => typeof i?.name === 'string' && i.name.includes(base.name));
    if (partial) return partial;
  }
  return ingredients[0];
};

/** 맛 제품 1개 분량 무게(g)에 들어가는 베이스 요거트 무게(g) 계산에 쓰는 비율(%) */
export const getBaseRatio = (flavorProduct, products = []) => {
  const ing = findBaseIngredient(flavorProduct, products);
  return ing ? ing.ratio : DEFAULT_BASE_RATIO;
};

/**
 * 생산 품목들의 베이스 요거트 제품을 정한다.
 * 플레인 품목이 있으면 그 제품 → 맛 품목의 베이스 연결 → 아무 플레인 제품 → 첫 제품.
 */
export const resolveBaseProduct = (itemProducts = [], products = []) => {
  const list = itemProducts.filter(Boolean);
  const plain = list.find(p => !p.isFlavor);
  if (plain) return plain;
  const flavor = list.find(p => p.isFlavor && p.baseProductId);
  const linked = flavor && products.find(p => p.id === flavor.baseProductId);
  if (linked) return linked;
  return products.find(p => !p.isFlavor) || products[0] || null;
};

/** 베이스 요거트 무게(g) → 원유 투입량(L) */
export const baseYogurtToMilkLiters = (totalBaseYogurtG, baseProduct) => {
  if (!(totalBaseYogurtG > 0)) return 0;
  const baseYield = baseProduct ? (baseProduct.yield || DEFAULT_BASE_YIELD) : DEFAULT_BASE_YIELD;
  return (totalBaseYogurtG / (baseYield / 100)) / 1000;
};
