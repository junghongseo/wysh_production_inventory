import { supabase } from '../supabaseClient';
import { recordPushFailure } from './pushTracker';
import { isRetryableError } from '../utils/outboxQueue';
import { mapRemoteProduct, mapRemotePlan } from '../utils/remoteMapping';

// 작업자 기록 컬럼: 값이 있을 때만 보낸다 (과거 기록의 NULL 유지)
const attributionColumns = (record) => {
  const cols = {};
  if (record.createdBy) cols.created_by = record.createdBy;
  if (record.updatedBy) cols.updated_by = record.updatedBy;
  return cols;
};

// DB 권한(RLS·보호 트리거)에 막힌 저장인지
const isPermissionError = (err) =>
  !!err && (err.code === '42501' || /row-level security|권한이 필요합니다/i.test(err.message || ''));

let lastPermissionAlertAt = 0;

const reportPushError = (label, err) => {
  recordPushFailure();
  console.error(label, err);
  // 권한 때문에 저장이 거절되면 알려 준다. 화면은 다음 동기화(10초 이내) 때 서버 상태로 돌아간다.
  if (isPermissionError(err) && typeof window !== 'undefined' && Date.now() - lastPermissionAlertAt > 10000) {
    lastPermissionAlertAt = Date.now();
    const reason = /권한이 필요합니다/.test(err.message || '') ? `
(${err.message})` : '';
    window.alert(`권한이 없어 저장되지 않았습니다.${reason}
잠시 후 화면이 서버 상태로 돌아갑니다.`);
  }
};

// 저장·삭제 결과. 저장 대기열(outbox)이 이 값을 보고 대기열에서 빼거나 다시 보낸다.
//   { ok: true } | { ok: false, retryable: true } (네트워크 등, 나중에 다시) | { ok: false, retryable: false } (권한·데이터 오류, 버림)
const OK = { ok: true };
export const settle = (label, error) => {
  if (!error) return OK;
  if (isRetryableError(error)) {
    console.warn(`${label} (잠시 후 다시 보냄)`, error);
    return { ok: false, retryable: true };
  }
  reportPushError(label, error);
  return { ok: false, retryable: false };
};

/**
 * @param {{ canReadRecipes?: boolean }} options
 *   canReadRecipes: 배합 데이터(비율·레시피 메모·부자재 구성)를 받을 권한이 있는지.
 *   없으면 제품의 배합 필드를 비우고 recipeHidden 으로 표시한다.
 */
