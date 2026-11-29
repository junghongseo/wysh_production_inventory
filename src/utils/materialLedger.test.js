import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  unitFamily, baseUnitFactor, baseUnitLabel, packagesToBase,
  LEDGER_KIND_LABELS, mapCatalogRow, ledgerMaterials, rowToLot, lotToRow, rowToEntry, entryToRow, rowToLotPrice, lotPriceToRow,
  applyPendingLedger, lotBalances, materialBalances, latestLotPrices, summarizeLots, materialSummaries, compareEntries,
  runningBalances, entriesInPeriod, ledgerStartDate, validateStartDate, lotCodeFor, nextInternalLotNo, inputToBase,
  validateReceipt, buildReceipt, priceDiffers, validateOpening, buildOpening, formatQty
} from './materialLedger.js';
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

console.log('\n[원료 목록]');
const catalog = [
  { id: 'a', name: '원유', package_qty: '25', unit: 'kg', ledger_excluded: false, is_inactive: false, safety_stock: null, expiry_alert_days: 5, material_code: 'MILK' },
  { id: 'b', name: '아이스팩', package_qty: 100, unit: '개', ledger_excluded: true, is_inactive: false },
  { id: 'c', name: '옛 병', package_qty: 50, unit: '개', ledger_excluded: false, is_inactive: true, safety_stock: '10' }
].map(mapCatalogRow);
assert(catalog[0].packageQty === 25 && catalog[0].expiryAlertDays === 5 && catalog[0].materialCode === 'MILK', '카탈로그 행 변환');
assert(catalog[1].expiryAlertDays === 7 && catalog[2].safetyStock === 10, '임박 일수 기본 7, 안전 재고 숫자');
assert(ledgerMaterials(catalog).map(m => m.id).join() === 'a', '관리 제외·사용 중지는 기본으로 숨김');
assert(ledgerMaterials(catalog, { includeInactive: true }).map(m => m.id).join() === 'a,c', '사용 중지 표시해도 관리 제외는 빠짐');

console.log('\n[DB 행 변환]');
const lotObj = { id: 'L1', materialId: 'a', lotNo: 'X', lotNoInternal: false, receivedDate: '2026-12-01', expiryDate: '2027-01-01',
  manufacturedDate: null, supplier: '', receivedQty: 100, isOpening: false, inspectionAppearance: true, inspectionTemperature: false,
  inspectionLabeling: true, inspectionNote: '', inspectedBy: 'u1', status: 'rejected', rejectReason: '온도', createdBy: 'u1' };
const back = rowToLot({ ...lotToRow(lotObj), created_at: null });
assert(['id', 'materialId', 'lotNo', 'receivedQty', 'inspectionTemperature', 'status', 'rejectReason', 'inspectedBy'].every(k => back[k] === lotObj[k]),
  '로트 왕복 변환');
assert(lotToRow({ ...lotObj, createdBy: null }).created_by === undefined, '작성자 없으면 created_by 는 DB 기본값(auth.uid())');
const entryObj = { id: 'E1', materialId: 'a', lotId: 'L1', entryDate: '2026-12-01', kind: 'receipt', quantity: 100, source: 'manual', reason: '' };
const entryBack = rowToEntry(entryToRow(entryObj));
assert(entryBack.quantity === 100 && entryBack.kind === 'receipt' && entryToRow(entryObj).reason === null, '기록 왕복 변환');
assert(rowToLotPrice(lotPriceToRow({ id: 'P1', lotId: 'L1', priceVatInclusive: 52000 })).priceVatInclusive === 52000, '단가 왕복 변환');

console.log('\n[대기 중 항목 덮어 보기]');
const queue = [
  { kind: 'ledgerLot', op: 'upsert', key: 'L2', payload: { id: 'L2', materialId: 'a' } },
  { kind: 'ledgerEntry', op: 'upsert', key: 'E1', payload: { id: 'E1', quantity: 999 } },
  { kind: 'ledgerEntry', op: 'upsert', key: 'E2', payload: { id: 'E2', quantity: 5 } },
  { kind: 'plan', op: 'upsert', key: 'p', payload: { id: 'p' } }
];
const merged = applyPendingLedger({ lots: [{ id: 'L1' }], entries: [{ id: 'E1', quantity: 100 }], prices: [] }, queue);
assert(merged.lots.length === 2 && merged.lots[1].pending === true, '대기 로트 추가');
assert(merged.entries.find(e => e.id === 'E1').quantity === 100 && merged.entries.length === 2, '서버에 이미 있으면 서버 값');
assert(merged.prices.length === 0, '다른 종류는 무시');

