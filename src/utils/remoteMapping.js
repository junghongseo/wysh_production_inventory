// Supabase 행(snake_case) → 앱 객체 변환. 순수 함수.
// 앱(supabaseService.fetchAllRemoteData)과 Edge Function(material-usage-suggest, 번들로 포함)이 함께 쓴다.
// 여기를 고치면 `npm run build:functions` 로 함수 번들을 다시 만든다(npm test 가 번들이 최신인지 검사한다).
import { resolveProductCategory } from './productCategory.js';

const orDefault = (v, d) => (v !== undefined && v !== null ? v : d);

/**
 * products 행 + product_recipes 행 → 제품.
 * recipeRow: 그 제품의 product_recipes 행 (없으면 null). canReadRecipes=false 면 배합 필드를 비우고 recipeHidden.
 */
export const mapRemoteProduct = (p, recipeRow, { canReadRecipes = false } = {}) => {
  // 분류는 DB 의 category(없으면 is_flavor) 로만 정한다. 제품 이름으로 추측하지 않는다.
  const { category: categoryVal, isFlavor: isFlavorVal, isSubIngredient: isSubIngredientVal } =
    resolveProductCategory({ category: p.category, isFlavor: p.is_flavor, isSubIngredient: p.is_sub_ingredient });
  const baseProdIdVal = p.base_product_id !== undefined ? p.base_product_id : null;

  // 배합 필드: 권한 없음 → 비움, 있으면 product_recipes 값 (products 의 배합 컬럼은 2-B 이후 항상 비어 있다)
  let recipe;
  if (!canReadRecipes) {
    recipe = { ingredients: [], recipeMemo: '', packaging: null, recipeHidden: true };
  } else {
    const r = recipeRow;
    const ingredients = r?.ingredients;
    const packaging = r?.packaging;
    recipe = {
      ingredients: Array.isArray(ingredients) ? ingredients : [],
      recipeMemo: r?.recipe_memo || '',
      // packaging 이 없거나 미설정이면 null → 로컬 값 유지 (WyshContext 병합)
      packaging: Array.isArray(packaging) ? packaging : null,
      recipeHidden: false
    };
  }

  return {
    id: p.id,
    name: p.name,
    weight: p.weight,
    yield: p.yield,
    color: p.color,
    ingredients: recipe.ingredients,
    category: categoryVal,
    isFlavor: isFlavorVal,
    isSubIngredient: isSubIngredientVal,
    baseProductId: baseProdIdVal,
    recipeMemo: recipe.recipeMemo,
    recipeHidden: recipe.recipeHidden,
    salePrice: p.sale_price !== undefined && p.sale_price !== null ? parseFloat(p.sale_price) : null,
    packaging: recipe.packaging,
    shippingLimitDays: orDefault(p.shipping_limit_days, 7),
    expiryDays: orDefault(p.expiry_days, 22),
    defaultSterilizationTemp: orDefault(p.default_sterilization_temp, 85),
    defaultSterilizationTime: orDefault(p.default_sterilization_time, 30),
    defaultCoolingTemp: orDefault(p.default_cooling_temp, 40),
    defaultInoculationTemp: orDefault(p.default_inoculation_temp, 42),
    defaultHeatingTemp: orDefault(p.default_heating_temp, 43),
    defaultHeaterTemp: orDefault(p.default_heater_temp, 44)
  };
};

/** plans 행 → 생산계획 */
export const mapRemotePlan = (p) => {
  const defaultItems = [
    {
      productId: p.product_id,
      expectedOrderQty: p.expected_order_qty,
      marketingQty: p.marketing_qty,
      bufferQty: p.buffer_qty,
      totalQty: p.total_qty,
      bottlingDate: p.bottling_date,
      shippingLimit: p.shipping_limit,
      expiryDate: p.expiry_date
    }
  ];
  const rawItems = p.items && Array.isArray(p.items) && p.items.length > 0 ? p.items : defaultItems;
  const items = rawItems.map(it => ({
    ...it,
    bottlingDate: it.bottlingDate || p.bottling_date,
    shippingLimit: it.shippingLimit || p.shipping_limit,
    expiryDate: it.expiryDate || p.expiry_date
  }));

  const primaryItem = items[0] || {};

  return {
    id: p.id,
    name: p.name,
    planType: p.plan_type || 'yogurt',
    subProductId: p.sub_product_id || null,
    targetYogurtProductId: p.target_yogurt_product_id || null,
    targetYogurtQty: p.target_yogurt_qty || 0,
    productId: p.product_id,
    startDate: p.start_date,
    bottlingDate: primaryItem.bottlingDate || p.bottling_date,
    shippingLimit: primaryItem.shippingLimit || p.shipping_limit,
    expiryDate: primaryItem.expiryDate || p.expiry_date,
    expectedOrderQty: p.expected_order_qty,
    marketingQty: p.marketing_qty,
    bufferQty: p.buffer_qty,
    totalQty: p.total_qty,
    fermenterType: p.fermenter_type,
    totalVolumeL: parseFloat(p.total_volume_l) || 0,
    memo: p.memo || '',
    items,
    createdBy: p.created_by || null,
    updatedBy: p.updated_by || null
  };
};