export const fetchAllRemoteData = async ({ canReadRecipes = false } = {}) => {
  if (!supabase) {
    throw new Error("Supabase client not initialized (missing environment variables)");
  }

  console.log("Supabase Client detected. Syncing remote database state...");

  // 모든 테이블을 한꺼번에(병렬로) 요청한다. 결과 처리는 아래에서 테이블별로 예전과 같은 규칙으로 한다.
  const safeQuery = (query) => Promise.resolve(query).catch(error => ({ data: null, error }));
  const [
    productsRes, recipesRes, plansRes, inventoryRes, notesRes, bannerRes, reportsRes, chartsRes, materialsRes
  ] = await Promise.all([
    safeQuery(supabase.from('products').select('*')),
    canReadRecipes ? safeQuery(supabase.from('product_recipes').select('*')) : Promise.resolve(null),
    safeQuery(supabase.from('plans').select('*')),
    safeQuery(supabase.from('inventory').select('*')),
    safeQuery(supabase.from('calendar_notes').select('*')),
    safeQuery(supabase.from('app_settings').select('value').eq('key', 'banner').maybeSingle()),
    safeQuery(supabase.from('reports').select('*')),
    safeQuery(supabase.from('shipping_charts').select('*')),
    safeQuery(supabase.from('material_costs').select('*'))
  ]);

  const { data: remoteProducts, error: errProducts } = productsRes;
  if (errProducts) throw errProducts;

  // 배합 데이터는 product_recipes 에서만 읽는다 (권한 없는 사람에게는 RLS 가 빈 결과를 준다)
  let recipesById = new Map();
  if (canReadRecipes) {
    const { data: remoteRecipes, error: errRecipes } = recipesRes;
    if (errRecipes) throw errRecipes;
    recipesById = new Map((remoteRecipes || []).map(r => [r.product_id, r]));
  }

  const { data: remotePlans, error: errPlans } = plansRes;
  if (errPlans) throw errPlans;

  const { data: remoteInventory, error: errInventory } = inventoryRes;
  if (errInventory) throw errInventory;

  // 보조 테이블 조회가 실패하면 null 을 돌려준다 → WyshContext 가 로컬 값을 그대로 유지한다
  // (빈 배열로 덮어쓰면 잠깐 끊겼을 때 목록이 통째로 사라진다)
  let mappedCalendarNotes = null;
  let remoteBannerSettings = null;
  try {
    const { data: remoteNotes, error: errNotes } = notesRes;
    if (errNotes) {
      console.warn("Supabase Fetch Warn: calendar_notes query failed, maybe table is not created yet.", errNotes);
    } else if (remoteNotes) {
      mappedCalendarNotes = remoteNotes
        .map(n => ({
          dateStr: n.date_str,
          title: n.title,
          content: n.content,
          createdBy: n.created_by || null,
          updatedBy: n.updated_by || null
        }));
    }
  } catch (errNotesFetch) {
    console.warn("Supabase Fetch Warning (calendar_notes):", errNotesFetch);
  }

  // 배너 설정은 app_settings 에 있다
  try {
    const { data: bannerRow, error: errBanner } = bannerRes;
    if (errBanner) {
      console.warn("Supabase Fetch Warn: app_settings query failed.", errBanner);
    } else if (bannerRow?.value) {
      remoteBannerSettings = bannerRow.value;
    }
  } catch (errBannerFetch) {
    console.warn("Supabase Fetch Warning (app_settings):", errBannerFetch);
  }

  let mappedReports = null;
  try {
    const { data: remoteReports, error: errReports } = reportsRes;
    if (errReports) {
      console.warn("Supabase Fetch Warn: reports query failed, maybe table is not created yet.", errReports);
    } else if (remoteReports) {
      mappedReports = remoteReports.map(r => {
        const isConfirmed = !!r.details?.confirmed;
        const confirmedAt = r.details?.confirmedAt || null;

        return {
          id: r.id,
          planId: r.plan_id,
          type: r.type,
          workerName: r.worker_name,
          confirmed: isConfirmed,
          confirmedAt: confirmedAt,
          checkedItems: r.checked_items,
          details: r.details,
          createdAt: r.created_at,
          createdBy: r.created_by || null,
          updatedBy: r.updated_by || null
        };
      });
    }
  } catch (errReportsFetch) {
    console.warn("Supabase Fetch Warning (reports):", errReportsFetch);
  }

  let mappedShippingCharts = null;
  try {
    const { data: remoteCharts, error: errCharts } = chartsRes;
    if (errCharts) {
      console.warn("Supabase Fetch Warn: shipping_charts query failed, table might not exist yet.", errCharts);
    } else if (remoteCharts) {
      mappedShippingCharts = remoteCharts.map(c => ({
        date: c.date,
        title: c.title,
        totalCount: c.total_count,
        productTotals: c.product_totals || [],
        results: c.results || [],
        qtyBreakdown: c.qty_breakdown || { count1: 0, count2: 0, count3Plus: 0, percent1: '0.0%', percent2: '0.0%', percent3Plus: '0.0%' },
        remarks: c.remarks || '',
        updatedAt: c.updated_at
      }));
    }
  } catch (errChartsFetch) {
    console.warn("Supabase Fetch Warning (shipping_charts):", errChartsFetch);
  }

  let mappedMaterialCosts = null;
  try {
    const { data: remoteMaterials, error: errMaterials } = materialsRes;
    if (errMaterials) {
      console.warn("Supabase Fetch Warn: material_costs query failed, table might not exist yet.", errMaterials);
    } else if (remoteMaterials) {
      mappedMaterialCosts = remoteMaterials.map(m => ({
        id: m.id,
        category: m.category || 'raw',
        name: m.name,
        manufacturer: m.manufacturer || '',
        supplier: m.supplier || '',
        packageQty: parseFloat(m.package_qty) || 0,
        unit: m.unit || 'g',
        priceVatInclusive: parseFloat(m.price_vat_inclusive) || 0,
        taxType: m.tax_type || 'taxable',
        memo: m.memo || '',
        updatedAt: m.updated_at,
        // 수불부 설정 (supabase_material_ledger_migration.sql). 칸이 없던 예전 DB 면 undefined 로 둔다.
        ...(m.ledger_excluded !== undefined ? {
          ledgerExcluded: !!m.ledger_excluded,
          isInactive: !!m.is_inactive,
          safetyStock: m.safety_stock === null || m.safety_stock === undefined ? null : Number(m.safety_stock),
          expiryAlertDays: m.expiry_alert_days === null || m.expiry_alert_days === undefined ? 7 : Number(m.expiry_alert_days),
          materialCode: m.material_code || ''
        } : {})
      }));
    }
  } catch (errMaterialsFetch) {
    console.warn("Supabase Fetch Warning (material_costs):", errMaterialsFetch);
  }

  console.log("Supabase Fetch: Successfully pulled data from Cloud DB.");

  const mappedProducts = remoteProducts.map(p =>
    mapRemoteProduct(p, recipesById.get(p.id) || null, { canReadRecipes }));

  const mappedPlans = remotePlans.map(mapRemotePlan);

  const mappedInventory = remoteInventory.map(i => ({
    planId: i.plan_id,
    actualQty: i.actual_qty,
    itemActualQtys: i.item_actual_qtys || {},
    history: i.history
  }));

  return {
    mappedProducts,
    mappedPlans,
    mappedInventory,
    mappedCalendarNotes,
    mappedReports,
    mappedShippingCharts,
    mappedMaterialCosts,
    remoteBannerSettings
  };
};