console.log('\n[잔량]');
const entries = [
  { id: 'e1', materialId: 'a', lotId: 'L1', entryDate: '2026-12-01', kind: 'opening', quantity: 0.1, createdAt: '1' },
  { id: 'e2', materialId: 'a', lotId: 'L1', entryDate: '2026-12-03', kind: 'use', quantity: -0.3, createdAt: '3' },
  { id: 'e3', materialId: 'a', lotId: 'L2', entryDate: '2026-12-02', kind: 'receipt', quantity: 0.2, createdAt: '2' },
  { id: 'e4', materialId: 'c', lotId: 'L3', entryDate: '2026-12-02', kind: 'reject', quantity: 0, createdAt: '2' }
];
assert(materialBalances(entries).get('a') === 0, '원료 잔량 합산 (소수 오차 정리)');
assert(lotBalances(entries).get('L1') === -0.2 && lotBalances(entries).get('L2') === 0.2, '로트 잔량');
const running = runningBalances(entries);
assert(running.get('e1') === 0.1 && running.get('e3') === 0.3 && running.get('e2') === 0 && running.get('e4') === 0, '일자순 누계 잔량');
assert(entriesInPeriod(entries, { from: '2026-12-02', to: '2026-12-02' }).map(e => e.id).join() === 'e3,e4', '기간 선택');
assert(entriesInPeriod(entries, { materialId: 'a' }).map(e => e.id).join() === 'e1,e3,e2', '원료 선택 + 일자 정렬');
assert(compareEntries({ entryDate: 'x', createdAt: null, id: '1' }, { entryDate: 'x', createdAt: '9', id: '2' }) > 0, '대기 중 기록은 같은 날 맨 뒤');

console.log('\n[로트 요약]');
const lots = [
  { id: 'L1', materialId: 'a', lotNo: 'B', receivedDate: '2026-12-01', expiryDate: '2027-02-01', status: 'accepted' },
  { id: 'L2', materialId: 'a', lotNo: 'A', receivedDate: '2026-12-02', expiryDate: '2027-01-01', status: 'accepted' },
  { id: 'L3', materialId: 'c', lotNo: 'C', receivedDate: '2026-12-02', expiryDate: '2027-01-01', status: 'rejected' }
];
const prices = [
  { id: 'p1', lotId: 'L2', priceVatInclusive: 100, createdAt: '2026-12-02T01' },
  { id: 'p2', lotId: 'L2', priceVatInclusive: 120, createdAt: '2026-12-03T01' },
  { id: 'p3', lotId: 'L2', priceVatInclusive: 130, createdAt: null }
];
const summary = summarizeLots(lots.filter(l => l.materialId === 'a'), entries, prices);
assert(summary.map(l => l.id).join() === 'L2,L1', '유통기한 빠른 순');
assert(summary[0].price.priceVatInclusive === 130 && summary[1].price === null, '최근 단가(대기 중이 가장 최근), 없으면 null');
assert(latestLotPrices(prices.slice(0, 2)).get('L2').id === 'p2', '저장된 단가 중 가장 최근');
const mats = materialSummaries(catalog, lots, entries);
assert(mats[0].openLotCount === 1 && mats[0].nearestExpiry === '2027-01-01' && mats[0].hasRecords, '원료 현황: 남은 로트·임박 유통기한');
assert(mats[2].openLotCount === 0 && mats[2].nearestExpiry === null && mats[2].hasRecords, '부적합 로트는 남은 로트가 아님');
assert(mats[1].hasRecords === false && mats[1].balance === 0, '기록 없는 원료');

