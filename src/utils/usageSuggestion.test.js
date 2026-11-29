import { suggestUsageFromRows, SERVER_SUGGEST_SOURCES, REPORT_TYPE_OF_SOURCE, RECIPE_COLUMNS_OF_SOURCE, semiPlanReady, kstDateString } from './usageSuggestion.js';
import { suggestFermentationUsage, suggestBottlingUsage } from './materialLedger.js';
import { mapRemoteProduct, mapRemotePlan } from './remoteMapping.js';

let totalPassed = 0;
let totalFailed = 0;
const assert = (cond, msg) => {
  if (cond) { totalPassed++; console.log(`  ✅ ${msg}`); }
  else { totalFailed++; console.error(`  ❌ ${msg}`); }
};

// DB 행 (snake_case) — materialLedger.test.js 의 suggestFermentationUsage 예와 같은 배합
const productRows = [
  { id: 'base', name: '위시그릭', weight: 100, yield: 50, category: 'plain', is_flavor: false },
  { id: 'fl', name: '위시크림', weight: 100, yield: 100, category: 'flavor', is_flavor: true, base_product_id: 'base' },
  { id: 'semi1', name: '페이스트', category: 'sub_ingredient', is_sub_ingredient: true }
];
const recipeRows = [
  { product_id: 'base', ingredients: [{ name: '우유', ratio: 90, materialId: 'm-milk' }, { name: '유산균', ratio: 10, materialId: 'm-cult' }], recipe_memo: '비밀 메모', packaging: [{ materialId: 'm-bottle', qty: 1 }] },
  { product_id: 'fl', ingredients: [
    { name: '위시그릭', ratio: 70 }, { name: '설탕', ratio: 20, materialId: 'm-sugar' }, { name: '페이스트', ratio: 5, subProductId: 'semi1' },
    { name: '정제수', ratio: 2, materialId: '__free__' }, { name: '바닐라', ratio: 1 }, { name: '스틱', ratio: 1, materialId: 'm-stick' },
    { name: '아이스팩', ratio: 1, materialId: 'm-ice' }], recipe_memo: '' },
  { product_id: 'semi1', ingredients: [] }
];
const catalogRows = [
  { id: 'm-milk', name: '우유', unit: 'L', category: 'raw' },
  { id: 'm-cult', name: '유산균', unit: 'g', category: 'raw' },
  { id: 'm-sugar', name: '설탕', unit: 'kg', category: 'raw' },
  { id: 'm-stick', name: '스틱', unit: '개', category: 'sub' },
  { id: 'm-ice', name: '아이스팩', unit: 'g', category: 'sub', ledger_excluded: true }
];
const planRow = {
  id: 'plan1', name: '12/1 생산', plan_type: 'yogurt', start_date: '2026-12-01',
  items: [{ productId: 'base', totalQty: 10 }, { productId: 'fl', totalQty: 10 }]
};

console.log('\n[suggestUsageFromRows]');
const res = suggestUsageFromRows({ source: 'fermentation', planRow, productRows, recipeRows, catalogRows });
const qty = (id) => res.lines.find(l => l.materialId === id)?.suggested;
assert(qty('m-milk') === 3060 && qty('m-cult') === 340 && qty('m-sugar') === 200, 'DB 행으로 앱과 같은 제안값 (베이스 합산 + 맛 원재료)');
assert(res.lines.length === 3, '빠질 줄은 빠짐');
assert(res.skipped.unlinked.join() === '바닐라' && res.skipped.countUnit.join() === '스틱' && res.skipped.excluded.join() === '아이스팩', '빠진 원료 이름');

// 앱 계산과 같은지: 같은 행을 앱 쪽 변환으로 바꿔 suggestFermentationUsage 를 직접 돌린 결과와 비교
const recipesById = new Map(recipeRows.map(r => [r.product_id, r]));
const appProducts = productRows.map(p => mapRemoteProduct(p, recipesById.get(p.id), { canReadRecipes: true }));
const appCatalog = catalogRows.map(r => ({ ...r, ledgerExcluded: !!r.ledger_excluded }));
const app = suggestFermentationUsage(mapRemotePlan(planRow), appProducts, appCatalog);
assert(JSON.stringify(app.lines) === JSON.stringify(res.lines), '서버 계산 = 앱 계산 (줄 단위로 같음)');