// 배너 설정 저장: app_settings(관리자만 쓰기)에 저장한다.
// 2-B 전까지는 예전 앱이 읽는 calendar_notes 특수 행에도 함께 쓴다(실패해도 무시).
export const pushBannerSettingsToSupabase = async (bannerSettings) => {
  if (!supabase || !bannerSettings) return;
  // 배너는 app_settings 에만 저장한다 (예전 calendar_notes '__banner_settings__' 행은 2-B 에서 삭제)
  try {
    const { error } = await supabase.from('app_settings').upsert({
      key: 'banner',
      value: bannerSettings,
      updated_at: new Date().toISOString()
    }, { onConflict: 'key' });
    if (error) reportPushError("Failed to push banner settings to Supabase:", error);
  } catch (err) {
    reportPushError("Error pushing banner settings to Supabase:", err);
  }
};

export const pushShippingChartToSupabase = async (chart) => {
  if (!supabase || !chart) return { ok: false, retryable: false };
  try {
    const dbChart = {
      date: chart.date,
      title: chart.title,
      total_count: chart.totalCount,
      product_totals: chart.productTotals,
      results: chart.results,
      qty_breakdown: chart.qtyBreakdown,
      remarks: chart.remarks || '',
      updated_at: chart.updatedAt || new Date().toISOString()
    };
    const { error } = await supabase.from('shipping_charts').upsert(dbChart);
    return settle("Supabase Push Error (ShippingChart):", error);
  } catch (e) {
    return settle("Supabase Push Error (ShippingChart):", e);
  }
};

export const deleteShippingChartFromSupabase = async (date) => {
  if (!supabase || !date) return { ok: false, retryable: false };
  try {
    const { error } = await supabase.from('shipping_charts').delete().eq('date', date);
    return settle("Supabase Push Error (Delete ShippingChart):", error);
  } catch (e) {
    return settle("Supabase Push Error (Delete ShippingChart):", e);
  }
};

export const pushProductToSupabase = async (product) => {
  if (!supabase) return { ok: false, retryable: true };
  try {
    // 배합 데이터를 받지 못한(권한 없는) 기기에서는 배합 필드를 보내지 않아 원격 값을 지우지 않는다.
    // DB 트리거가 products 의 배합 필드를 product_recipes 로 복사한다.
    const recipeColumns = product.recipeHidden ? {} : {
      ingredients: product.ingredients,
      recipe_memo: product.recipeMemo || '',
      // 부자재 구성을 모르는(설정 전) 로컬 제품은 키를 빼서 원격 값을 null로 덮어쓰지 않음
      ...(Array.isArray(product.packaging) ? { packaging: product.packaging } : {})
    };
    const dbProduct = {
      id: product.id,
      name: product.name,
      weight: product.weight,
      yield: product.yield,
      color: product.color,
      category: product.category,
      is_flavor: product.isFlavor,
      base_product_id: product.baseProductId,
      sale_price: product.salePrice ?? null,
      ...recipeColumns,
      shipping_limit_days: product.shippingLimitDays,
      expiry_days: product.expiryDays,
      default_sterilization_temp: product.defaultSterilizationTemp,
      default_sterilization_time: product.defaultSterilizationTime,
      default_cooling_temp: product.defaultCoolingTemp,
      default_inoculation_temp: product.defaultInoculationTemp,
      default_heating_temp: product.defaultHeatingTemp,
      default_heater_temp: product.defaultHeaterTemp
    };
    const { error } = await supabase.from('products').upsert(dbProduct);
    return settle("Supabase Push Error (Product):", error);
  } catch (e) {
    return settle("Supabase Push Error (Product):", e);
  }
};