console.log('\n[시작일]');
assert(ledgerStartDate(entries) === '2026-12-01' && ledgerStartDate([]) === null, '시작일 = 기초 재고 일자');
assert(validateStartDate('2026-12-01', entries) === null, '시작일과 같은 날 기초 재고');
assert(validateStartDate('2026-12-05', entries) !== null, '시작일이 정해지면 다른 날 불가');
const receiptsOnly = entries.filter(e => e.kind !== 'opening');
assert(validateStartDate('2026-12-02', receiptsOnly) === null, '첫 기록일과 같은 날 시작 가능');
assert(validateStartDate('2026-12-03', receiptsOnly) !== null, '이미 있는 기록보다 늦은 시작일 불가');
assert(validateStartDate('2026-12-30', [], '2026-12-29') !== null, '오늘 이후 시작일 불가');
assert(validateStartDate('', []) !== null, '빈 시작일');

console.log('\n[로트번호]');
const milk = catalog[0];
assert(lotCodeFor(milk) === 'MILK', '원료코드');
assert(lotCodeFor({ id: 'mat-1787818443010', materialCode: '' }) === 'M443010', '원료코드 없으면 id 끝 6자리');
assert(nextInternalLotNo(milk, '2026-12-01', []) === 'MILK-20261201-01', '첫 내부 로트번호');
const internalLots = [
  { materialId: 'a', lotNo: 'MILK-20261201-01' }, { materialId: 'a', lotNo: 'MILK-20261201-03' },
  { materialId: 'x', lotNo: 'MILK-20261201-07' }, { materialId: 'a', lotNo: 'MILK-20261202-05' }
];
assert(nextInternalLotNo(milk, '2026-12-01', internalLots) === 'MILK-20261201-04', '같은 원료·같은 날의 다음 순번');

console.log('\n[입고]');
let seq = 0;
const newId = () => `id${++seq}`;
const goodForm = {
  receivedDate: '2026-12-02', qty: '2', qtyMode: 'package', supplier: ' 서울우유 ', supplierLotNo: '',
  expiryDate: '2026-12-20', manufacturedDate: '2026-11-30',
  inspection: { appearance: true, temperature: true, labeling: true }, inspectionNote: '', inspectedBy: 'u1', rejectReason: '', price: ''
};
assert(inputToBase('2', 'package', milk) === 50000 && inputToBase('1.5', 'base', milk) === 1.5 && inputToBase('', 'base', milk) === null, '입력 수량 → 기본 단위');
assert(validateReceipt(goodForm, milk, { startDate: '2026-12-01', today: '2026-12-02' }).length === 0, '올바른 입고');
assert(validateReceipt({ ...goodForm, receivedDate: '2026-11-30' }, milk, { startDate: '2026-12-01' }).some(e => e.includes('시작일')), '시작일 이전 입고 불가');
assert(validateReceipt({ ...goodForm, receivedDate: '2026-12-03' }, milk, { today: '2026-12-02' }).length === 1, '미래 입고일 불가');
assert(validateReceipt({ ...goodForm, expiryDate: '' }, milk).some(e => e.includes('유통기한')), '유통기한 필수');
assert(validateReceipt({ ...goodForm, expiryDate: '2026-12-01' }, milk).length === 1, '유통기한 < 입고일 불가');
assert(validateReceipt({ ...goodForm, manufacturedDate: '2026-12-05' }, milk).length === 1, '제조일자 > 입고일 불가');
assert(validateReceipt({ ...goodForm, qty: '0' }, milk).length === 1, '수량 0 불가');
assert(validateReceipt(goodForm, { ...milk, packageQty: 0 }).some(e => e.includes('포장 용량')), '포장 용량 없으면 포장 단위 불가');
assert(validateReceipt({ ...goodForm, inspection: { appearance: true, temperature: null, labeling: true } }, milk).length === 1, '검사 3항목 모두 판정');
assert(validateReceipt({ ...goodForm, inspectedBy: '' }, milk).length === 1, '확인자 필수');
const badForm = { ...goodForm, inspection: { appearance: true, temperature: false, labeling: true } };
assert(validateReceipt(badForm, milk).some(e => e.includes('부적합 사유')), '부적합이면 사유 필수');
assert(validateReceipt({ ...goodForm, price: '-1' }, milk).length === 1, '음수 단가 불가');
assert(validateReceipt(goodForm, null).some(e => e.includes('원료')), '원료 필수');