// 응답에 배합 정보가 섞이지 않는다
const body = JSON.stringify(res);
assert(!/ratio|memo|비밀|packaging|ingredients|price/i.test(body), '응답에 비율·메모·부자재 구성·단가 없음');
assert(res.lines.every(l => Object.keys(l).sort().join() === 'materialId,name,suggested,unit'), '줄은 원료 id·이름·단위·제안값만');

assert(suggestUsageFromRows({ source: 'fermentation', planRow: { ...planRow, plan_type: 'sub_ingredient' }, productRows, recipeRows, catalogRows }) === null, '반제품 계획은 발효 제안 없음');
assert(suggestUsageFromRows({ source: 'fermentation', planRow: null, productRows, recipeRows, catalogRows }) === null, '계획이 없으면 null');
let threw = false;
try { suggestUsageFromRows({ source: 'shipping', planRow, productRows, recipeRows, catalogRows }); } catch { threw = true; }
assert(threw, '지원하지 않는 출처는 거부');

console.log('\n[suggestUsageFromRows · 병입]');
// 서버는 병입에 product_recipes 의 packaging 열만 읽는다 (RECIPE_COLUMNS_OF_SOURCE)
assert(RECIPE_COLUMNS_OF_SOURCE.bottling === 'product_id, packaging' && !/memo/.test(Object.values(RECIPE_COLUMNS_OF_SOURCE).join()), '출처별로 필요한 열만, 메모는 읽지 않음');
const packRows = [
  { product_id: 'base', packaging: [{ materialId: 'm-bottle', qty: 1 }, { materialId: 'm-cap', qty: 1 }] },
  { product_id: 'fl', packaging: [{ materialId: 'm-bottle', qty: 1 }, { materialId: 'm-cap', qty: 2 }] }
];
const packCatalog = [...catalogRows, { id: 'm-bottle', name: '병', unit: '개', category: 'packaging' }, { id: 'm-cap', name: '뚜껑', unit: '개', category: 'packaging' }];
const reportRow = { id: 'rep1', plan_id: 'plan1', type: 'bottling', details: { isMultiItem: true, item1: { productId: 'base', count: 12 }, item2: { productId: 'fl', count: 8 } } };
const bt = suggestUsageFromRows({ source: 'bottling', planRow, reportRow, productRows, recipeRows: packRows, catalogRows: packCatalog });
assert(bt.lines.find(l => l.materialId === 'm-bottle').suggested === 20 && bt.lines.find(l => l.materialId === 'm-cap').suggested === 28, 'DB 행으로 병입 부자재 합산 (12×1+8×1, 12×1+8×2)');
const btApp = suggestBottlingUsage(mapRemotePlan(planRow), { type: 'bottling', details: reportRow.details },
  productRows.map(p => mapRemoteProduct(p, packRows.find(r => r.product_id === p.id), { canReadRecipes: true })), packCatalog.map(r => ({ ...r })));
assert(JSON.stringify(btApp.lines) === JSON.stringify(bt.lines), '서버 병입 계산 = 앱 계산');
assert(!/ratio|memo|packaging|ingredients|price|qty/i.test(JSON.stringify(bt)), '병입 응답에 부자재 구성 원본(qty)·단가 없음');
assert(Object.keys(bt.skipped).sort().join() === 'countUnit,excluded,otherUnit,unconfigured,unlinked', '빠진 목록 키는 정해진 것만');
assert(suggestUsageFromRows({ source: 'bottling', planRow, reportRow: { ...reportRow, type: 'fermentation' }, productRows, recipeRows: packRows, catalogRows: packCatalog }) === null, '병입 리포트가 아니면 null');