export const deleteProductFromSupabase = async (id) => {
  if (!supabase) return { ok: false, retryable: true };
  try {
    const { error } = await supabase.from('products').delete().eq('id', id);
    return settle("Supabase Push Error (Delete Product):", error);
  } catch (e) {
    return settle("Supabase Push Error (Delete Product):", e);
  }
};

export const pushPlanToSupabase = async (plan) => {
  if (!supabase) return { ok: false, retryable: true };
  try {
    const dbPlan = {
      id: plan.id,
      name: plan.name,
      plan_type: plan.planType || 'yogurt',
      sub_product_id: plan.subProductId || null,
      target_yogurt_product_id: plan.targetYogurtProductId || null,
      target_yogurt_qty: plan.targetYogurtQty || 0,
      product_id: plan.productId || null,
      start_date: plan.startDate,
      bottling_date: plan.bottlingDate || null,
      shipping_limit: plan.shippingLimit || null,
      expiry_date: plan.expiryDate || null,
      expected_order_qty: plan.expectedOrderQty || 0,
      marketing_qty: plan.marketingQty || 0,
      buffer_qty: plan.bufferQty || 0,
      total_qty: plan.totalQty || 0,
      fermenter_type: plan.fermenterType || null,
      total_volume_l: plan.totalVolumeL || 0,
      memo: plan.memo || '',
      items: plan.items || [],
      ...attributionColumns(plan)
    };
    const { error } = await supabase.from('plans').upsert(dbPlan);
    return settle("Supabase Push Error (Plan):", error);
  } catch (e) {
    return settle("Supabase Push Error (Plan):", e);
  }
};

export const deletePlanFromSupabase = async (id) => {
  if (!supabase) return { ok: false, retryable: true };
  try {
    const { error } = await supabase.from('plans').delete().eq('id', id);
    return settle("Supabase Push Error (Delete Plan):", error);
  } catch (e) {
    return settle("Supabase Push Error (Delete Plan):", e);
  }
};

export const pushInventoryToSupabase = async (record) => {
  if (!supabase || !record) return { ok: false, retryable: false };
  try {
    const dbInventory = {
      plan_id: record.planId,
      actual_qty: record.actualQty,
      item_actual_qtys: record.itemActualQtys || {},
      history: record.history
    };
    const { error } = await supabase.from('inventory').upsert(dbInventory);
    return settle("Supabase Push Error (Inventory):", error);
  } catch (e) {
    return settle("Supabase Push Error (Inventory):", e);
  }
};

export const pushCalendarNoteToSupabase = async (note) => {
  if (!supabase) return { ok: false, retryable: true };
  try {
    const dbNote = {
      date_str: note.dateStr,
      title: note.title,
      content: note.content,
      ...attributionColumns(note)
    };
    const { error } = await supabase.from('calendar_notes').upsert(dbNote);
    return settle("Supabase Push Error (CalendarNote):", error);
  } catch (e) {
    return settle("Supabase Push Error (CalendarNote):", e);
  }
};

export const deleteCalendarNoteFromSupabase = async (dateStr) => {
  if (!supabase) return { ok: false, retryable: true };
  try {
    const { error } = await supabase.from('calendar_notes').delete().eq('date_str', dateStr);
    return settle("Supabase Push Error (Delete CalendarNote):", error);
  } catch (e) {
    return settle("Supabase Push Error (Delete CalendarNote):", e);
  }
};

export const pushReportToSupabase = async (report) => {
  if (!supabase) return { ok: false, retryable: true };
  try {
    const reportDetails = {
      ...(report.details || {}),
      confirmed: !!report.confirmed,
      confirmedAt: report.confirmedAt || null
    };

    // 확인 상태는 details.confirmed / confirmedAt 에만 저장한다 (reports 테이블에 confirmed 컬럼은 없다)
    const dbReport = {
      id: report.id,
      plan_id: report.planId,
      type: report.type,
      worker_name: report.workerName,
      checked_items: report.checkedItems,
      details: reportDetails,
      created_at: report.createdAt,
      ...attributionColumns(report)
    };

    const { error } = await supabase.from('reports').upsert(dbReport);
    return settle("Supabase Push Error (Report):", error);
  } catch (e) {
    return settle("Supabase Push Error (Report):", e);
  }
};

export const deleteReportFromSupabase = async (id) => {
  if (!supabase) return { ok: false, retryable: true };
  try {
    const { error } = await supabase.from('reports').delete().eq('id', id);
    return settle("Supabase Push Error (Delete Report):", error);
  } catch (e) {
    return settle("Supabase Push Error (Delete Report):", e);
  }
};

