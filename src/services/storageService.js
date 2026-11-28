import { resolveProductCategory } from '../utils/productCategory';

const STORAGE_KEYS = {
  PRODUCTS: 'wysh_products',
  PLANS: 'wysh_plans',
  INVENTORY: 'wysh_inventory',
  CALENDAR_NOTES: 'wysh_calendar_notes',
  REPORTS: 'wysh_reports',
  SHIPPING_CHARTS: 'wysh_shipping_charts',
  MATERIAL_COSTS: 'wysh_material_costs'
};

export const DEFAULT_MATERIAL_COSTS = [];


export const DEFAULT_PRODUCTS = [];

export const DEFAULT_PLANS = [];

export const DEFAULT_INVENTORY = [];

export const loadInitialLocalStorageData = () => {
  let localProducts = JSON.parse(localStorage.getItem(STORAGE_KEYS.PRODUCTS));
  let localPlans = JSON.parse(localStorage.getItem(STORAGE_KEYS.PLANS));
  let localInventory = JSON.parse(localStorage.getItem(STORAGE_KEYS.INVENTORY));
  let localCalendarNotes = JSON.parse(localStorage.getItem(STORAGE_KEYS.CALENDAR_NOTES));
  let localReports = JSON.parse(localStorage.getItem(STORAGE_KEYS.REPORTS));
  let localShippingCharts = JSON.parse(localStorage.getItem(STORAGE_KEYS.SHIPPING_CHARTS));
  let localMaterialCosts = JSON.parse(localStorage.getItem(STORAGE_KEYS.MATERIAL_COSTS));

  if (!localProducts) {
    localProducts = DEFAULT_PRODUCTS;
    localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(DEFAULT_PRODUCTS));
  }

  // Backward compatibility check for products
  localProducts.forEach(p => {
    // 예전 캐시에 분류 필드가 비어 있으면 category / isFlavor 로만 채운다 (이름으로 추측하지 않음)
    if (p.isSubIngredient === undefined || p.isFlavor === undefined || p.category === undefined) {
      const resolved = resolveProductCategory(p);
      p.category = resolved.category;
      p.isFlavor = resolved.isFlavor;
      p.isSubIngredient = resolved.isSubIngredient;
    }
    if (p.baseProductId === undefined) {
      p.baseProductId = null;
    }
    if (p.yield === undefined) {
      if (p.isFlavor || p.isSubIngredient) p.yield = 100;
      else p.yield = 28;
    }
    if (p.shippingLimitDays === undefined) p.shippingLimitDays = 7;
    if (p.expiryDays === undefined) p.expiryDays = 22;
    if (p.defaultSterilizationTemp === undefined) p.defaultSterilizationTemp = 85;
    if (p.defaultSterilizationTime === undefined) p.defaultSterilizationTime = 30;
    if (p.defaultCoolingTemp === undefined) p.defaultCoolingTemp = 40;
    if (p.defaultInoculationTemp === undefined) p.defaultInoculationTemp = 42;
    if (p.defaultHeatingTemp === undefined) p.defaultHeatingTemp = 43;
    if (p.defaultHeaterTemp === undefined) p.defaultHeaterTemp = 44;
  });

  if (!localPlans) {
    localPlans = DEFAULT_PLANS;
    localStorage.setItem(STORAGE_KEYS.PLANS, JSON.stringify(DEFAULT_PLANS));
  }
  if (!localInventory) {
    localInventory = DEFAULT_INVENTORY;
    localStorage.setItem(STORAGE_KEYS.INVENTORY, JSON.stringify(DEFAULT_INVENTORY));
  }
  if (!localCalendarNotes) {
    localCalendarNotes = [];
    localStorage.setItem(STORAGE_KEYS.CALENDAR_NOTES, JSON.stringify([]));
  }
  if (!localReports) {
    localReports = [];
    localStorage.setItem(STORAGE_KEYS.REPORTS, JSON.stringify([]));
  }
  if (!localShippingCharts) {
    localShippingCharts = [];
    localStorage.setItem(STORAGE_KEYS.SHIPPING_CHARTS, JSON.stringify([]));
  }
  if (!localMaterialCosts) {
    localMaterialCosts = DEFAULT_MATERIAL_COSTS;
    localStorage.setItem(STORAGE_KEYS.MATERIAL_COSTS, JSON.stringify(DEFAULT_MATERIAL_COSTS));
  }

  return {
    products: localProducts,
    plans: localPlans,
    inventory: localInventory,
    calendarNotes: localCalendarNotes,
    reports: localReports,
    shippingCharts: localShippingCharts,
    materialCosts: localMaterialCosts
  };
};

// 로그아웃(공용 기기) 시 앞사람이 받아 둔 데이터를 남기지 않는다. 테마 등 기기 설정은 유지.
export const clearLocalDataCache = () => {
  try {
    [
      ...Object.values(STORAGE_KEYS),
      'wysh_banner_settings',
      'wysh_deleted_notes',
      'wysh_deleted_reports',
      'wysh_deleted_plans',
      'wysh_deleted_material_costs'
    ].forEach(key => localStorage.removeItem(key));
  } catch (e) {
    console.error('Failed to clear local data cache:', e);
  }
};

export const saveStorageItems = (key, data) => {
  localStorage.setItem(STORAGE_KEYS[key] || key, JSON.stringify(data));
};
