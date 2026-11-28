import { resolveProductCategory } from './productCategory.js';

let totalPassed = 0;
let totalFailed = 0;
const assert = (cond, msg) => {
  if (cond) { totalPassed++; console.log(`  ✅ ${msg}`); }
  else { totalFailed++; console.error(`  ❌ ${msg}`); }
};
const r = resolveProductCategory;

console.log('\n[resolveProductCategory]');
assert(r({ category: 'flavor' }).isFlavor === true && r({ category: 'flavor' }).isSubIngredient === false, 'category=flavor');
assert(r({ category: 'sub_ingredient' }).isSubIngredient === true, 'category=sub_ingredient');
assert(r({ category: 'plain', isFlavor: true }).category === 'plain', 'category 가 플래그보다 우선');
assert(r({ isFlavor: true }).category === 'flavor', 'category 없으면 isFlavor');
assert(r({ isSubIngredient: true, isFlavor: true }).category === 'sub_ingredient', '반제품 플래그가 맛보다 우선');
assert(r({}).category === 'plain', '아무것도 없으면 플레인');
assert(r({ category: 'weird' }).category === 'plain', '알 수 없는 category 는 무시');
assert(r({ category: 'plain', name: '모카초코퍼지 페이스트' }).category === 'plain', '이름으로 추측하지 않음');
assert(r().category === 'plain', '인자 없음');

console.log(`\n${totalFailed === 0 ? '🎉 ALL TESTS PASSED!' : '💥 SOME TESTS FAILED'} Total: ${totalPassed + totalFailed}, Failed: ${totalFailed}`);
if (totalFailed > 0) process.exit(1);