// AI Manager Edge Function Calling & Event Functions
// model: 'haiku'(기본) | 'sonnet' | 'opus' — API 키는 서버(Edge Function Secret)에만 둔다
export const sendAIManagerMessage = async (userMessage, type = 'chat', sessionId = null, sessionTitle = null) => {
  if (!supabase) {
    throw new Error("Supabase 클라이언트가 초기화되지 않았습니다.");
  }

  try {
    // Supabase Edge Function 'ai-manager' 호출
    const { data, error } = await supabase.functions.invoke('ai-manager', {
      body: { userMessage, type, sessionId, sessionTitle }
    });

    if (error) {
      let detailedMessage = error.message || "Edge Function 호출에 실패했습니다.";
      if (error.context && typeof error.context.json === 'function') {
        try {
          const errBody = await error.context.json();
          if (errBody?.error) {
            detailedMessage = errBody.error;
          }
        } catch (_) {
          // ignore body parse failure
        }
      }
      console.warn("Edge Function 호출 실패:", detailedMessage);
      throw new Error(detailedMessage);
    }

    return data.reply;
  } catch (err) {
    console.error("AI Manager Service Error:", err);
    throw err;
  }
};

export const pushChatMessageToSupabase = async (role, content, sessionId, sessionTitle = null) => {
  if (!supabase) return;
  try {
    const id = (role === 'user' ? 'msg-u-' : 'msg-a-') + Date.now() + '-' + Math.floor(Math.random() * 1000);
    const { error } = await supabase.from('chat_history').insert([
      {
        id,
        role,
        content,
        session_id: sessionId || ('sess-' + Date.now()),
        session_title: sessionTitle || (content.substring(0, 30) + '...')
      }
    ]);
    if (error) console.warn("Push chat message error:", error);
  } catch (e) {
    console.warn("Push chat message exception:", e);
  }
};

export const fetchChatSessionsFromSupabase = async () => {
  if (!supabase) return [];
  try {
    const { data, error } = await supabase
      .from('chat_history')
      .select('id, role, content, created_at, session_id, session_title')
      .order('created_at', { ascending: false });

    if (error) throw error;
    if (!data) return [];

    // Group rows by session_id
    const sessionsMap = new Map();
    data.forEach(row => {
      const sessId = row.session_id || 'default_legacy_session';
      if (!sessionsMap.has(sessId)) {
        sessionsMap.set(sessId, {
          sessionId: sessId,
          sessionTitle: row.session_title || (row.content ? row.content.substring(0, 30) : '대화 기록'),
          createdAt: row.created_at,
          lastMessage: row.content,
          messagesCount: 1
        });
      } else {
        const existing = sessionsMap.get(sessId);
        existing.messagesCount += 1;
      }
    });

    return Array.from(sessionsMap.values());
  } catch (e) {
    console.warn("Chat sessions fetch warn:", e);
    return [];
  }
};

export const fetchChatMessagesBySession = async (sessionId) => {
  if (!supabase) return [];
  try {
    let query = supabase.from('chat_history').select('*').order('created_at', { ascending: true });
    if (sessionId) {
      query = query.eq('session_id', sessionId);
    }
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  } catch (e) {
    console.warn("Chat messages by session fetch warn:", e);
    return [];
  }
};

export const pushMaterialCostToSupabase = async (materialCost) => {
  if (!supabase) return { ok: false, retryable: true };
  try {
    const dbMaterial = {
      id: materialCost.id,
      category: materialCost.category,
      name: materialCost.name,
      manufacturer: materialCost.manufacturer || '',
      supplier: materialCost.supplier || '',
      package_qty: materialCost.packageQty,
      unit: materialCost.unit,
      price_vat_inclusive: materialCost.priceVatInclusive,
      tax_type: materialCost.taxType,
      memo: materialCost.memo || '',
      updated_at: materialCost.updatedAt || new Date().toISOString()
    };
    // 수불부 설정은 값이 있을 때만 보낸다 (예전에 저장해 둔 항목이 서버 설정을 기본값으로 덮어쓰지 않도록)
    if (materialCost.ledgerExcluded !== undefined) dbMaterial.ledger_excluded = !!materialCost.ledgerExcluded;
    if (materialCost.isInactive !== undefined) dbMaterial.is_inactive = !!materialCost.isInactive;
    if (materialCost.safetyStock !== undefined) dbMaterial.safety_stock = materialCost.safetyStock;
    if (materialCost.expiryAlertDays !== undefined) dbMaterial.expiry_alert_days = materialCost.expiryAlertDays;
    if (materialCost.materialCode !== undefined) dbMaterial.material_code = materialCost.materialCode || null;
    const { error } = await supabase.from('material_costs').upsert(dbMaterial);
    return settle("Supabase push material_costs warning:", error);
  } catch (e) {
    return settle("Supabase Push Error (Material Cost):", e);
  }
};