const r1 = buildReceipt({ ...goodForm, price: '52000' }, milk, { lots: internalLots, newId, userId: 'u9' });
assert(r1.lot.lotNo === 'MILK-20261202-06' && r1.lot.lotNoInternal === true, '공급사 로트 없으면 내부 번호');
assert(r1.lot.receivedQty === 50000 && r1.lot.status === 'accepted' && r1.lot.supplier === '서울우유' && !r1.lot.isOpening, '정상 로트');
assert(r1.entry.kind === 'receipt' && r1.entry.quantity === 50000 && r1.entry.lotId === r1.lot.id && r1.entry.entryDate === '2026-12-02', '입고 기록');
assert(r1.price && r1.price.lotId === r1.lot.id && r1.price.priceVatInclusive === 52000 && r1.price.createdBy === 'u9', '단가 기록');
const r2 = buildReceipt({ ...badForm, supplierLotNo: ' S-77 ', rejectReason: ' 온도 높음 ', price: '52000' }, milk, { newId });
assert(r2.rejected && r2.lot.status === 'rejected' && r2.lot.rejectReason === '온도 높음' && r2.lot.lotNo === 'S-77' && !r2.lot.lotNoInternal, '부적합 로트');
assert(r2.entry.kind === 'reject' && r2.entry.quantity === 0 && r2.entry.reason === '온도 높음', '부적합 기록은 수량 0');
assert(r2.price === null, '부적합 로트에는 단가 없음');
assert(buildReceipt(goodForm, milk, { newId }).price === null, '단가를 비우면 단가 기록 없음');
assert(priceDiffers('52000', 50000) && !priceDiffers('50000.4', 50000) && !priceDiffers('', 50000), '단가표와 단가 비교');

console.log('\n[기초 재고]');
const rows = [
  { lotNo: '', expiryDate: '2026-12-20', qty: '1', qtyMode: 'package' },
  { lotNo: ' K-1 ', expiryDate: '2026-12-25', qty: '300', qtyMode: 'base' },
  { lotNo: '', expiryDate: '2026-12-31', qty: '200', qtyMode: 'base' }
];
assert(validateOpening(rows, milk, { startDate: '2026-12-01', entries: [], today: '2026-12-01' }).length === 0, '올바른 기초 재고');
assert(validateOpening([], milk, { startDate: '2026-12-01' }).length === 1, '로트 한 줄 이상');
assert(validateOpening([{ ...rows[0], expiryDate: '', qty: '0' }], milk, { startDate: '2026-12-01' }).length === 2, '줄마다 유통기한·수량 검사');
assert(validateOpening(rows, milk, { startDate: '2026-12-05', entries }).length === 1, '시작일과 다른 날 불가');
const opening = buildOpening(rows, milk, { startDate: '2026-12-01', newId, userId: 'u1' });
assert(opening.length === 3 && opening.every(o => o.lot.isOpening && o.lot.receivedDate === '2026-12-01' && o.lot.status === 'accepted'), '기초 재고 로트');
assert(opening.map(o => o.lot.lotNo).join() === 'MILK-20261201-01,K-1,MILK-20261201-02', '내부 번호는 줄마다 이어서');
assert(opening[0].entry.kind === 'opening' && opening[0].entry.quantity === 25000 && opening[1].entry.quantity === 300, '기초 재고 기록');
assert(opening.every(o => o.lot.inspectionAppearance === null && o.lot.inspectedBy === null), '기초 재고는 검사 칸 비움');

console.log('\n[표시]');
assert(formatQty(1234.5, 'kg') === '1,234.5 g' && LEDGER_KIND_LABELS.reject === '부적합·반품', '수량 표시·구분 이름');

if (totalFailed > 0) {
  console.error(`\n💥 FAILED: ${totalFailed}, Passed: ${totalPassed}`);
  process.exit(1);
}
console.log(`\n🎉 ALL TESTS PASSED! Total: ${totalPassed}, Failed: ${totalFailed}`);