console.log('\n[suggestUsageFromRows · 반제품]');
const semiProductRows = [
  { id: 'yog', name: '딸기요거트', weight: 200, category: 'flavor', is_flavor: true },
  { id: 'jam', name: '딸기잼', category: 'sub_ingredient', is_sub_ingredient: true }
];
const semiRecipeRows = [
  { product_id: 'yog', ingredients: [{ name: '딸기잼', ratio: 20, subProductId: 'jam' }] },
  { product_id: 'jam', ingredients: [{ name: '딸기', ratio: 60, materialId: 'm-straw' }, { name: '설탕', ratio: 40, materialId: 'm-sugar' }] }
];
const semiCatalog = [{ id: 'm-straw', name: '딸기', unit: 'kg', category: 'raw' }, { id: 'm-sugar', name: '설탕', unit: 'kg', category: 'raw' }];
const semiPlanRow = { id: 'sp1', name: '딸기잼 생산', plan_type: 'sub_ingredient', sub_product_id: 'jam', target_yogurt_product_id: 'yog', target_yogurt_qty: 100, start_date: '2026-12-01' };
const sm = suggestUsageFromRows({ source: 'semi', planRow: semiPlanRow, productRows: semiProductRows, recipeRows: semiRecipeRows, catalogRows: semiCatalog });
assert(sm.lines.find(l => l.materialId === 'm-straw').suggested === 2400 && sm.lines.find(l => l.materialId === 'm-sugar').suggested === 1600, 'DB 행으로 반제품 배합 계산 (200 g × 20% × 100개)');
assert(!/ratio|memo|ingredients/i.test(JSON.stringify(sm)), '반제품 응답에 비율 없음');
assert(suggestUsageFromRows({ source: 'semi', planRow, productRows, recipeRows, catalogRows }) === null, '요거트 계획은 반제품 계산 안 함');

console.log('\n[semiPlanReady · kstDateString]');
assert(semiPlanReady(semiPlanRow, '2026-12-01') && semiPlanReady(semiPlanRow, '2026-12-05'), '생산 시작일 당일·이후는 계산');
assert(!semiPlanReady(semiPlanRow, '2026-11-30'), '생산 시작일 전은 계산 안 함');
assert(!semiPlanReady(planRow, '2026-12-05') && !semiPlanReady({ ...semiPlanRow, start_date: null }, '2026-12-05') && !semiPlanReady(null, '2026-12-05'), '반제품 계획이 아니거나 시작일 없음');
assert(kstDateString(new Date('2026-11-29T15:30:00Z')) === '2026-11-30' && kstDateString(new Date('2026-11-29T14:59:00Z')) === '2026-11-29', '한국 시간 기준 날짜');
assert(REPORT_TYPE_OF_SOURCE.semi === null && REPORT_TYPE_OF_SOURCE.bottling === 'bottling', '반제품은 리포트 없음');
assert(SERVER_SUGGEST_SOURCES.join() === 'fermentation,bottling,semi', '서버 출처 3가지');

console.log('\n[mapRemotePlan · mapRemoteProduct]');
const single = mapRemotePlan({ id: 'p2', product_id: 'base', total_qty: 5, bottling_date: '2026-12-03' });
assert(single.items.length === 1 && single.items[0].productId === 'base' && single.items[0].bottlingDate === '2026-12-03', 'items 없는 옛 계획은 단일 품목으로');
const hidden = mapRemoteProduct(productRows[0], recipeRows[0], { canReadRecipes: false });
assert(hidden.recipeHidden === true && hidden.ingredients.length === 0 && hidden.recipeMemo === '', '배합 권한 없으면 배합 필드 비움');

if (totalFailed > 0) {
  console.error(`\n💥 FAILED: ${totalFailed}, Passed: ${totalPassed}`);
  process.exit(1);
}
console.log(`\n🎉 ALL TESTS PASSED! Total: ${totalPassed}, Failed: ${totalFailed}`);