export const deleteMaterialCostFromSupabase = async (id) => {
  if (!supabase) return { ok: false, retryable: true };
  try {
    const { error } = await supabase.from('material_costs').delete().eq('id', id);
    return settle("Supabase Push Error (Delete Material Cost):", error);
  } catch (e) {
    return settle("Supabase Push Error (Delete Material Cost):", e);
  }
};


// ---------------------------------------------------------------------------
// 원료 수불부: 전체 동기화에 넣지 않고 수불부 탭에서만 조회한다. 저장은 저장 대기열(outbox)을 거친다.
// 로트·단가·기록은 추가만 허용(RLS). 클라이언트 id 로 넣고 같은 id 가 이미 있으면 그대로 둔다(재전송 안전).
// ---------------------------------------------------------------------------

const PAGE_SIZE = 1000;

// PostgREST 한 번에 최대 1000줄 → 끝까지 나눠 읽는다
const fetchAllPages = async (buildQuery) => {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await buildQuery().range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
};

/** 단가를 뺀 원료 목록 (수불부 권한 또는 원가 권한) */
export const fetchMaterialCatalog = async () => {
  if (!supabase) throw new Error('Supabase client not initialized');
  const { data, error } = await supabase.rpc('material_catalog');
  if (error) throw error;
  return data || [];
};

/**
 * 수불 기록(로트)이 있는 원료 id. 단가표에서 삭제·단위 계열 변경을 미리 막는 데 쓴다.
 * rpc('material_ledger_usage') 가 아직 없으면 로트 표를 직접 읽는다(수불부 권한자만 보임).
 */
export const fetchMaterialLedgerUsage = async () => {
  if (!supabase) return new Set();
  const { data, error } = await supabase.rpc('material_ledger_usage');
  if (!error) return new Set((data || []).map(r => r.material_id));
  const fallback = await supabase.from('material_lots').select('material_id');
  if (fallback.error) throw fallback.error;
  return new Set((fallback.data || []).map(r => r.material_id));
};

export const fetchMaterialLots = () =>
  fetchAllPages(() => supabase.from('material_lots').select('*').order('received_date').order('id'));

export const fetchMaterialLedgerEntries = () =>
  fetchAllPages(() => supabase.from('material_ledger').select('*').order('entry_date').order('id'));

/** 입고 단가 (원가 권한자만. 그 밖에는 RLS 가 빈 결과를 준다) */
export const fetchMaterialLotPrices = () =>
  fetchAllPages(() => supabase.from('material_lot_prices').select('*').order('created_at').order('id'));

const insertOnce = async (table, row, label) => {
  if (!supabase) return { ok: false, retryable: true };
  try {
    const { error } = await supabase.from(table).upsert(row, { onConflict: 'id', ignoreDuplicates: true });
    // 같은 id 가 이미 있음 = 앞서 보낸 것이 들어감
    if (error && error.code === '23505' && /_pkey/.test(error.message || '')) return OK;
    return settle(label, error);
  } catch (e) {
    return settle(label, e);
  }
};

export const insertMaterialLot = (row) => insertOnce('material_lots', row, 'Supabase Push Error (material_lots):');
export const insertMaterialLedgerEntry = (row) => insertOnce('material_ledger', row, 'Supabase Push Error (material_ledger):');
export const insertMaterialLotPrice = (row) => insertOnce('material_lot_prices', row, 'Supabase Push Error (material_lot_prices):');

// --- 2단계: 사용 확정 기록 (supabase_material_ledger_phase2_migration.sql) ---

// 함수·표가 아직 없는 DB (마이그레이션 전)
const isMissingObject = (error) => ['PGRST202', 'PGRST205', '42P01', '42883'].includes(error?.code);

/** 사용 확정 기록. 표가 아직 없으면 빈 목록 */
export const fetchMaterialUsageConfirmations = async () => {
  try {
    return await fetchAllPages(() => supabase.from('material_usage_confirmations').select('*').order('created_at').order('id'));
  } catch (e) {
    if (isMissingObject(e)) return [];
    throw e;
  }
};

export const insertMaterialUsageConfirmation = (row) =>
  insertOnce('material_usage_confirmations', row, 'Supabase Push Error (material_usage_confirmations):');

/**
 * 사용량이 확정된 생산계획 id (계획 삭제 차단). 함수가 아직 없으면 빈 Set.
 * 그 밖의 실패(네트워크 등)는 던진다 — 확인하지 못했으면 삭제하지 않는다.
 */
