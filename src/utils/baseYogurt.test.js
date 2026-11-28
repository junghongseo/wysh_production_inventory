import { findBaseIngredient, getBaseRatio, resolveBaseProduct, baseYogurtToMilkLiters } from './baseYogurt.js';

let totalPassed = 0;
let totalFailed = 0;
const assert = (cond, msg) => {
  if (cond) { totalPassed++; console.log(`  ✅ ${msg}`); }
  else { totalFailed++; console.error(`  ❌ ${msg}`); }
};
const near = (a, b) => Math.abs(a - b) < 1e-9;

const greek = { id: 'g', name: '위시그릭 019', isFlavor: false, yield: 28 };
const mud = { id: 'm', name: '머드그릭', isFlavor: false, yield: 30 };
const vanilla = { id: 'v', name: '위시크림 바닐라', isFlavor: true, baseProductId: 'g', yield: 100,
  ingredients: [{ name: '위시그릭 019', ratio: 72 }, { name: '바닐라', ratio: 28 }] };
const reordered = { id: 'r', name: '맛', isFlavor: true, baseProductId: 'g',
  ingredients: [{ name: '토핑', ratio: 10 }, { name: '위시그릭 019', ratio: 90 }] };
const products = [greek, mud, vanilla, reordered];

console.log('\n[findBaseIngredient / getBaseRatio]');
assert(findBaseIngredient(vanilla, products).ratio === 72, '베이스 제품과 이름이 같은 재료');
assert(getBaseRatio(reordered, products) === 90, '첫 재료가 아니어도 베이스 이름으로 찾음');
assert(getBaseRatio({ ...vanilla, baseProductId: null }, products) === 72, '베이스 연결 없으면 첫 재료');
assert(getBaseRatio({ ingredients: [] }, products) === 70, '재료 없으면 기본 70%');
assert(getBaseRatio({ name: 'x', ingredients: [{ name: '토핑', ratio: 15 }], baseProductId: 'g' }, products) === 15, '베이스 이름 재료가 없으면 첫 재료');

console.log('\n[resolveBaseProduct]');
assert(resolveBaseProduct([vanilla, mud], products) === mud, '플레인 품목이 있으면 그 제품');
assert(resolveBaseProduct([vanilla], products) === greek, '맛 품목만 있으면 베이스 연결 제품');
assert(resolveBaseProduct([{ isFlavor: true }], products) === greek, '연결도 없으면 첫 플레인 제품');
assert(resolveBaseProduct([], []) === null, '제품이 없으면 null');

console.log('\n[baseYogurtToMilkLiters]');
assert(near(baseYogurtToMilkLiters(28000, greek), 100), '28kg / 수율 28% = 100L');
assert(near(baseYogurtToMilkLiters(2800, null), 10), '베이스 없으면 수율 28%');
assert(baseYogurtToMilkLiters(0, greek) === 0, '0 이면 0');

console.log(`\n${totalFailed === 0 ? '🎉 ALL TESTS PASSED!' : '💥 SOME TESTS FAILED'} Total: ${totalPassed + totalFailed}, Failed: ${totalFailed}`);
if (totalFailed > 0) process.exit(1);
