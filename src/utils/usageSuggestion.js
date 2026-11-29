// 서버(Edge Function material-usage-suggest)에서 원료 사용 제안값을 계산하는 입구. 순수 함수.
// 배합 보기 권한이 없는 수불부 권한자도 확정할 수 있게, 서버가 DB 행으로 앱과 똑같은 계산을 돌리고
// 원료별 합계만 돌려준다 (설계 문서 7장). 계산 자체는 materialLedger.js 의 함수를 그대로 쓴다.
// 이 파일과 여기서 import 하는 파일을 고치면 `npm run build:functions` 로 함수 번들을 다시 만든다.
import { mapRemoteProduct, mapRemotePlan } from './remoteMapping.js';
import { mapCatalogRow, suggestUsageFor } from './materialLedger.js';

// 서버가 계산할 수 있는 출처
export const SERVER_SUGGEST_SOURCES = ['fermentation', 'bottling', 'semi'];

// 출처별 리포트 종류. 반제품은 리포트가 없다(캘린더 계획 버튼에서 확정).
export const REPORT_TYPE_OF_SOURCE = { fermentation: 'fermentation', bottling: 'bottling', semi: null };

// 출처별로 서비스 키로 읽을 product_recipes 열. 필요한 열만 읽는다(레시피 메모는 어느 출처도 읽지 않는다).
// 병입은 부자재 구성만, 발효·반제품은 배합만 쓴다.
export const RECIPE_COLUMNS_OF_SOURCE = {
  fermentation: 'product_id, ingredients',
  bottling: 'product_id, packaging',
  semi: 'product_id, ingredients'
};

const SKIPPED_KEYS = ['unlinked', 'excluded', 'countUnit', 'otherUnit', 'unconfigured'];

// 응답에는 원료별 합계와 제안에서 뺀 원료·제품 이름만 담는다. 비율·레시피 메모·부자재 구성·단가는 넣지 않는다.
const toResponse = (result) => {
  if (!result) return null;
  const names = (list) => (Array.isArray(list) ? list.map(String) : []);
  const skipped = {};
  SKIPPED_KEYS.forEach(k => { skipped[k] = names(result.skipped?.[k]); });
  return {
    lines: (result.lines || []).map(l => ({
      materialId: l.materialId, name: l.name, unit: l.unit, suggested: l.suggested
    })),
    skipped
  };
};

/** 한국 시간 기준 오늘 (YYYY-MM-DD). 서버는 UTC 로 돌므로 9시간을 더한다. */
export const kstDateString = (now = new Date()) => new Date(now.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);

/**
 * 반제품 계획을 서버에서 계산해도 되는지. 반제품은 리포트가 없으므로 리포트 대신
 * "DB 에 있는 반제품 계획이고 생산 시작일이 오늘이거나 지났다"로 좁힌다 (설계 문서 7장).
 * 캘린더 버튼도 같은 조건일 때만 보인다.
 */
export const semiPlanReady = (planRow, today) =>
  !!planRow && planRow.plan_type === 'sub_ingredient' && !!planRow.start_date && String(planRow.start_date) <= today;

/** reports 행 → 리포트 (제안 계산에 쓰는 필드만) */
const mapReportRow = (r) => (r ? { id: r.id, planId: r.plan_id, type: r.type, details: r.details || {} } : null);

/**
 * DB 행으로 원료 사용 제안값을 계산한다.
 * - planRow: plans 행, reportRow: reports 행(병입만 씀), productRows: products 행 전체,
 *   recipeRows: product_recipes 행(RECIPE_COLUMNS_OF_SOURCE 의 열), catalogRows: rpc('material_catalog') 행
 * @returns {{ lines: {materialId,name,unit,suggested}[], skipped } | null}
 *   계산할 수 없는 계획(출처와 계획 종류가 맞지 않음, 제품·배합을 찾지 못함)이면 null
 */
export const suggestUsageFromRows = ({ source, planRow, reportRow = null, productRows = [], recipeRows = [], catalogRows = [] }) => {
  if (!SERVER_SUGGEST_SOURCES.includes(source)) throw new Error(`지원하지 않는 출처: ${source}`);
  if (!planRow) return null;
  const recipesById = new Map(recipeRows.map(r => [r.product_id, r]));
  const products = productRows.map(p => mapRemoteProduct(p, recipesById.get(p.id) || null, { canReadRecipes: true }));
  const plan = mapRemotePlan(planRow);
  const catalog = catalogRows.map(mapCatalogRow);
  return toResponse(suggestUsageFor(source, { plan, report: mapReportRow(reportRow), products, catalog }));
};