export const fetchMaterialUsagePlanIds = async () => {
  if (!supabase) throw new Error('Supabase client not initialized');
  const { data, error } = await supabase.rpc('material_usage_plan_ids');
  if (error) {
    if (isMissingObject(error)) return new Set();
    throw error;
  }
  return new Set((data || []).map(r => r.plan_id));
};

/**
 * 원료 사용 제안값을 서버(Edge Function material-usage-suggest)에서 받는다.
 * 배합 데이터를 받지 못하는 수불부 권한자용. 응답에는 원료별 합계만 있다 (설계 문서 7장).
 * @returns {Promise<{ data?: { lines, skipped }, error?: string, code?: string }>}
 *   code: 'report_not_found'(방금 제출한 리포트가 아직 서버에 없음 — 잠시 뒤 다시) 등
 */
export const fetchUsageSuggestion = async ({ source, planId, reportId }) => {
  if (!supabase) return { error: 'Supabase 설정이 없습니다.', code: 'no_client' };
  try {
    const { data, error } = await supabase.functions.invoke('material-usage-suggest', {
      body: { source, planId, reportId }
    });
    if (error) {
      let body = null;
      try { body = await error?.context?.json?.(); } catch { /* 본문 없음 */ }
      return { error: body?.error || error.message || '요청에 실패했습니다.', code: body?.code || 'request_failed' };
    }
    if (!data || !Array.isArray(data.lines)) return { error: '서버 응답 형식이 올바르지 않습니다.', code: 'bad_response' };
    return { data };
  } catch (e) {
    return { error: e?.message || '요청에 실패했습니다.', code: 'request_failed' };
  }
};

// --- 3단계: 출고 포장재 (supabase_material_ledger_phase3_migration.sql) ---

/**
 * 박스 규칙표. 표가 아직 없으면 { rows: [], missing: true }.
 * 읽기는 수불부·주문 권한 (그 밖에는 RLS 가 빈 결과를 준다).
 */
export const fetchShippingPackRules = async () => {
  if (!supabase) throw new Error('Supabase client not initialized');
  const { data, error } = await supabase.from('shipping_pack_rules').select('*').order('capacity').order('id');
  if (error) {
    if (isMissingObject(error)) return { rows: [], missing: true };
    throw error;
  }
  return { rows: data || [], missing: false };
};

/** 박스 규칙 저장 (설정 표라 같은 id 는 덮어쓴다). 쓰기는 수불부 권한 */
export const pushShippingPackRule = async (row) => {
  if (!supabase) return { ok: false, retryable: true };
  try {
    const { error } = await supabase.from('shipping_pack_rules').upsert(row);
    return settle('Supabase Push Error (shipping_pack_rules):', error);
  } catch (e) {
    return settle('Supabase Push Error (shipping_pack_rules):', e);
  }
};

/** 주문 상품명 연결표. 표가 아직 없으면 { rows: [], missing: true } */
export const fetchOrderItemMappings = async () => {
  if (!supabase) throw new Error('Supabase client not initialized');
  const { data, error } = await supabase.from('order_item_mappings').select('*').order('order_name');
  if (error) {
    if (isMissingObject(error)) return { rows: [], missing: true };
    throw error;
  }
  return { rows: data || [], missing: false };
};

/** 주문 상품명 연결 저장 (같은 상품명은 덮어쓴다). 쓰기는 주문 권한 */
export const pushOrderItemMapping = async (row) => {
  if (!supabase) return { ok: false, retryable: true };
  try {
    const { error } = await supabase.from('order_item_mappings').upsert(row);
    return settle('Supabase Push Error (order_item_mappings):', error);
  } catch (e) {
    return settle('Supabase Push Error (order_item_mappings):', e);
  }
};

// --- 제품 개발(R&D) R2: 프로젝트·버전 (supabase_rnd_migration.sql, docs/rnd-design.md) ---
// 읽기·쓰기는 menu.rnd 만 (RLS). 전체 동기화에 넣지 않고 개발 탭을 열 때 읽는다.

// DB 규칙(트리거)이 거절한 저장은 이유를 알려 준다 (예: 피드백이 생긴 버전 삭제·레시피 수정)
const settleRnd = (label, error) => {
  if (error && error.code === 'P0001' && typeof window !== 'undefined') {
    recordPushFailure();
    console.error(label, error);
    window.alert(`저장되지 않았습니다: ${error.message}\n잠시 후 화면이 서버 상태로 돌아갑니다.`);
    return { ok: false, retryable: false };
  }
  return settle(label, error);
};

