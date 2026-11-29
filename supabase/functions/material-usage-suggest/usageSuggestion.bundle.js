// 자동 생성 파일 — 고치지 마세요. 원본: src/utils/usageSuggestion.js
// 다시 만들기: npm run build:functions
// src/utils/productCategory.js
var CATEGORIES = ["plain", "flavor", "sub_ingredient"];
var resolveProductCategory = ({ category, isFlavor, isSubIngredient } = {}) => {
  let resolved;
  if (CATEGORIES.includes(category)) resolved = category;
  else if (isSubIngredient === true) resolved = "sub_ingredient";
  else if (isFlavor === true) resolved = "flavor";
  else resolved = "plain";
  return {
    category: resolved,
    isFlavor: resolved === "flavor",
    isSubIngredient: resolved === "sub_ingredient"
  };
};

// src/utils/remoteMapping.js
var orDefault = (v, d) => v !== void 0 && v !== null ? v : d;
var mapRemoteProduct = (p, recipeRow, { canReadRecipes = false } = {}) => {
  const { category: categoryVal, isFlavor: isFlavorVal, isSubIngredient: isSubIngredientVal } = resolveProductCategory({ category: p.category, isFlavor: p.is_flavor, isSubIngredient: p.is_sub_ingredient });
  const baseProdIdVal = p.base_product_id !== void 0 ? p.base_product_id : null;
  let recipe;
  if (!canReadRecipes) {
    recipe = { ingredients: [], recipeMemo: "", packaging: null, recipeHidden: true };
  } else {
    const r = recipeRow;
    const ingredients = r?.ingredients;
    const packaging = r?.packaging;
    recipe = {
      ingredients: Array.isArray(ingredients) ? ingredients : [],
      recipeMemo: r?.recipe_memo || "",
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
    salePrice: p.sale_price !== void 0 && p.sale_price !== null ? parseFloat(p.sale_price) : null,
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
var mapRemotePlan = (p) => {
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
  const items = rawItems.map((it) => ({
    ...it,
    bottlingDate: it.bottlingDate || p.bottling_date,
    shippingLimit: it.shippingLimit || p.shipping_limit,
    expiryDate: it.expiryDate || p.expiry_date
  }));
  const primaryItem = items[0] || {};
  return {
    id: p.id,
    name: p.name,
    planType: p.plan_type || "yogurt",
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
    memo: p.memo || "",
    items,
    createdBy: p.created_by || null,
    updatedBy: p.updated_by || null
  };
};

// src/utils/baseYogurt.js
var findBaseIngredient = (flavorProduct, products = []) => {
  const ingredients = Array.isArray(flavorProduct?.ingredients) ? flavorProduct.ingredients : [];
  if (ingredients.length === 0) return null;
  const base = products.find((p) => p.id === flavorProduct.baseProductId);
  if (base?.name) {
    const exact = ingredients.find((i) => i?.name === base.name);
    if (exact) return exact;
    const partial = ingredients.find((i) => typeof i?.name === "string" && i.name.includes(base.name));
    if (partial) return partial;
  }
  return ingredients[0];
};

// src/utils/recipeCalculator.js
var formatQtyG = (qtyG, ratio = 0, isLacticBacteria = false) => {
  if (ratio <= 1 || isLacticBacteria) {
    return Number(qtyG.toFixed(1)).toLocaleString(void 0, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  }
  return Math.round(qtyG).toLocaleString();
};
var computeIngredients = (ingredients = [], inputWeightG = 0) => {
  let totalRatioSum = 0;
  let totalWeightSum = 0;
  const computed = ingredients.map((ing) => {
    const ratio = Number(ing.ratio) || 0;
    const neededQtyG = inputWeightG * (ratio / 100);
    const neededQtyKg = neededQtyG / 1e3;
    totalRatioSum += ratio;
    totalWeightSum += neededQtyG;
    const isLacticBacteria = ing.name?.includes("유산균") || false;
    const displayG = formatQtyG(neededQtyG, ratio, isLacticBacteria);
    return {
      name: ing.name,
      ratio,
      displayG,
      neededQtyKg
    };
  });
  return {
    computedIngredients: computed,
    totalRatioSum,
    totalWeightSum
  };
};
var computeSubIngredientRecipe = (plan, products = []) => {
  if (!plan) return null;
  const subProduct = products.find(
    (p) => p.id === plan.subProductId || p.id === plan.productId || (p.isSubIngredient || p.category === "sub_ingredient") && (plan.name?.includes(p.name) || p.name?.includes(plan.name))
  );
  const targetYogurt = products.find((p) => p.id === plan.targetYogurtProductId);
  const targetYogurtQty = plan.targetYogurtQty || 0;
  let subRatioInYogurt = 25;
  if (targetYogurt && subProduct) {
    const foundIng = targetYogurt.ingredients?.find(
      (i) => i.subProductId === subProduct.id || i.name === subProduct.name || i.name.includes(subProduct.name) || subProduct.name.includes(i.name)
    );
    if (foundIng) {
      subRatioInYogurt = Number(foundIng.ratio) || 25;
    }
  }
  const yogurtWeightG = targetYogurt ? targetYogurt.weight || 130 : 130;
  const subWeightPer1YogurtG = yogurtWeightG * (subRatioInYogurt / 100);
  const subWeightPer20YogurtG = subWeightPer1YogurtG * 20;
  const totalSubWeightG = subWeightPer1YogurtG * targetYogurtQty;
  const subIngredients = subProduct ? subProduct.ingredients || [] : [];
  const table1Items = subIngredients.map((ing) => {
    const ratio = Number(ing.ratio) || 0;
    const qtyG = subWeightPer1YogurtG * (ratio / 100);
    return {
      name: ing.name,
      ratio,
      displayG: formatQtyG(qtyG, ratio, ing.name?.includes("유산균")),
      qtyKg: qtyG / 1e3
    };
  });
  const table2Items = subIngredients.map((ing) => {
    const ratio = Number(ing.ratio) || 0;
    const qtyG = subWeightPer20YogurtG * (ratio / 100);
    return {
      name: ing.name,
      ratio,
      displayG: formatQtyG(qtyG, ratio, ing.name?.includes("유산균")),
      qtyKg: qtyG / 1e3
    };
  });
  const table3Items = subIngredients.map((ing) => {
    const ratio = Number(ing.ratio) || 0;
    const qtyG = totalSubWeightG * (ratio / 100);
    return {
      name: ing.name,
      ratio,
      displayG: formatQtyG(qtyG, ratio, ing.name?.includes("유산균")),
      qtyKg: qtyG / 1e3
    };
  });
  const subIngredientRatioSum = subIngredients.reduce((sum, ing) => sum + (Number(ing.ratio) || 0), 0);
  return {
    isSubIngredientPlan: true,
    plan,
    subProduct,
    targetYogurt,
    targetYogurtQty,
    subRatioInYogurt,
    yogurtWeightG,
    subWeightPer1YogurtG,
    subWeightPer20YogurtG,
    totalSubWeightG,
    subIngredientRatioSum,
    table1Items,
    table2Items,
    table3Items
  };
};
var computeStandardYogurtRecipe = (plan, products = []) => {
  if (!plan) return null;
  const planItems = plan.items && Array.isArray(plan.items) && plan.items.length > 0 ? plan.items : [{ productId: plan.productId, totalQty: plan.totalQty }];
  let totalCombinedBaseYogurtG = 0;
  const itemDetailsList = planItems.map((it, idx) => {
    const product = products.find((p) => p.id === it.productId);
    if (!product) return null;
    const itemTotalQty = it.totalQty || (it.expectedOrderQty || 0) + (it.marketingQty || 0) + (it.bufferQty || 0);
    const itemTotalWeightG = itemTotalQty * (product.weight || 0);
    const itemInputWeightG = itemTotalWeightG / ((product.yield || 100) / 100);
    const { computedIngredients, totalRatioSum, totalWeightSum } = computeIngredients(
      product.ingredients || [],
      itemInputWeightG
    );
    let baseYogurtNeededG = 0;
    let details20Qty = null;
    let detailsRemainderQty = null;
    if (product.isFlavor) {
      const baseIng = findBaseIngredient(product, products);
      const baseRatio = baseIng ? Number(baseIng.ratio) || 70 : 70;
      baseYogurtNeededG = itemInputWeightG * (baseRatio / 100);
      const weight20G = 20 * product.weight;
      const inputWeight20G = weight20G / ((product.yield || 100) / 100);
      const res20 = computeIngredients(product.ingredients || [], inputWeight20G);
      details20Qty = {
        qty: 20,
        totalWeightG: weight20G,
        inputWeightG: inputWeight20G,
        computedIngredients: res20.computedIngredients,
        totalRatioSum: res20.totalRatioSum,
        totalWeightSum: res20.totalWeightSum
      };
      const remainderQty = itemTotalQty % 20;
      if (remainderQty > 0) {
        const weightRemainderG = remainderQty * product.weight;
        const inputWeightRemainderG = weightRemainderG / ((product.yield || 100) / 100);
        const resRemainder = computeIngredients(product.ingredients || [], inputWeightRemainderG);
        detailsRemainderQty = {
          qty: remainderQty,
          totalWeightG: weightRemainderG,
          inputWeightG: inputWeightRemainderG,
          computedIngredients: resRemainder.computedIngredients,
          totalRatioSum: resRemainder.totalRatioSum,
          totalWeightSum: resRemainder.totalWeightSum
        };
      }
    } else {
      baseYogurtNeededG = itemTotalWeightG;
    }
    totalCombinedBaseYogurtG += baseYogurtNeededG;
    const linkedSubProducts = (product.ingredients || []).map((ing) => {
      if (ing.subProductId) {
        return products.find((p) => p.id === ing.subProductId);
      }
      return products.find((p) => (p.isSubIngredient || p.category === "sub_ingredient") && (p.name === ing.name || ing.name.includes(p.name) || p.name.includes(ing.name)));
    }).filter(Boolean);
    return {
      itemIndex: idx + 1,
      item: it,
      product,
      itemTotalQty,
      itemTotalWeightG,
      itemInputWeightG,
      computedIngredients,
      totalRatioSum,
      totalWeightSum,
      baseYogurtNeededG,
      details20Qty,
      detailsRemainderQty,
      linkedSubProducts
    };
  }).filter(Boolean);
  let baseProduct = itemDetailsList.map((d) => d.product).find((p) => !p.isFlavor);
  if (!baseProduct) {
    const flavorItem = itemDetailsList.find((d) => d.product.isFlavor && d.product.baseProductId);
    if (flavorItem) {
      baseProduct = products.find((p) => p.id === flavorItem.product.baseProductId);
    }
  }
  if (!baseProduct) {
    const flavorItem = itemDetailsList.find((d) => d.product.isFlavor);
    if (flavorItem) {
      const firstIngName = flavorItem.product.ingredients?.[0]?.name;
      if (firstIngName) {
        baseProduct = products.find((p) => p.name.includes(firstIngName) || firstIngName.includes(p.name));
      }
    }
  }
  if (!baseProduct) {
    baseProduct = products.find((p) => !p.isFlavor) || products[0];
  }
  const totalCombinedBaseYogurtKg = totalCombinedBaseYogurtG / 1e3;
  const baseYield = baseProduct ? baseProduct.yield || 28 : 28;
  const totalBaseInputWeightG = totalCombinedBaseYogurtG / (baseYield / 100);
  let baseRatioSum = 0;
  let baseWeightSum = 0;
  const computedCombinedBaseIngredients = baseProduct ? (baseProduct.ingredients || []).map((bIng) => {
    const ratio = Number(bIng.ratio) || 0;
    const bNeededQtyG = totalBaseInputWeightG * (ratio / 100);
    const bNeededQtyKg = bNeededQtyG / 1e3;
    baseRatioSum += ratio;
    baseWeightSum += bNeededQtyG;
    const isLacticBacteria = bIng.name?.includes("유산균") || false;
    const displayG = formatQtyG(bNeededQtyG, ratio, isLacticBacteria);
    return {
      name: bIng.name,
      ratio,
      displayG,
      neededQtyKg: bNeededQtyKg
    };
  }) : [];
  const hasFlavor = itemDetailsList.some((d) => d.product.isFlavor);
  const hasBase = itemDetailsList.some((d) => !d.product.isFlavor);
  const isTwoItemsWithBaseAndFlavor = itemDetailsList.length === 2 && hasFlavor && hasBase;
  const displayItemDetailsList = isTwoItemsWithBaseAndFlavor ? itemDetailsList.filter((d) => d.product.isFlavor) : itemDetailsList;
  return {
    isSubIngredientPlan: false,
    plan,
    itemDetailsList,
    displayItemDetailsList,
    combinedBaseDetails: {
      baseProduct,
      totalCombinedBaseYogurtG,
      totalCombinedBaseYogurtKg,
      baseYield,
      totalBaseInputWeightG,
      computedCombinedBaseIngredients,
      baseRatioSum,
      baseWeightSum
    }
  };
};

// src/utils/materialLedger.js
var unitFamily = (unit) => {
  switch (String(unit || "").toLowerCase()) {
    case "g":
    case "kg":
      return "mass";
    case "ml":
    case "l":
      return "volume";
    default:
      return "count";
  }
};
var numOrNull = (v) => v === null || v === void 0 || v === "" ? null : Number(v);
var isBlank = (v) => v === "" || v === null || v === void 0;
var mapCatalogRow = (r) => ({
  id: r.id,
  category: r.category || "raw",
  name: r.name || "",
  manufacturer: r.manufacturer || "",
  supplier: r.supplier || "",
  packageQty: Number(r.package_qty) || 0,
  unit: r.unit || "g",
  ledgerExcluded: !!r.ledger_excluded,
  isInactive: !!r.is_inactive,
  safetyStock: numOrNull(r.safety_stock),
  expiryAlertDays: isBlank(r.expiry_alert_days) ? 7 : Number(r.expiry_alert_days),
  materialCode: r.material_code || ""
});
var DAY_MS = 24 * 60 * 60 * 1e3;
var roundSuggest = (n) => Math.round(Number(n) * 10) / 10;
var collectUsage = (rows, catalog) => {
  const byId = new Map(catalog.map((m) => [m.id, m]));
  const lines = /* @__PURE__ */ new Map();
  const skipped = { unlinked: [], excluded: [], countUnit: [] };
  const note = (list, name) => {
    if (name && !list.includes(name)) list.push(name);
  };
  rows.forEach(({ ing, grams }) => {
    if (!ing || ing.subProductId || ing.materialId === "__free__") return;
    const name = String(ing.name || "").trim();
    const material = ing.materialId ? byId.get(ing.materialId) : null;
    if (!material) {
      note(skipped.unlinked, name || "(이름 없음)");
      return;
    }
    if (material.ledgerExcluded) {
      note(skipped.excluded, material.name);
      return;
    }
    if (unitFamily(material.unit) === "count") {
      note(skipped.countUnit, material.name);
      return;
    }
    const prev = lines.get(material.id);
    const raw = (prev ? prev.raw : 0) + (Number(grams) || 0);
    lines.set(material.id, { materialId: material.id, name: material.name, unit: material.unit, raw });
  });
  return {
    lines: [...lines.values()].map(({ raw, ...l }) => ({ ...l, suggested: roundSuggest(raw) })).filter((l) => l.suggested > 0),
    skipped
  };
};
var suggestFermentationUsage = (plan, products = [], catalog = []) => {
  if (!plan || plan.planType === "sub_ingredient") return null;
  const recipe = computeStandardYogurtRecipe(plan, products);
  if (!recipe) return null;
  const rows = [];
  const { baseProduct, totalBaseInputWeightG } = recipe.combinedBaseDetails || {};
  (baseProduct?.ingredients || []).forEach((ing) => {
    rows.push({ ing, grams: (totalBaseInputWeightG || 0) * ((Number(ing.ratio) || 0) / 100) });
  });
  (recipe.itemDetailsList || []).filter((d) => d.product?.isFlavor).forEach((d) => {
    const baseIng = findBaseIngredient(d.product, products);
    (d.product.ingredients || []).forEach((ing) => {
      if (ing === baseIng) return;
      rows.push({ ing, grams: (d.itemInputWeightG || 0) * ((Number(ing.ratio) || 0) / 100) });
    });
  });
  return collectUsage(rows, catalog);
};
var bottledCounts = (plan, report) => {
  const d = report?.details || {};
  const list = d.isMultiItem ? [d.item1, d.item2].filter(Boolean).map((it) => ({ productId: it.productId, count: it.count })) : [{ productId: d.productId || plan?.items?.[0]?.productId || plan?.productId, count: d.count }];
  return list.map((x) => ({ productId: x.productId || null, count: Math.max(0, Number(x.count) || 0) })).filter((x) => x.productId);
};
var suggestBottlingUsage = (plan, report, products = [], catalog = []) => {
  if (!plan || plan.planType === "sub_ingredient" || !report || report.type !== "bottling") return null;
  const counts = bottledCounts(plan, report);
  if (counts.length === 0) return null;
  const items = counts.map((c) => ({ ...c, product: products.find((p) => p.id === c.productId) || null }));
  if (items.some((it) => !it.product)) return null;
  const byId = new Map(catalog.map((m) => [m.id, m]));
  const lines = /* @__PURE__ */ new Map();
  const skipped = { unlinked: [], excluded: [], countUnit: [], otherUnit: [], unconfigured: [] };
  const note = (list, name) => {
    if (name && !list.includes(name)) list.push(name);
  };
  items.forEach(({ product, count }) => {
    const packaging = Array.isArray(product.packaging) ? product.packaging : [];
    if (packaging.length === 0) {
      note(skipped.unconfigured, product.name || product.id);
      return;
    }
    packaging.forEach((item) => {
      const material = item?.materialId ? byId.get(item.materialId) : null;
      if (!material) {
        note(skipped.unlinked, "단가표에 없는 부자재");
        return;
      }
      if (material.ledgerExcluded) {
        note(skipped.excluded, material.name);
        return;
      }
      if (unitFamily(material.unit) !== "count") {
        note(skipped.otherUnit, material.name);
        return;
      }
      const prev = lines.get(material.id);
      const raw = (prev ? prev.raw : 0) + (Number(item.qty) || 0) * count;
      lines.set(material.id, { materialId: material.id, name: material.name, unit: material.unit, raw });
    });
  });
  return {
    lines: [...lines.values()].map(({ raw, ...l }) => ({ ...l, suggested: roundSuggest(raw) })).filter((l) => l.suggested > 0),
    skipped
  };
};
var suggestSemiUsage = (plan, products = [], catalog = []) => {
  if (!plan || plan.planType !== "sub_ingredient") return null;
  const recipe = computeSubIngredientRecipe(plan, products);
  if (!recipe?.subProduct) return null;
  const totalG = Number(recipe.totalSubWeightG) || 0;
  const rows = (recipe.subProduct.ingredients || []).map((ing) => ({ ing, grams: totalG * ((Number(ing.ratio) || 0) / 100) }));
  return collectUsage(rows, catalog);
};
var suggestUsageFor = (source, { plan, report = null, products = [], catalog = [] }) => {
  if (source === "fermentation") return suggestFermentationUsage(plan, products, catalog);
  if (source === "bottling") return suggestBottlingUsage(plan, report, products, catalog);
  if (source === "semi") return suggestSemiUsage(plan, products, catalog);
  throw new Error(`지원하지 않는 출처: ${source}`);
};

// src/utils/usageSuggestion.js
var SERVER_SUGGEST_SOURCES = ["fermentation", "bottling", "semi"];
var REPORT_TYPE_OF_SOURCE = { fermentation: "fermentation", bottling: "bottling", semi: null };
var RECIPE_COLUMNS_OF_SOURCE = {
  fermentation: "product_id, ingredients",
  bottling: "product_id, packaging",
  semi: "product_id, ingredients"
};
var SKIPPED_KEYS = ["unlinked", "excluded", "countUnit", "otherUnit", "unconfigured"];
var toResponse = (result) => {
  if (!result) return null;
  const names = (list) => Array.isArray(list) ? list.map(String) : [];
  const skipped = {};
  SKIPPED_KEYS.forEach((k) => {
    skipped[k] = names(result.skipped?.[k]);
  });
  return {
    lines: (result.lines || []).map((l) => ({
      materialId: l.materialId,
      name: l.name,
      unit: l.unit,
      suggested: l.suggested
    })),
    skipped
  };
};
var kstDateString = (now = /* @__PURE__ */ new Date()) => new Date(now.getTime() + 9 * 3600 * 1e3).toISOString().slice(0, 10);
var semiPlanReady = (planRow, today) => !!planRow && planRow.plan_type === "sub_ingredient" && !!planRow.start_date && String(planRow.start_date) <= today;
var mapReportRow = (r) => r ? { id: r.id, planId: r.plan_id, type: r.type, details: r.details || {} } : null;
var suggestUsageFromRows = ({ source, planRow, reportRow = null, productRows = [], recipeRows = [], catalogRows = [] }) => {
  if (!SERVER_SUGGEST_SOURCES.includes(source)) throw new Error(`지원하지 않는 출처: ${source}`);
  if (!planRow) return null;
  const recipesById = new Map(recipeRows.map((r) => [r.product_id, r]));
  const products = productRows.map((p) => mapRemoteProduct(p, recipesById.get(p.id) || null, { canReadRecipes: true }));
  const plan = mapRemotePlan(planRow);
  const catalog = catalogRows.map(mapCatalogRow);
  return toResponse(suggestUsageFor(source, { plan, report: mapReportRow(reportRow), products, catalog }));
};
export {
  RECIPE_COLUMNS_OF_SOURCE,
  REPORT_TYPE_OF_SOURCE,
  SERVER_SUGGEST_SOURCES,
  kstDateString,
  semiPlanReady,
  suggestUsageFromRows
};
