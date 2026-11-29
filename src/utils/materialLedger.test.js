import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { unitFamily, baseUnitFactor, baseUnitLabel, packagesToBase } from './materialLedger.js';
import { FEATURE_PERMISSIONS, MENU_PERMISSIONS, can } from './permissions.js';

let totalPassed = 0;
let totalFailed = 0;
const assert = (cond, msg) => {
  if (cond) { totalPassed++; console.log(`  ✅ ${msg}`); }
  else { totalFailed++; console.error(`  ❌ ${msg}`); }
};

console.log('\n[unitFamily]');
assert(unitFamily('g') === 'mass' && unitFamily('kg') === 'mass', 'g·kg 은 무게');
assert(unitFamily('ml') === 'volume' && unitFamily('L') === 'volume', 'ml·L 은 부피');
assert(unitFamily('개') === 'count' && unitFamily('장') === 'count', '개·장 은 개수');
assert(unitFamily(undefined) === 'count', '단위 없음은 개수');

console.log('\n[baseUnit]');
assert(baseUnitFactor('kg') === 1000 && baseUnitFactor('L') === 1000, 'kg·L 은 1000배');
assert(baseUnitFactor('g') === 1 && baseUnitFactor('개') === 1, 'g·개 는 그대로');
assert(baseUnitLabel('kg') === 'g' && baseUnitLabel('L') === 'ml', '기본 단위 이름');
assert(baseUnitLabel('장') === '장', '개수 계열은 원래 단위 이름');

console.log('\n[packagesToBase]');
assert(packagesToBase(2, { packageQty: 25, unit: 'kg' }) === 50000, '25kg 2포대 = 50000g');
assert(packagesToBase(1.5, { packageQty: 500, unit: 'g' }) === 750, '500g 1.5봉 = 750g');
assert(packagesToBase(3, { packageQty: 1000, unit: '개' }) === 3000, '1000개 3박스 = 3000개');
assert(packagesToBase(1, { packageQty: 0, unit: 'g' }) === null, '포장 용량 없으면 환산 불가');
assert(packagesToBase('x', { packageQty: 10, unit: 'g' }) === null, '숫자가 아니면 환산 불가');

console.log('\n[수불부 권한]');
const user = (permissions) => ({ is_admin: false, is_active: true, permissions });
assert(MENU_PERMISSIONS.some(p => p.key === 'menu.ledger'), '원료 수불부 메뉴 권한');
assert(can(user(['menu.ledger', 'ledger.adjust']), 'ledger.adjust') === true, '정정·조정 권한');
assert(can(user(['ledger.adjust']), 'ledger.adjust') === false, '수불부 메뉴 없이 정정·조정 무효');
assert(can(user(['menu.ledger']), 'recipes.cost') === false, '수불부 권한으로 원가를 볼 수 없음');

console.log('\n[SQL 과 규칙 일치]');
const sql = readFileSync(fileURLToPath(new URL('../../supabase_material_ledger_migration.sql', import.meta.url)), 'utf8');
const parentFn = sql.match(/FUNCTION public\.permission_parent[\s\S]*?\$\$([\s\S]*?)\$\$/)[1];
const sqlParents = Object.fromEntries([...parentFn.matchAll(/WHEN '([^']+)'\s+THEN '([^']+)'/g)].map(m => [m[1], m[2]]));
const jsParents = Object.fromEntries(FEATURE_PERMISSIONS.filter(p => p.parent).map(p => [p.key, p.parent]));
assert(JSON.stringify(Object.entries(sqlParents).sort()) === JSON.stringify(Object.entries(jsParents).sort()),
  'permission_parent() 가 FEATURE_PERMISSIONS 의 상위 메뉴와 같음');
const familyFn = sql.match(/FUNCTION public\.material_unit_family[\s\S]*?\$\$([\s\S]*?)\$\$/)[1];
const sqlFamilies = [...familyFn.matchAll(/WHEN '([^']+)'\s+THEN '([^']+)'/g)];
assert(sqlFamilies.length === 4 && sqlFamilies.every(([, u, f]) => unitFamily(u) === f) && /ELSE 'count'/.test(familyFn),
  'material_unit_family() 가 unitFamily 와 같음');

if (totalFailed > 0) {
  console.error(`\n💥 FAILED: ${totalFailed}, Passed: ${totalPassed}`);
  process.exit(1);
}
console.log(`\n🎉 ALL TESTS PASSED! Total: ${totalPassed}, Failed: ${totalFailed}`);
