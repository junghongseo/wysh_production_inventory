import {
  isBaseRow,
  linkValueOf,
  ingredientNeedsLink,
  applyIngredientLink,
  findUnlinkedIngredients,
  linkIngredients,
  applyLinksToProducts,
  missingLinkNames
} from './recipeLinks.js';
import { FREE_MATERIAL_ID } from './costCalculator.js';

let totalPassed = 0;
let totalFailed = 0;
const assert = (cond, msg) => {
  if (cond) { totalPassed++; console.log(`  ✅ ${msg}`); }
  else { totalFailed++; console.error(`  ❌ ${msg}`); }
};

const materials = [
  { id: 'm-allu', category: 'raw', name: '알룰로스', unit: 'kg', packageQty: 1, priceVatInclusive: 10000, taxType: 'taxable' },
  { id: 'm-salt', category: 'raw', name: '천일염', unit: 'kg', packageQty: 1, priceVatInclusive: 3000, taxType: 'taxable' },
  { id: 'm-milk', category: 'raw', name: '원유', unit: 'L', packageQty: 1, priceVatInclusive: 1500, taxType: 'exempt' }
];
const plain = { id: 'p-plain', name: '위시그릭 019', category: 'plain', ingredients: [{ name: '원유', ratio: 100, materialId: 'm-milk' }] };
const paste = {
  id: 'p-paste', name: '블카밀페이스트', category: 'sub_ingredient', isSubIngredient: true,
  ingredients: [
    { name: '알룰로스 분말', ratio: 50 },
    { name: '천일염', ratio: 1 },
    { name: '정제수', ratio: 9, materialId: FREE_MATERIAL_ID },
    { name: '사라진 재료', ratio: 40, materialId: 'm-deleted' }
  ]
};
const flavor = {
  id: 'p-flavor', name: '위시크림 바닐라', category: 'flavor', isFlavor: true, baseProductId: 'p-plain',
  ingredients: [
    { name: '위시그릭 019', ratio: 80 },
    { name: '블카밀페이스트', ratio: 10 },
    { name: '천일염', ratio: 10 }
  ]
};
const products = [plain, paste, flavor];

console.log('\n[isBaseRow / linkValueOf]');
assert(isBaseRow(flavor, 0) === true, '맛 요거트 첫 줄은 베이스 줄');
assert(isBaseRow(flavor, 1) === false, '둘째 줄은 베이스 줄 아님');
assert(isBaseRow(paste, 0) === false, '반제품 첫 줄은 베이스 줄 아님');
assert(linkValueOf({ subProductId: 'x' }) === 'sub:x', '반제품 연결 값');
assert(linkValueOf({ materialId: FREE_MATERIAL_ID }) === FREE_MATERIAL_ID, '0원 처리 값');
assert(linkValueOf({ materialId: 'm' }) === 'mat:m', '단가표 연결 값');
assert(linkValueOf({ name: 'x' }) === '', '연결 없음');

console.log('\n[ingredientNeedsLink]');
assert(ingredientNeedsLink(flavor.ingredients[0], 0, flavor, materials, products) === false, '베이스 줄은 연결 불필요');
assert(ingredientNeedsLink(paste.ingredients[0], 0, paste, materials, products) === true, '이름만 있는 줄은 연결 필요');
assert(ingredientNeedsLink(paste.ingredients[2], 2, paste, materials, products) === false, '0원 처리는 연결됨');
assert(ingredientNeedsLink(paste.ingredients[3], 3, paste, materials, products) === true, '삭제된 단가표를 가리키면 연결 필요');
assert(ingredientNeedsLink(plain.ingredients[0], 0, plain, materials, products) === false, '단가표 id 연결됨');
assert(ingredientNeedsLink({ name: 'x', subProductId: 'gone' }, 1, flavor, materials, products) === true, '삭제된 반제품을 가리키면 연결 필요');

console.log('\n[applyIngredientLink]');
const linked = applyIngredientLink({ name: '알룰로스 분말', ratio: 50 }, 'mat:m-allu', materials, products);
assert(linked.materialId === 'm-allu' && linked.name === '알룰로스' && linked.originalName === '알룰로스 분말' && linked.ratio === 50,
  '단가표 연결: 이름을 단가표 이름으로, 옛 이름은 originalName');
