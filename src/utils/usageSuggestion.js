// 서버(Edge Function material-usage-suggest)에서 원료 사용 제안값을 계산하는 입구. 순수 함수.
// 배합 보기 권한이 없는 수불부 권한자도 확정할 수 있게, 서버가 DB 행으로 앱과 똑같은 계산을 돌리고
// 원료별 합계만 돌려준다 (설계 문서 7장). 계산 자체는 materialLedger.js 의 함수를 그대로 쓴다.
// 이 파일과 여기서 import 하는 파일을 고치면 `npm run build:functions` 로 함수 번들을 다시 만든다.
import { mapRemoteProduct, mapRemotePlan } from './remoteMapping.js';
import { mapCatalogRow, suggestFermentationUsage } from './materialLedger.js';

// 서버가 계산할 수 있는 출처 (병입·반제품은 PR F 에서 추가)
export const SERVER_SUGGEST_SOURCES = ['fermentation'];

// 응답에는 원료별 합계와 제안에서 뺀 원료 이름만 담는다. 비율·레시피 메모·단가는 넣지 않는다.
const toResponse = (result) => {
  if (!result) return null;
  const names = (list) => (Array.isArray(list) ? list.map(String) : []);
  return {
    lines: (result.lines || []).map(l => ({
      materialId: l.materialId, name: l.name, unit: l.unit, suggested: l.suggested
    })),
    skipped: {
      unlinked: names(result.skipped?.unlinked),
      excluded: names(result.skipped?.excluded),
      countUnit: names(result.skipped?.countUnit)
    }
  };
};

/**
 * DB 행으로 원료 사용 제안값을 계산한다.
 * - planRow: plans 행, productRows: products 행 전체, recipeRows: product_recipes 행(product_id, ingredients)
 * - catalogRows: rpc('material_catalog') 행
 * @returns {{ lines: {materialId,name,unit,suggested}[], skipped: {unlinked,excluded,countUnit} } | null}
 *   계산할 수 없는 계획(반제품 계획 등)이면 null
 */
export const suggestUsageFromRows = ({ source, planRow, productRows = [], recipeRows = [], catalogRows = [] }) => {
  if (!SERVER_SUGGEST_SOURCES.includes(source)) throw new Error(`지원하지 않는 출처: ${source}`);
  if (!planRow) return null;
  const recipesById = new Map(recipeRows.map(r => [r.product_id, r]));
  const products = productRows.map(p => mapRemoteProduct(p, recipesById.get(p.id) || null, { canReadRecipes: true }));
  const plan = mapRemotePlan(planRow);
  const catalog = catalogRows.map(mapCatalogRow);
  return toResponse(suggestFermentationUsage(plan, products, catalog));
};