const rndWrite = async (label, run) => {
  if (!supabase) return { ok: false, retryable: true };
  try {
    const { error } = await run();
    return settleRnd(label, error);
  } catch (e) {
    return settleRnd(label, e);
  }
};

/** 개발 프로젝트·버전·피드백(개발 권한자는 전체). 표가 아직 없으면 missing: true */
export const fetchRndData = async () => {
  if (!supabase) throw new Error('Supabase client not initialized');
  try {
    const [projects, versions, feedback] = await Promise.all([
      fetchAllPages(() => supabase.from('rnd_projects').select('*').order('start_date', { ascending: false }).order('id')),
      fetchAllPages(() => supabase.from('rnd_versions').select('*').order('project_id').order('version_no')),
      fetchAllPages(() => supabase.from('rnd_feedback').select('*').order('id'))
    ]);
    return { projects, versions, feedback, missing: false };
  } catch (e) {
    if (isMissingObject(e)) return { projects: [], versions: [], feedback: [], missing: true };
    throw e;
  }
};

/** 프로젝트 저장 (같은 id 는 덮어쓴다). row: utils/rnd.js projectToRow */
export const pushRndProject = (row) =>
  rndWrite('Supabase Push Error (rnd_projects):', () => supabase.from('rnd_projects').upsert(row));

/** 프로젝트 영구 삭제 (버전은 함께 지워짐). 피드백이 있으면 DB 가 막는다 */
export const deleteRndProject = (id) =>
  rndWrite('Supabase Delete Error (rnd_projects):', () => supabase.from('rnd_projects').delete().eq('id', id));

/** 버전 저장. row: utils/rnd.js versionToRow (시식 상태 없음) */
export const pushRndVersion = (row) =>
  rndWrite('Supabase Push Error (rnd_versions):', () => supabase.from('rnd_versions').upsert(row));

/** 버전 영구 삭제. 피드백이 있으면 DB 가 막는다 */
export const deleteRndVersion = (id) =>
  rndWrite('Supabase Delete Error (rnd_versions):', () => supabase.from('rnd_versions').delete().eq('id', id));

// --- 제품 개발(R&D) R4: 배합표 등록 ---

/**
 * 배합표에 등록한 제품을 프로젝트에 연결하고 완료로 바꾼다. 제품 추가(product)가 대기열에서 먼저 나간다(외래 키).
 * 아직 연결이 없는 프로젝트만 바꾼다(다른 기기에서 먼저 등록했으면 그 연결을 덮어쓰지 않음).
 */
export const registerRndProduct = ({ projectId, productId }) =>
  rndWrite('Supabase Push Error (rnd_projects register):', () =>
    supabase.from('rnd_projects').update({ registered_product_id: productId, status: 'done' })
      .eq('id', projectId).is('registered_product_id', null));

// --- 제품 개발(R&D) R3: 시식 요청·피드백 ---

/** 시식 요청 열기('open')·마감('closed'). 순서(요청 전 → 시식 중 → 마감)는 DB 트리거가 지킨다 */
export const setRndTastingStatus = ({ versionId, status }) =>
  rndWrite('Supabase Push Error (rnd_versions tasting):', () =>
    supabase.from('rnd_versions').update({ tasting_status: status }).eq('id', versionId));

/** 내 피드백 저장 (버전·작성자당 하나, 있으면 고친다). 시식 요청이 열린 버전만 DB 가 받는다. row: utils/rnd.js feedbackToRow */
export const pushRndFeedback = (row) =>
  rndWrite('Supabase Push Error (rnd_feedback):', () =>
    supabase.from('rnd_feedback').upsert(row, { onConflict: 'version_id,author_id' }));

/** 열린 시식 요청 (모든 팀원). 레시피·메모 없이 프로젝트 이름·버전·목표 맛과 "내가 남겼는지"만 */
export const fetchRndTastingRequests = async () => {
  if (!supabase) throw new Error('Supabase client not initialized');
  const { data, error } = await supabase.rpc('rnd_tasting_requests');
  if (error) throw error;
  return data || [];
};

/** 버전들의 피드백. 개발 권한이 없으면 DB 가 내 것과 내가 남긴 버전의 것만 돌려준다(먼저 보지 않기) */
export const fetchRndFeedback = async (versionIds = []) => {
  if (!supabase) throw new Error('Supabase client not initialized');
  if (versionIds.length === 0) return [];
  const { data, error } = await supabase.from('rnd_feedback').select('*').in('version_id', versionIds).order('created_at');
  if (error) throw error;
  return data || [];
};