const toSub = applyIngredientLink({ name: '블카밀 페이스트', ratio: 10, materialId: 'm-x' }, 'sub:p-paste', materials, products);
assert(toSub.subProductId === 'p-paste' && toSub.name === '블카밀페이스트' && !('materialId' in toSub), '반제품 연결: 단가표 연결은 지움');
const toFree = applyIngredientLink({ name: '정제수', ratio: 5, subProductId: 'p' }, FREE_MATERIAL_ID, materials, products);
assert(toFree.materialId === FREE_MATERIAL_ID && toFree.name === '정제수' && !('subProductId' in toFree), '0원 처리: 이름 유지');
assert(!('materialId' in applyIngredientLink({ name: 'a', materialId: 'm' }, '', materials, products)), '빈 값은 연결 해제');

console.log('\n[findUnlinkedIngredients]');
const groups = findUnlinkedIngredients(products, materials);
const byName = Object.fromEntries(groups.map(g => [g.name, g]));
assert(!byName['위시그릭 019'], '베이스 줄은 목록에 없음');
assert(byName['천일염'] && byName['천일염'].rows.length === 2, '같은 이름은 제품을 묶어 한 줄로');
assert(byName['천일염'].suggestion.value === 'mat:m-salt', '이름이 같은 단가표 항목을 추천');
assert(byName['알룰로스 분말'].suggestion.value === '' && byName['알룰로스 분말'].suggestion.candidates.some(m => m.id === 'm-allu'),
  '이름이 다르면 자동으로 고르지 않고 비슷한 단가표 항목을 후보로');
assert(byName['블카밀페이스트'].suggestion.value === 'sub:p-paste', '같은 이름 반제품을 추천');
assert(byName['사라진 재료'] && byName['사라진 재료'].suggestion.value === '', '찾을 수 없으면 추천 없음');
assert(groups.length === 4, `미연결 묶음 4개 (실제 ${groups.length})`);

console.log('\n[linkIngredients / applyLinksToProducts]');
const links = Object.fromEntries(groups.filter(g => g.suggestion.value).map(g => [g.key, g.suggestion.value]));
links[byName['알룰로스 분말'].key] = 'mat:m-allu';
const updated = applyLinksToProducts(products, links, materials);
assert(updated.length === 2 && updated.every(p => p.id !== 'p-plain'), '바뀐 제품만 돌려줌');
const upPaste = updated.find(p => p.id === 'p-paste');
assert(upPaste.ingredients[0].materialId === 'm-allu' && upPaste.ingredients[1].materialId === 'm-salt', '반제품 원재료 연결');
assert(upPaste.ingredients[2].materialId === FREE_MATERIAL_ID, '이미 연결된 줄은 그대로');
assert(!upPaste.ingredients[3].materialId || upPaste.ingredients[3].materialId === 'm-deleted', '고르지 않은 줄은 그대로');
const upFlavor = updated.find(p => p.id === 'p-flavor');
assert(upFlavor.ingredients[0].name === '위시그릭 019' && !upFlavor.ingredients[0].materialId, '베이스 줄은 건드리지 않음');
assert(upFlavor.ingredients[1].subProductId === 'p-paste' && upFlavor.ingredients[2].materialId === 'm-salt', '맛 요거트 원재료 연결');
const same = paste.ingredients;
assert(linkIngredients(paste, same, {}, materials, products) === same, '바꿀 것이 없으면 같은 배열');

console.log('\n[missingLinkNames]');
assert(JSON.stringify(missingLinkNames(paste, materials, products)) === JSON.stringify(['알룰로스 분말', '천일염', '사라진 재료']), '저장 전 미연결 이름');
assert(missingLinkNames(upFlavor, materials, products).length === 0, '모두 연결되면 저장 가능');
assert(JSON.stringify(missingLinkNames({ ingredients: [{ name: ' ', ratio: 1 }] }, materials, products)) === JSON.stringify(['1번째 줄']), '이름 없는 줄은 순번으로');

if (totalFailed > 0) {
  console.error(`\n💥 FAILED: ${totalFailed}, Passed: ${totalPassed}`);
  process.exit(1);
}
console.log(`\n🎉 ALL TESTS PASSED! Total: ${totalPassed}, Failed: ${totalFailed}`);
