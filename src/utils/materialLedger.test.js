import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  unitFamily, baseUnitFactor, baseUnitLabel, packagesToBase,
  LEDGER_KIND_LABELS, mapCatalogRow, ledgerMaterials, rowToLot, lotToRow, rowToEntry, entryToRow, rowToLotPrice, lotPriceToRow,
  applyPendingLedger, lotBalances, materialBalances, latestLotPrices, summarizeLots, materialSummaries, compareEntries,
  runningBalances, entriesInPeriod, ledgerStartDate, validateStartDate, lotCodeFor, nextInternalLotNo, inputToBase,
  validateReceipt, buildReceipt, priceDiffers, validateOpening, buildOpening, formatQty,
  daysBetween, monthRange, validateMaterialSettings, settingsToMaterialPatch, materialToSettingsForm, settingsChanged,
  mergeCatalogSettings, canChangeUnit, correctedIds, correctionBlocker, signedQuantityFor, validateCorrection, buildCorrection,
  lotBalancesAsOf, validateStocktake, buildStocktake, lastStocktakeDate, stocktakeReminder, ledgerAlerts,
  monthlyLedger, monthlyLedgerSheetRows, monthlyRowNote, MONTHLY_LEDGER_HEADER,
  suggestFermentationUsage, suggestBottlingUsage, suggestSemiUsage, suggestUsageFor, bottledCounts, usableLots, allocateLots, overdrawnLots, validateUsage, buildUsage, usageStatus, plansWithUsage,
  rowToConfirmation, confirmationToRow, USAGE_LINE_STATUS,
  usageBaseDate, pendingUsages, summarizePendingUsages, usageRecheckNeeded,
  shippingPlanId, isShippingPlanId, shippingUsagePlan,
  isTransferEntry, entryKindLabel, ENTRY_KIND_FILTERS, entryMatchesKind, transferDestinationOf, transferReason,
  recentTransferDestinations, validateTransfer, buildTransfer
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
assert(entriesInPeriod([...entries, { id: 'u1', materialId: 'a', entryDate: '2026-12-03', kind: 'use', quantity: -1, planId: 'p1' }], { planId: 'p1' }).map(e => e.id).join() === 'u1', '생산계획 선택 (재확인 안내에서 열 때)');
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
assert(summary.map(l => l.id).join() === 'L2,L1', '소비기한 빠른 순');
assert(summary[0].price.priceVatInclusive === 130 && summary[1].price === null, '최근 단가(대기 중이 가장 최근), 없으면 null');
assert(latestLotPrices(prices.slice(0, 2)).get('L2').id === 'p2', '저장된 단가 중 가장 최근');
const mats = materialSummaries(catalog, lots, entries);
assert(mats[0].openLotCount === 1 && mats[0].nearestExpiry === '2027-01-01' && mats[0].hasRecords, '원료 현황: 남은 로트·임박 소비기한');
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
assert(validateReceipt({ ...goodForm, expiryDate: '' }, milk).some(e => e.includes('소비기한')), '소비기한 필수');
assert(validateReceipt({ ...goodForm, expiryDate: '2026-12-01' }, milk).length === 1, '소비기한 < 입고일 불가');
const cup = { ...milk, id: 'CUP', category: 'packaging', unit: '개', packageQty: 100 };
assert(validateReceipt({ ...goodForm, expiryDate: '' }, cup).length === 0, '부자재는 소비기한 없이 입고 가능');
assert(buildReceipt({ ...goodForm, expiryDate: '' }, cup, { newId }).lot.expiryDate === null, '소비기한 없는 부자재 로트는 null');
assert(lotToRow({ expiryDate: '' }).expiry_date === null, '빈 소비기한은 DB 에 null');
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
assert(validateOpening([{ ...rows[0], expiryDate: '', qty: '0' }], milk, { startDate: '2026-12-01' }).length === 2, '줄마다 소비기한·수량 검사');
assert(validateOpening(rows, milk, { startDate: '2026-12-05', entries }).length === 1, '시작일과 다른 날 불가');
assert(validateOpening([{ ...rows[0], expiryDate: '' }], cup, { startDate: '2026-12-01' }).length === 0, '부자재 기초 재고는 소비기한 선택');
assert(buildOpening([{ ...rows[0], expiryDate: '' }], cup, { startDate: '2026-12-01', newId })[0].lot.expiryDate === null, '부자재 기초 재고 로트 소비기한 null');
assert(usableLots('CUP', [
  { id: 'N', materialId: 'CUP', status: 'accepted', expiryDate: null, receivedDate: '2026-11-01', lotNo: 'A' },
  { id: 'E', materialId: 'CUP', status: 'accepted', expiryDate: '2027-01-01', receivedDate: '2026-12-01', lotNo: 'B' }
], [], '2026-12-31').map(l => l.id).join() === 'E,N', '소비기한 없는 로트는 맨 뒤');
const opening = buildOpening(rows, milk, { startDate: '2026-12-01', newId, userId: 'u1' });
assert(opening.length === 3 && opening.every(o => o.lot.isOpening && o.lot.receivedDate === '2026-12-01' && o.lot.status === 'accepted'), '기초 재고 로트');
assert(opening.map(o => o.lot.lotNo).join() === 'MILK-20261201-01,K-1,MILK-20261201-02', '내부 번호는 줄마다 이어서');
assert(opening[0].entry.kind === 'opening' && opening[0].entry.quantity === 25000 && opening[1].entry.quantity === 300, '기초 재고 기록');
assert(opening.every(o => o.lot.inspectionAppearance === null && o.lot.inspectedBy === null), '기초 재고는 검사 칸 비움');

console.log('\n[표시]');
assert(formatQty(1234.5, 'kg') === '1,234.5 g' && LEDGER_KIND_LABELS.reject === '부적합·반품', '수량 표시·구분 이름');

// --- PR D -------------------------------------------------------------------
let seqD = 0;
const nid = () => `t${++seqD}`;

console.log('\n[날짜]');
assert(daysBetween('2026-11-29', '2026-12-06') === 7 && daysBetween('2026-12-06', '2026-11-29') === -7, '날짜 차이');
assert(daysBetween('', '2026-12-01') === null, '잘못된 날짜는 null');
assert(monthRange('2026-02').to === '2026-02-28' && monthRange('2028-02').to === '2028-02-29' && monthRange('2026-12').from === '2026-12-01', '월 범위');
assert(monthRange('2026-13') === null && monthRange('') === null, '잘못된 월');

console.log('\n[원료 설정]');
const catA = { id: 'a', name: '우유', materialCode: 'MILK' };
const catB = { id: 'b', name: '설탕', materialCode: '' };
assert(validateMaterialSettings({ materialCode: ' sugar ', safetyStock: '1000', expiryAlertDays: '7' }, catB, [catA, catB]).length === 0, '올바른 설정 (소문자 코드도 됨)');
assert(validateMaterialSettings({ materialCode: 'milk' }, catB, [catA, catB]).some(e => e.includes('우유')), '원료코드 중복 (대소문자 무시)');
assert(validateMaterialSettings({ materialCode: 'MILK' }, catA, [catA, catB]).length === 0, '자기 코드는 중복 아님');
assert(validateMaterialSettings({ materialCode: 'MI-LK' }, catB, []).length === 1, '하이픈 불가');
assert(validateMaterialSettings({ safetyStock: '-1', expiryAlertDays: '1.5' }, catB, []).length === 2, '안전 재고 음수·일수 소수 불가');
assert(validateMaterialSettings({ safetyStock: '', expiryAlertDays: '' }, catB, []).length === 0, '빈칸은 기본값');
const patch = settingsToMaterialPatch({ ledgerExcluded: true, isInactive: false, safetyStock: '', expiryAlertDays: '', materialCode: ' ab1 ' });
assert(patch.ledgerExcluded === true && patch.safetyStock === null && patch.expiryAlertDays === 7 && patch.materialCode === 'AB1', '설정 → 저장 값');
const formOf = materialToSettingsForm({ safetyStock: 500, expiryAlertDays: 3, materialCode: 'X' });
assert(formOf.safetyStock === '500' && formOf.expiryAlertDays === '3' && formOf.ledgerExcluded === false, '저장 값 → 입력');
assert(!settingsChanged(formOf, { safetyStock: 500, expiryAlertDays: 3, materialCode: 'X' }) && settingsChanged({ ...formOf, isInactive: true }, { safetyStock: 500, expiryAlertDays: 3, materialCode: 'X' }), '바뀜 판단');
const mergedCat = mergeCatalogSettings(
  [{ id: 'a', name: '우유', ledgerExcluded: false, safetyStock: null }, { id: 'z', name: 'Z', ledgerExcluded: false }],
  [{ id: 'a', name: '우유(새)', ledgerExcluded: true, safetyStock: 100 }, { id: 'z', name: 'Z' }]
);
assert(mergedCat[0].ledgerExcluded === true && mergedCat[0].safetyStock === 100 && mergedCat[0].name === '우유(새)', '단가표 설정을 목록에 덮어 보임');
assert(mergedCat[1].ledgerExcluded === false, '단가표에 칸이 없으면 목록 값 유지');
assert(mergeCatalogSettings([catA], []) .length === 1, '단가표가 없으면 그대로');
assert(canChangeUnit('g', 'kg', true) && !canChangeUnit('g', 'ml', true) && !canChangeUnit('개', 'g', true) && canChangeUnit('g', 'ml', false), '단위 계열 변경 차단');

console.log('\n[정정]');
const useEntry = { id: 'u1', materialId: 'milk', lotId: 'L1', entryDate: '2026-12-03', kind: 'use', quantity: -500, source: 'manual' };
const recEntry = { id: 'r1', materialId: 'milk', lotId: 'L1', entryDate: '2026-12-02', kind: 'receipt', quantity: 1000 };
const corr = { id: 'c1', materialId: 'milk', lotId: 'L1', entryDate: '2026-12-03', kind: 'correction', quantity: 500, correctsId: 'u1' };
assert(correctionBlocker(useEntry, [useEntry]) === null, '사용 기록 정정 가능');
assert(correctionBlocker(useEntry, [useEntry, corr]) !== null, '이미 정정된 기록은 불가');
assert(correctionBlocker(corr, [corr]) !== null, '정정 기록은 다시 정정 불가');
assert(correctionBlocker({ ...recEntry, kind: 'reject', quantity: 0 }, []) !== null, '부적합 기록 불가');
assert(correctionBlocker({ ...recEntry, pending: true }, []) !== null, '전송 대기 기록 불가');
assert(correctedIds([useEntry, corr]).has('u1'), '정정된 id');
assert(signedQuantityFor('use', 300) === -300 && signedQuantityFor('receipt', 300) === 300 && signedQuantityFor('adjust', -5) === -5, '바른 수량 부호');
assert(validateCorrection(useEntry, { reason: '' }, { entries: [useEntry] }).length === 1, '사유 필수');
assert(validateCorrection(useEntry, { reason: '오기', replaceQty: '' }, { entries: [useEntry] }).length === 0, '취소만');
assert(validateCorrection(useEntry, { reason: '오기', replaceQty: '500' }, { entries: [useEntry] }).length === 1, '같은 수량이면 오류');
assert(validateCorrection(useEntry, { reason: '오기', replaceQty: '0' }, { entries: [useEntry] }).length === 1, '0 불가');
assert(validateCorrection(useEntry, { reason: '오기', replaceQty: '300' }, { entries: [useEntry], material: { ledgerExcluded: true } }).length === 1, '관리 제외 원료는 취소만');
const built = buildCorrection(useEntry, { reason: ' 오기 ', replaceQty: '300' }, { newId: nid, userId: 'me' });
assert(built.length === 2 && built[0].kind === 'correction' && built[0].quantity === 500 && built[0].correctsId === 'u1' && built[0].lotId === 'L1', '정정 기록은 원래 수량을 정확히 취소');
assert(built[0].reason === '오기' && built[0].entryDate === '2026-12-03' && built[0].createdBy === 'me', '정정 사유·일자·작성자');
assert(built[1].kind === 'use' && built[1].quantity === -300 && built[1].reason === '정정: 오기' && !built[1].correctsId, '새 기록');
assert(lotBalances([recEntry, useEntry, ...built]).get('L1') === 700, '정정 후 잔량 = 1000 - 300');
assert(buildCorrection(recEntry, { reason: 'x' }, { newId: nid }).length === 1, '바른 수량이 없으면 취소만');
const rowC = entryToRow(built[0]);
assert(rowC.corrects_id === 'u1' && rowC.kind === 'correction', '정정 기록 → DB 행');

console.log('\n[실사]');
const stLots = [
  { id: 'L1', materialId: 'milk', lotNo: 'A', status: 'accepted' },
  { id: 'L2', materialId: 'milk', lotNo: 'B', status: 'accepted' }
];
const stEntries = [
  { id: 'o1', materialId: 'milk', lotId: 'L1', entryDate: '2026-12-01', kind: 'opening', quantity: 1000 },
  { id: 'o2', materialId: 'milk', lotId: 'L2', entryDate: '2026-12-01', kind: 'opening', quantity: 400 },
  { id: 'x1', materialId: 'milk', lotId: 'L1', entryDate: '2026-12-10', kind: 'use', quantity: -200 }
];
assert(lotBalancesAsOf(stEntries, '2026-12-05').get('L1') === 1000 && lotBalancesAsOf(stEntries, '2026-12-10').get('L1') === 800, '그날까지 잔량');
const stForm = { date: '2026-12-10', reason: '월간 실사', counts: { L1: '780', L2: '400' } };
assert(validateStocktake(stForm, { startDate: '2026-12-01', today: '2026-12-10' }).length === 0, '올바른 실사');
assert(validateStocktake({ ...stForm, counts: { L1: '' } }, { startDate: '2026-12-01', today: '2026-12-10' }).length === 1, '한 로트 이상');
assert(validateStocktake({ ...stForm, reason: '', date: '2026-11-30' }, { startDate: '2026-12-01', today: '2026-12-10' }).length === 2, '사유·시작일 검사');
assert(validateStocktake(stForm, { startDate: null }).length === 1, '기초 재고 없으면 불가');
assert(validateStocktake({ ...stForm, counts: { L1: '-1' } }, { startDate: '2026-12-01' }).length === 1, '음수 불가');
const st = buildStocktake(stForm, stLots, stEntries, { newId: nid, userId: 'me' });
assert(st.length === 2 && st[0].book === 800 && st[0].diff === -20 && st[0].entry.quantity === -20 && st[0].entry.kind === 'adjust', '차이만큼 조정');
assert(st[1].diff === 0 && st[1].entry.quantity === 0, '차이가 없어도 0으로 남김');
assert(st[0].entry.reason === '월간 실사' && st[0].entry.entryDate === '2026-12-10', '실사 사유·일자');
assert(buildStocktake({ ...stForm, date: '2026-12-05' }, stLots, stEntries, { newId: nid })[0].diff === -220, '실사일 기준 장부');

console.log('\n[실사 알림]');
assert(stocktakeReminder([], '2026-12-31').due === false, '기초 재고 전에는 알림 없음');
assert(stocktakeReminder(stEntries, '2026-12-30').due === false && stocktakeReminder(stEntries, '2026-12-31').due === true, '시작일부터 30일');
const withSt = [...stEntries, st[1].entry];
assert(lastStocktakeDate(withSt) === '2026-12-10', '마지막 실사일');
assert(stocktakeReminder(withSt, '2027-01-08').due === false && stocktakeReminder(withSt, '2027-01-09').due === true, '마지막 실사부터 30일');

console.log('\n[알림]');
const alMaterials = [
  { id: 'milk', name: '우유', safetyStock: 2000, expiryAlertDays: 7 },
  { id: 'sugar', name: '설탕', safetyStock: 100, expiryAlertDays: 3 },
  { id: 'none', name: '기록 없음', safetyStock: 50, expiryAlertDays: 7 }
];
const alLots = [
  { id: 'L1', materialId: 'milk', lotNo: 'A', expiryDate: '2026-12-08', status: 'accepted' },
  { id: 'L2', materialId: 'milk', lotNo: 'B', expiryDate: '2026-11-30', status: 'accepted' },
  { id: 'L3', materialId: 'sugar', lotNo: 'S', expiryDate: '2026-12-05', status: 'accepted' },
  { id: 'L4', materialId: 'sugar', lotNo: 'R', expiryDate: '2026-12-02', status: 'rejected' },
  { id: 'L5', materialId: 'milk', lotNo: 'C', expiryDate: '2026-12-02', status: 'accepted' }
];
const alEntries = [
  { id: 'e1', materialId: 'milk', lotId: 'L1', entryDate: '2026-11-25', kind: 'opening', quantity: 1000 },
  { id: 'e2', materialId: 'milk', lotId: 'L2', entryDate: '2026-11-25', kind: 'opening', quantity: 300 },
  { id: 'e3', materialId: 'sugar', lotId: 'L3', entryDate: '2026-11-25', kind: 'opening', quantity: 500 },
  { id: 'e4', materialId: 'sugar', lotId: 'L4', entryDate: '2026-11-26', kind: 'reject', quantity: 0 },
  { id: 'e5', materialId: 'milk', lotId: 'L5', entryDate: '2026-11-25', kind: 'opening', quantity: 100 },
  { id: 'e6', materialId: 'milk', lotId: 'L5', entryDate: '2026-11-27', kind: 'use', quantity: -100 }
];
const al = ledgerAlerts(alMaterials, alLots, alEntries, '2026-12-01');
assert(al.lowStock.length === 1 && al.lowStock[0].material.id === 'milk' && al.lowStock[0].balance === 1300, '안전 재고 미만 (기록 없는 원료는 제외)');
assert(al.expiring.map(x => x.lot.id).join() === 'L2,L1', '임박 로트: 지난 것 먼저, 잔량 0·부적합·기간 밖 제외');
assert(al.expiring[0].expired === true && al.expiring[0].daysLeft === -1 && al.expiring[1].daysLeft === 7, '남은 일수');
assert(al.count === 3 && al.lowStockIds.has('milk') && al.expiringLotIds.has('L1') && al.expiringMaterialIds.has('milk'), '알림 수·강조용 id');
assert(ledgerAlerts(alMaterials, alLots, alEntries, '2026-12-02').expiring.some(x => x.lot.id === 'L3'), '원료별 알림 일수 (설탕 3일)');
assert(ledgerAlerts([{ ...alMaterials[0], safetyStock: null }], alLots, alEntries, '2026-11-01').count === 0, '안전 재고 없으면 알림 없음');
assert(al.overdrawn.length === 0 && al.overdrawnLotIds.size === 0, '잔량 음수 로트 없음');
const alOver = ledgerAlerts(alMaterials, alLots, [...alEntries, { id: 'e7', materialId: 'sugar', lotId: 'L3', entryDate: '2026-11-28', kind: 'use', quantity: -500.5 }], '2026-11-01');
assert(alOver.overdrawn.length === 1 && alOver.overdrawn[0].lot.id === 'L3' && alOver.overdrawn[0].balance === -0.5, '실사 필요: 잔량이 음수인 로트');
assert(alOver.overdrawnMaterialIds.has('sugar') && alOver.overdrawnLotIds.has('L3') && alOver.count === alOver.lowStock.length + alOver.expiring.length + 1, '실사 필요도 알림 수에 더함');

console.log('\n[월간 수불부]');
const mlMat = { id: 'milk', name: '우유', unit: 'kg' };
const mlLots = [{ id: 'L1', materialId: 'milk', lotNo: 'A', expiryDate: '2027-01-10', inspectedBy: 'insp' }];
const mlEntries = [
  { id: 'a', materialId: 'milk', lotId: 'L1', entryDate: '2026-11-30', kind: 'opening', quantity: 1000, createdBy: 'boss', createdAt: '1' },
  { id: 'b', materialId: 'milk', lotId: 'L1', entryDate: '2026-12-02', kind: 'receipt', quantity: 500, createdBy: 'w', createdAt: '2' },
  { id: 'c', materialId: 'milk', lotId: 'L1', entryDate: '2026-12-03', kind: 'use', quantity: -300, createdBy: 'w', createdAt: '3' },
  { id: 'd', materialId: 'milk', lotId: 'L1', entryDate: '2026-12-03', kind: 'correction', quantity: 300, correctsId: 'c', reason: '오기', createdBy: 'boss', createdAt: '4' },
  { id: 'e', materialId: 'milk', lotId: 'L1', entryDate: '2027-01-01', kind: 'use', quantity: -10, createdBy: 'w', createdAt: '5' },
  { id: 'f', materialId: 'other', lotId: 'X', entryDate: '2026-12-05', kind: 'use', quantity: -1, createdBy: 'w', createdAt: '6' }
];
const names = { boss: '대표', w: '작업자', insp: '검사자' };
const ml = monthlyLedger(mlMat, mlLots, mlEntries, '2026-12', (id) => names[id]);
assert(ml.carried === 1000 && ml.closing === 1500 && ml.rows.length === 3, '전월 이월·월말 잔량·그달 기록만');
assert(ml.rows.map(r => r.balance).join() === '1500,1200,1500', '줄마다 잔량');
assert(ml.rows[0].checker === '검사자' && ml.rows[1].checker === '작업자' && ml.rows[2].checker === '대표', '확인자: 입고는 검사자, 그 밖은 작성자');
assert(ml.rows[1].corrected === true && ml.rows[2].kindLabel === '정정' && ml.rows[0].lotNo === 'A' && ml.rows[0].expiryDate === '2027-01-10', '정정 표시·로트·소비기한');
assert(ml.totalIn === 800 && ml.totalOut === 300, '들어옴·나감 합계');
assert(monthlyLedger(mlMat, mlLots, mlEntries, 'bad') === null, '잘못된 월');
const sheet = monthlyLedgerSheetRows(ml);
assert(sheet[1].join() === MONTHLY_LEDGER_HEADER.join() && MONTHLY_LEDGER_HEADER.slice(0, 7).join() === '일자,구분,수량,잔량,로트,소비기한,확인자', '엑셀 머리글');
assert(sheet[2][1] === '전월 이월' && sheet[2][3] === 1000 && sheet.length === 2 + 1 + 3 + 1, '이월 줄과 합계 줄');
assert(sheet[4][7] === '정정됨' && sheet[5][7] === '오기' && sheet[0][0].includes('단위 g'), '비고·단위');
assert(monthlyRowNote({ corrected: true, reason: 'x' }) === '정정됨 · x', '비고 합치기');

{ // 2단계: 생산 연동 (이름이 앞 시험과 겹치지 않게 블록으로 묶는다)
console.log('\n[suggestFermentationUsage]');
const sgCatalog = [
  { id: 'm-milk', name: '우유', unit: 'L' },
  { id: 'm-cult', name: '유산균', unit: 'g' },
  { id: 'm-sugar', name: '설탕', unit: 'kg' },
  { id: 'm-stick', name: '스틱', unit: '개' },
  { id: 'm-ice', name: '아이스팩', unit: 'g', ledgerExcluded: true }
];
const sgProducts = [
  { id: 'base', name: '위시그릭', weight: 100, yield: 50, ingredients: [
    { name: '우유', ratio: 90, materialId: 'm-milk' }, { name: '유산균', ratio: 10, materialId: 'm-cult' }] },
  { id: 'fl', name: '위시크림', isFlavor: true, baseProductId: 'base', weight: 100, yield: 100, ingredients: [
    { name: '위시그릭', ratio: 70 }, { name: '설탕', ratio: 20, materialId: 'm-sugar' }, { name: '페이스트', ratio: 5, subProductId: 'semi1' },
    { name: '정제수', ratio: 2, materialId: '__free__' }, { name: '바닐라', ratio: 1 }, { name: '스틱', ratio: 1, materialId: 'm-stick' },
    { name: '아이스팩', ratio: 1, materialId: 'm-ice' }] },
  { id: 'semi1', name: '페이스트', isSubIngredient: true, ingredients: [] }
];
const sgPlan = { id: 'plan1', items: [{ productId: 'base', totalQty: 10 }, { productId: 'fl', totalQty: 10 }] };
const sg = suggestFermentationUsage(sgPlan, sgProducts, sgCatalog);
const sgQty = (id) => sg.lines.find(l => l.materialId === id)?.suggested;
// 플레인 1000 g + 맛 베이스 700 g = 베이스 1700 g → 수율 50% → 투입 3400 g (우유 90%, 유산균 10%)
assert(sgQty('m-milk') === 3060 && sgQty('m-cult') === 340, '합산 베이스 배합 (플레인 + 맛 베이스분)');
assert(sgQty('m-sugar') === 200, '맛 레시피 원재료 줄');
assert(sg.lines.length === 3, '베이스 줄·반제품·무상·개 단위·관리 제외는 제안에서 빠짐');
assert(sg.skipped.unlinked.join() === '바닐라' && sg.skipped.countUnit.join() === '스틱' && sg.skipped.excluded.join() === '아이스팩', '빠진 줄 알림');
assert(suggestFermentationUsage({ planType: 'sub_ingredient' }, sgProducts, sgCatalog) === null, '반제품 계획은 발효 제안 없음');
const sgSingle = suggestFermentationUsage({ id: 'p2', productId: 'base', totalQty: 5 }, sgProducts, sgCatalog);
assert(sgSingle.lines.find(l => l.materialId === 'm-milk').suggested === 900, '단일 품목 계획 (items 없음)');

console.log('\n[suggestBottlingUsage]');
const btCatalog = [
  { id: 'm-bottle', name: '병', unit: '개' },
  { id: 'm-cap', name: '뚜껑', unit: '개' },
  { id: 'm-label', name: '라벨', unit: '장' },
  { id: 'm-tape', name: '테이프', unit: 'g' },
  { id: 'm-ice', name: '아이스팩', unit: '개', ledgerExcluded: true }
];
const btProducts = [
  { id: 'base', name: '위시그릭', packaging: [{ materialId: 'm-bottle', qty: 1 }, { materialId: 'm-cap', qty: 1 }, { materialId: 'm-label', qty: 2 }] },
  { id: 'fl', name: '위시크림', packaging: [{ materialId: 'm-bottle', qty: 1 }, { materialId: 'm-cap', qty: 1 }, { materialId: 'm-tape', qty: 3 },
    { materialId: 'm-ice', qty: 1 }, { materialId: 'm-gone', qty: 1 }] },
  { id: 'nopack', name: '구성없음', packaging: null }
];
const btPlan = { id: 'plan1', items: [{ productId: 'base', totalQty: 10 }, { productId: 'fl', totalQty: 10 }] };
const btMulti = { type: 'bottling', planId: 'plan1', details: { isMultiItem: true,
  item1: { productId: 'base', count: 12, deduct: 2 }, item2: { productId: 'fl', count: 8 } } };
assert(bottledCounts(btPlan, btMulti).map(c => `${c.productId}:${c.count}`).join() === 'base:12,fl:8', '2종 병입 수량 (차감 전 병입 수량)');
const bt = suggestBottlingUsage(btPlan, btMulti, btProducts, btCatalog);
const btQty = (id) => bt.lines.find(l => l.materialId === id)?.suggested;
assert(btQty('m-bottle') === 20 && btQty('m-cap') === 20, '2종 동시 병입은 품목별 합산 (12 + 8)');
assert(btQty('m-label') === 24, '개 계열 단위(장)도 수량 × 구성');
assert(bt.lines.length === 3, '개 단위 아님·관리 제외·단가표에 없는 부자재는 빠짐');
assert(bt.skipped.otherUnit.join() === '테이프' && bt.skipped.excluded.join() === '아이스팩' && bt.skipped.unlinked.join() === '단가표에 없는 부자재', '빠진 부자재 알림');
const btSingle = suggestBottlingUsage({ id: 'p2', items: [{ productId: 'base' }] }, { type: 'bottling', details: { count: 5 } }, btProducts, btCatalog);
assert(btSingle.lines.find(l => l.materialId === 'm-bottle').suggested === 5, '단일 품목은 계획 첫 품목 × details.count');
const btNoPack = suggestBottlingUsage({ id: 'p3', items: [{ productId: 'nopack' }] }, { type: 'bottling', details: { productId: 'nopack', count: 5 } }, btProducts, btCatalog);
assert(btNoPack.lines.length === 0 && btNoPack.skipped.unconfigured.join() === '구성없음', '부자재 구성이 없는 제품은 알림');
assert(suggestBottlingUsage(btPlan, { ...btMulti, type: 'fermentation' }, btProducts, btCatalog) === null, '병입 리포트가 아니면 null');
assert(suggestBottlingUsage({ id: 'p4', items: [{ productId: 'missing' }] }, { type: 'bottling', details: { count: 3 } }, btProducts, btCatalog) === null, '병입 제품을 찾지 못하면 null');
assert(suggestBottlingUsage({ planType: 'sub_ingredient' }, btMulti, btProducts, btCatalog) === null, '반제품 계획은 병입 제안 없음');

console.log('\n[suggestSemiUsage]');
const smCatalog = [
  { id: 'm-straw', name: '딸기', unit: 'kg' },
  { id: 'm-sugar', name: '설탕', unit: 'g' },
  { id: 'm-pectin', name: '펙틴', unit: '개' }
];
const smProducts = [
  { id: 'yog', name: '딸기요거트', weight: 200, ingredients: [{ name: '딸기잼', ratio: 20, subProductId: 'jam' }] },
  { id: 'jam', name: '딸기잼', isSubIngredient: true, ingredients: [
    { name: '딸기', ratio: 60, materialId: 'm-straw' }, { name: '설탕', ratio: 30, materialId: 'm-sugar' },
    { name: '정제수', ratio: 5, materialId: '__free__' }, { name: '펙틴', ratio: 5, materialId: 'm-pectin' }] }
];
const smPlan = { id: 'sp1', planType: 'sub_ingredient', subProductId: 'jam', targetYogurtProductId: 'yog', targetYogurtQty: 100 };
const sm = suggestSemiUsage(smPlan, smProducts, smCatalog);
// 요거트 1개 200 g × 반제품 20% = 40 g → 100개분 4000 g (딸기 60%, 설탕 30%)
assert(sm.lines.find(l => l.materialId === 'm-straw').suggested === 2400 && sm.lines.find(l => l.materialId === 'm-sugar').suggested === 1200, '반제품 배합 계산값 (계획 총량분)');
assert(sm.lines.length === 2 && sm.skipped.countUnit.join() === '펙틴', '무상·개 단위는 빠짐');
assert(suggestSemiUsage({ ...smPlan, planType: 'yogurt' }, smProducts, smCatalog) === null, '요거트 계획은 반제품 제안 없음');
assert(suggestSemiUsage({ ...smPlan, subProductId: 'none', name: '없는반제품' }, smProducts, smCatalog) === null, '반제품을 찾지 못하면 null');
assert(JSON.stringify(suggestUsageFor('semi', { plan: smPlan, products: smProducts, catalog: smCatalog })) === JSON.stringify(sm), '출처별 입구 (반제품)');
assert(JSON.stringify(suggestUsageFor('bottling', { plan: btPlan, report: btMulti, products: btProducts, catalog: btCatalog })) === JSON.stringify(bt), '출처별 입구 (병입)');
let sfThrew = false;
try { suggestUsageFor('shipping', { plan: btPlan }); } catch { sfThrew = true; }
assert(sfThrew, '출처별 입구: 지원하지 않는 출처는 거부');

console.log('\n[usableLots · allocateLots]');
const alLots = [
  { id: 'L1', materialId: 'm1', lotNo: 'A', receivedDate: '2026-11-01', expiryDate: '2027-01-01', status: 'accepted' },
  { id: 'L2', materialId: 'm1', lotNo: 'B', receivedDate: '2026-11-02', expiryDate: '2026-12-15', status: 'accepted' },
  { id: 'L3', materialId: 'm1', lotNo: 'C', receivedDate: '2026-11-02', expiryDate: '2026-12-01', status: 'rejected' },
  { id: 'L4', materialId: 'm1', lotNo: 'D', receivedDate: '2026-12-03', expiryDate: '2026-12-10', status: 'accepted' },
  { id: 'L5', materialId: 'm2', lotNo: 'E', receivedDate: '2026-11-01', expiryDate: '2026-12-02', status: 'accepted' }
];
const alEntries = [
  { id: 'e1', lotId: 'L1', materialId: 'm1', entryDate: '2026-11-01', kind: 'receipt', quantity: 500 },
  { id: 'e2', lotId: 'L2', materialId: 'm1', entryDate: '2026-11-02', kind: 'receipt', quantity: 300 },
  { id: 'e3', lotId: 'L4', materialId: 'm1', entryDate: '2026-12-03', kind: 'receipt', quantity: 900 },
  { id: 'e4', lotId: 'L1', materialId: 'm1', entryDate: '2026-12-05', kind: 'use', quantity: -100 }
];
const usable = usableLots('m1', alLots, alEntries, '2026-12-01');
assert(usable.map(l => l.id).join() === 'L2,L1', '정상·그날까지 입고된 로트만, 소비기한 빠른 순');
assert(usable.find(l => l.id === 'L1').available === 400, '그날 뒤에 쓴 양도 넘지 않게 (min(그날 잔량, 지금 잔량))');
const a1 = allocateLots(600, usable);
assert(a1.allocations.map(a => `${a.lotId}:${a.qty}`).join() === 'L2:300,L1:300' && a1.overdraw === 0 && !a1.noLot, '소비기한 빠른 로트부터 나눠 배정');
const a2 = allocateLots(1000, usable);
assert(a2.allocations.map(a => `${a.lotId}:${a.qty}`).join() === 'L2:300,L1:700' && a2.overdraw === 300, '장부보다 많으면 막지 않고 마지막 로트에 얹음');
assert(overdrawnLots(a2.allocations, usable).map(x => `${x.lotId}:${x.over}`).join() === 'L1:300', '초과 로트 (실사 필요)');
assert(allocateLots(100, []).noLot === true, '로트 없음');
const zeroLots = usableLots('m1', alLots, [
  { id: 'z', lotId: 'L1', materialId: 'm1', entryDate: '2026-11-01', kind: 'receipt', quantity: 5 },
  { id: 'z2', lotId: 'L1', materialId: 'm1', entryDate: '2026-11-02', kind: 'use', quantity: -5 }
], '2026-12-01');
const a3 = allocateLots(50, zeroLots);
assert(a3.allocations.length === 1 && a3.allocations[0].lotId === 'L1' && a3.overdraw === 50, '잔량이 모두 0 이면 소비기한이 가장 늦은 로트에 얹음');
assert(allocateLots(0, usable).allocations.length === 0, '0 은 배정 없음');

console.log('\n[validateUsage · buildUsage]');
const uForm = {
  date: '2026-12-01',
  lines: [
    { materialId: 'm1', name: '우유', suggested: 600, status: 'used', allocations: [{ lotId: 'L2', qty: 300 }, { lotId: 'L1', qty: '250.5' }] },
    { materialId: 'm2', name: '설탕', suggested: 10, status: 'not_used', allocations: [] },
    { materialId: 'm3', name: '유산균', suggested: 5, status: 'no_lot', allocations: [] }
  ]
};
assert(validateUsage(uForm, { startDate: '2026-11-01', today: '2026-12-02' }).length === 0, '바른 입력');
assert(validateUsage(uForm, { startDate: null, today: '2026-12-02' }).some(e => e.includes('기초 재고')), '시작일 없음');
assert(validateUsage(uForm, { startDate: '2026-12-02', today: '2026-12-05' }).some(e => e.includes('시작일')), '시작일 이전');
assert(validateUsage({ ...uForm, date: '2026-12-09' }, { startDate: '2026-11-01', today: '2026-12-02' }).some(e => e.includes('오늘 이후')), '오늘 이후');
assert(validateUsage({ date: '2026-12-01', lines: [{ name: 'x', status: 'used', allocations: [{ lotId: 'L1', qty: 0 }] }] }, { startDate: '2026-11-01' }).some(e => e.includes('안 씀')), '썼다면서 0');
assert(validateUsage({ date: '2026-12-01', lines: [{ name: 'x', status: 'used', allocations: [{ lotId: 'L1', qty: '' }] }] }, { startDate: '2026-11-01' }).some(e => e.includes('0 이상')), '빈 로트 수량');
assert(validateUsage({ date: '2026-12-01', lines: [] }, { startDate: '2026-11-01' }).some(e => e.includes('확정할 원료')), '줄 없음');
assert(validateUsage({ date: '2026-12-01', lines: [] }, { startDate: '2026-11-01', today: '2026-12-02', allowEmpty: true }).length === 0, '관리 원료 없음으로 확정 (allowEmpty)');
assert(validateUsage({ date: '2026-10-01', lines: [] }, { startDate: '2026-11-01', allowEmpty: true }).some(e => e.includes('시작일')), '줄이 없어도 일자 검사');
assert(buildUsage({ date: '2026-12-01', lines: [] }, { planId: 'p', source: 'semi', newId: () => 'e', userId: 'u' }).confirmation.lines.length === 0, '줄 없는 확정 기록');
assert(usageStatus('p', 'semi', [{ id: 'e', planId: 'p', source: 'semi', lines: [] }]).state === 'done', '줄 없는 확정은 확정됨');
let uSeq = 0;
const built = buildUsage(uForm, { planId: 'plan1', source: 'fermentation', sourceId: 'rep-1', newId: () => `id${++uSeq}`, userId: 'u1' });
assert(built.entries.length === 2 && built.entries.every(e => e.kind === 'use' && e.quantity < 0 && e.planId === 'plan1' && e.source === 'fermentation' && e.sourceId === 'rep-1' && e.entryDate === '2026-12-01'), '사용 기록: 로트마다 음수, 출처·계획');
assert(built.entries[1].quantity === -250.5, '문자열 수량도 숫자로');
assert(built.confirmation.lines.map(l => `${l.status}:${l.quantity}`).join() === 'used:550.5,not_used:0,no_lot:0', '확정 기록 줄');
assert(built.confirmation.planId === 'plan1' && built.confirmation.usageDate === '2026-12-01' && built.confirmation.createdBy === 'u1', '확정 기록 머리');

console.log('\n[usageStatus · plansWithUsage]');
const c1 = { ...built.confirmation, createdAt: '2026-12-01T10:00:00Z' };
assert(usageStatus('plan1', 'fermentation', []).state === 'none', '확정 없음');
const st1 = usageStatus('plan1', 'fermentation', [c1]);
assert(st1.state === 'partial' && st1.pendingMaterialIds.join() === 'm3', '로트 없는 줄이 있으면 일부 미확정');
const c2 = { id: 'c2', planId: 'plan1', source: 'fermentation', usageDate: '2026-12-03', lines: [{ materialId: 'm3', quantity: 5, status: 'used' }] };
const st2 = usageStatus('plan1', 'fermentation', [c2, c1]);
assert(st2.state === 'done' && st2.lineByMaterial.get('m3').quantity === 5, '나중 확정(대기 중 포함)이 그 원료의 상태');
assert(usageStatus('plan1', 'bottling', [c1]).state === 'none', '출처별로 따로');
assert([...plansWithUsage([c1], [{ planId: 'plan9' }, { planId: null }])].sort().join() === 'plan1,plan9', '확정·사용 기록이 있는 계획');

console.log('\n[pendingUsages · usageRecheckNeeded]');
{
  const pPlans = [
    { id: 'y1', planType: 'yogurt', startDate: '2026-12-01', bottlingDate: '2026-12-03', items: [{ productId: 'P1' }] },
    { id: 'y0', planType: 'yogurt', startDate: '2026-11-20', bottlingDate: '2026-11-22' },
    { id: 'yb', planType: 'yogurt', startDate: '2026-11-28', bottlingDate: '2026-12-02' },
    { id: 's1', planType: 'sub_ingredient', startDate: '2026-12-02' },
    { id: 's2', planType: 'sub_ingredient', startDate: '2026-12-09' },
    { id: 's0', planType: 'sub_ingredient', startDate: '2026-11-10' }
  ];
  const pReports = [
    { id: 'r1', type: 'fermentation', planId: 'y1', createdAt: '2026-12-01T01:00:00Z' },
    { id: 'r1b', type: 'fermentation', planId: 'y1', createdAt: '2026-12-01T05:00:00Z' },
    { id: 'r2', type: 'bottling', planId: 'y1', createdAt: '2026-12-03T01:00:00Z' },
    { id: 'r3', type: 'fermentation', planId: 'y0', createdAt: '2026-11-20T01:00:00Z' },
    { id: 'r4', type: 'whey_separation', planId: 'y1' },
    { id: 'r5', type: 'fermentation', planId: 'gone' },
    { id: 'r6', type: 'fermentation', planId: 's1' },
    { id: 'r7', type: 'fermentation', planId: 'yb', createdAt: '2026-11-28T01:00:00Z' },
    { id: 'r8', type: 'bottling', planId: 'yb', createdAt: '2026-12-02T01:00:00Z' }
  ];
  const base = { plans: pPlans, reports: pReports, startDate: '2026-11-25', today: '2026-12-05' };
  assert(usageBaseDate('bottling', pPlans[0]) === '2026-12-03' && usageBaseDate('fermentation', pPlans[0]) === '2026-12-01' && usageBaseDate('bottling', { startDate: 'x' }) === 'x', '출처별 기준일');
  assert(pendingUsages({ ...base, startDate: null }).length === 0, '시작일이 없으면 미확정 없음');
  const pend = pendingUsages(base);
  assert(pend.map(p => p.key).join() === 'y1:bottling,s1:semi,yb:bottling,y1:fermentation,yb:fermentation',
    '미확정: 시작일 이전·미래 반제품·지운 계획·반제품 계획의 리포트·다른 종류 리포트 제외, 기준일 최근 순');
  assert(pend.find(p => p.key === 'y1:fermentation').reportId === 'r1b', '같은 계획의 리포트가 여러 개면 1건, 가장 나중 리포트');
  assert(pend.find(p => p.key === 's1:semi').reportId === null && pend.every(p => p.state === 'none'), '반제품은 리포트 없음');
  const conf = [
    { id: 'c1', planId: 'y1', source: 'fermentation', lines: [{ materialId: 'm1', status: 'used', quantity: 1 }] },
    { id: 'c2', planId: 'y1', source: 'bottling', lines: [{ materialId: 'b1', status: 'no_lot', quantity: 0 }] },
    { id: 'c3', planId: 's1', source: 'semi', lines: [] }
  ];
  const pend2 = pendingUsages({ ...base, confirmations: conf });
  assert(pend2.map(p => `${p.key}=${p.state}`).join() === 'y1:bottling=partial,yb:bottling=none,yb:fermentation=none', '확정된 것은 빠지고 로트 없는 줄이 남으면 일부 미확정');
  assert(pendingUsages({ ...base, today: '2026-12-01' }).every(p => p.key !== 's1:semi'), '시작일 전 반제품은 아직 아님');
  const sum = summarizePendingUsages(pend2);
  assert(sum.count === 3 && sum.bySource.bottling === 2 && sum.bySource.fermentation === 1 && sum.bySource.semi === 0 && sum.stateByKey.get('y1:bottling') === 'partial', '출처별 수와 상태');

  // 출고표 (3단계 PR I)
  assert(shippingPlanId('2026-12-01') === 'shipping:2026-12-01' && isShippingPlanId('shipping:2026-12-01') && !isShippingPlanId('y1'), '출고표 계획 id');
  assert(JSON.stringify(shippingUsagePlan({ date: '2026-12-01', title: '12/1 출고표' })) === JSON.stringify({ id: 'shipping:2026-12-01', name: '12/1 출고표', startDate: '2026-12-01', planType: 'shipping' }), '출고표 → 계획 모양');
  assert(shippingUsagePlan({ date: '2026-12-01' }).name === '2026-12-01 출고표' && shippingUsagePlan({}) === null, '제목 없으면 날짜, 날짜 없으면 null');
  const charts = [{ date: '2026-12-04' }, { date: '2026-11-20' }, { date: '2026-12-09' }, { date: '2026-12-02' }];
  assert(pendingUsages({ ...base, confirmations: conf }).every(p => p.source !== 'shipping'), '출고표를 넘기지 않으면 출고표 미확정 없음');
  const pend3 = pendingUsages({ ...base, confirmations: [...conf, { id: 'c4', planId: 'shipping:2026-12-02', source: 'shipping', lines: [] }], shippingCharts: charts });
  const ship = pend3.filter(p => p.source === 'shipping');
  assert(ship.map(p => p.key).join() === 'shipping:2026-12-04:shipping', '출고표: 시작일 이전·미래·확정된 날짜 제외');
  assert(ship[0].chartDate === '2026-12-04' && ship[0].date === '2026-12-04' && ship[0].reportId === null, '출고표 미확정의 날짜');
  assert(pend3[0].key === 'shipping:2026-12-04:shipping', '다른 출처와 함께 기준일 최근 순');
  assert(summarizePendingUsages(pend3).bySource.shipping === 1, '출처별 수에 출고표');
  const partialShip = pendingUsages({ ...base, shippingCharts: [{ date: '2026-12-04' }], confirmations: [{ id: 'c5', planId: 'shipping:2026-12-04', source: 'shipping', lines: [{ materialId: 'box', status: 'no_lot', quantity: 0 }] }] });
  assert(partialShip.find(p => p.source === 'shipping')?.state === 'partial', '로트 없는 포장재가 남으면 일부 미확정');

  const bRep = { id: 'r2', type: 'bottling', planId: 'y1', details: { count: 100, productId: 'P1', remainsG: 30 } };
  const ctx = { plans: pPlans, confirmations: conf };
  assert(usageRecheckNeeded(bRep, { ...bRep, details: { ...bRep.details, count: 98 } }, ctx) === true, '병입 수량이 바뀌면 재확인');
  assert(usageRecheckNeeded(bRep, { ...bRep, details: { ...bRep.details, remainsG: 10 } }, ctx) === false, '사용량과 상관없는 값만 바뀌면 안내 안 함');
  assert(usageRecheckNeeded(bRep, { ...bRep, details: { ...bRep.details, count: 98 } }, { plans: pPlans, confirmations: [] }) === false, '확정 전이면 안내 안 함');
  const mRep = { id: 'r9', type: 'bottling', planId: 'y1', details: { isMultiItem: true, item1: { productId: 'P1', count: 50 }, item2: { productId: 'P2', count: 40 } } };
  assert(usageRecheckNeeded(mRep, { ...mRep, details: { ...mRep.details, item2: { productId: 'P2', count: 41 } } }, ctx) === true, '2종 병입 품목별 수량');
  const fRep = { id: 'r1', type: 'fermentation', planId: 'y1', details: { coolingTemp: 40 } };
  assert(usageRecheckNeeded(fRep, { ...fRep, details: { coolingTemp: 41 } }, ctx) === false, '발효: 온도만 고치면 안내 안 함');
  assert(usageRecheckNeeded(fRep, { ...fRep, planId: 'yb' }, ctx) === true, '발효: 확정된 계획에서 다른 계획으로 바꾸면 재확인');
  assert(usageRecheckNeeded({ ...fRep, type: 'sensory' }, { ...fRep, type: 'sensory', planId: 'yb' }, ctx) === false, '사용량과 상관없는 리포트');
}

console.log('\n[confirmation 행 변환]');
const cRow = confirmationToRow(built.confirmation);
assert(cRow.plan_id === 'plan1' && cRow.usage_date === '2026-12-01' && cRow.lines[0].material_id === 'm1' && cRow.created_by === 'u1', '화면 → DB 행');
const back = rowToConfirmation({ ...cRow, created_at: 't' });
assert(back.lines[0].materialId === 'm1' && back.lines[0].quantity === 550.5 && back.lines[2].status === USAGE_LINE_STATUS.noLot && back.createdAt === 't', 'DB 행 → 화면');
assert(rowToConfirmation({ id: 'x', lines: null }).lines.length === 0, '줄 없는 행');
}

{
console.log('\n[반출]');
const milk = { id: 'skim', name: '탈지분유', unit: 'kg', packageQty: 25 };
let n = 0;
const ids = () => `T${++n}`;
const tLots = [
  { id: 'L1', materialId: 'skim', status: 'accepted', receivedDate: '2026-11-01', expiryDate: '2027-03-01', lotNo: 'A' },
  { id: 'L2', materialId: 'skim', status: 'accepted', receivedDate: '2026-11-10', expiryDate: '2027-01-01', lotNo: 'B' }
];
const tEntries = [
  { id: 'o1', materialId: 'skim', lotId: 'L1', entryDate: '2026-11-01', kind: 'opening', quantity: 10000, createdAt: '1' },
  { id: 'o2', materialId: 'skim', lotId: 'L2', entryDate: '2026-11-10', kind: 'receipt', quantity: 3000, createdAt: '2' }
];
// 소비기한 빠른 L2 부터: 3000 + 1500
const { allocations } = allocateLots(4500, usableLots('skim', tLots, tEntries, '2026-12-01'));
assert(allocations.map(a => `${a.lotId}:${a.qty}`).join() === 'L2:3000,L1:1500', '기존 로트 배정(소비기한 빠른 순)을 그대로 씀');
const tForm = { date: '2026-12-01', materialId: 'skim', destination: ' 머드스콘 ', memo: '소분실', allocations };
const ctx = { startDate: '2026-11-01', today: '2026-12-01' };
assert(validateTransfer(tForm, milk, ctx).length === 0, '바른 반출 입력');
assert(validateTransfer({ ...tForm, destination: '  ' }, milk, ctx).some(e => e.includes('반출처')), '반출처 필수');
assert(validateTransfer(tForm, milk, { ...ctx, startDate: null }).some(e => e.includes('시작일')), '기초 재고 없으면 막음');
assert(validateTransfer({ ...tForm, date: '2026-10-31' }, milk, ctx).some(e => e.includes('시작일')), '시작일 이전 막음');
assert(validateTransfer({ ...tForm, date: '2026-12-02' }, milk, ctx).some(e => e.includes('오늘 이후')), '미래 날짜 막음');
assert(validateTransfer({ ...tForm, allocations: [{ lotId: 'L1', qty: 0 }] }, milk, ctx).some(e => e.includes('0보다')), '반출량 0 막음');
assert(validateTransfer({ ...tForm, allocations: [{ lotId: 'L1', qty: -1 }] }, milk, ctx).some(e => e.includes('0 이상')), '음수 막음');
assert(validateTransfer({ ...tForm, allocations: [] }, milk, ctx).some(e => e.includes('로트가 없습니다')), '뺄 로트 없음');
assert(validateTransfer(tForm, null, ctx).some(e => e.includes('원료')), '원료 필수');

const built = buildTransfer({ ...tForm, allocations: [...allocations, { lotId: 'L3', qty: 0 }] }, milk, { newId: ids, userId: 'u1' });
assert(built.length === 2, '0 인 로트는 기록하지 않음');
assert(built.every(e => e.kind === 'use' && e.source === 'transfer' && e.planId === null && e.createdBy === 'u1' && e.entryDate === '2026-12-01'), '사용 기록 + 출처 반출, 생산계획 없음');
assert(built[0].quantity === -3000 && built[1].quantity === -1500, '나감은 음수');
assert(built[0].reason === '머드스콘 · 소분실', '사유 = 반출처 · 메모');
assert(transferReason('머드스콘', '') === '머드스콘', '메모 없으면 반출처만');
assert(entryToRow(built[0]).source === 'transfer', 'DB 행에 출처 반출');

console.log('\n[반출 표시·거르기]');
const prodUse = { id: 'p', kind: 'use', source: 'fermentation', quantity: -1 };
assert(isTransferEntry(built[0]) && !isTransferEntry(prodUse), '반출 기록 구분');
assert(entryKindLabel(built[0]) === '반출' && entryKindLabel(prodUse) === '사용' && entryKindLabel({ kind: 'adjust' }) === '실사 조정', '구분 이름');
assert(entryMatchesKind(built[0], 'transfer') && !entryMatchesKind(prodUse, 'transfer'), '반출만 거르기');
assert(entryMatchesKind(prodUse, 'use') && !entryMatchesKind(built[0], 'use'), '"사용"에는 반출을 넣지 않음');
assert(entryMatchesKind(built[0], '') && ENTRY_KIND_FILTERS.some(f => f.value === 'transfer' && f.label === '반출'), '전체 · 반출 항목');
assert(Object.entries(LEDGER_KIND_LABELS).every(([k, l]) => ENTRY_KIND_FILTERS.some(f => f.value === k && f.label === l)), '거르기 항목이 모든 구분을 포함');
assert(lastStocktakeDate([...tEntries, ...built]) === null, '반출은 실사로 세지 않음 (월 1회 실사 알림 유지)');

const withT = [...tEntries, ...built.map((e, i) => ({ ...e, createdAt: `3${i}` }))];
const rep = monthlyLedger(milk, tLots, withT, '2026-12', (id) => id);
assert(rep.rows.every(r => r.kindLabel === '반출') && rep.totalOut === 4500 && rep.closing === 8500, '월간 수불부에 반출로 나오고 나감에 합산');
assert(recentTransferDestinations([...withT, { ...built[0], id: 'z', reason: '다른 곳', createdAt: '9' }, prodUse]).join() === '다른 곳,머드스콘', '전에 쓴 반출처 (최근 순, 중복 없음)');

const fix = buildCorrection({ ...built[0], createdAt: '30' }, { reason: '저울 오차', replaceQty: '2800' }, { newId: ids, userId: 'u2' });
assert(fix[1].kind === 'use' && fix[1].source === 'transfer' && fix[1].quantity === -2800, '반출 정정 → 바른 반출 기록');
assert(fix[1].reason === '머드스콘 · 정정: 저울 오차' && transferDestinationOf(fix[1]) === '머드스콘', '정정해도 반출처 유지');
assert(buildCorrection(prodUse, { reason: 'x', replaceQty: '2' }, { newId: ids })[1].reason === '정정: x', '생산 사용 정정 사유는 그대로');

const phase = readFileSync(fileURLToPath(new URL('../../supabase_material_ledger_transfer_migration.sql', import.meta.url)), 'utf8');
assert(/source IN \([^)]*'transfer'/.test(phase), '마이그레이션이 출처 transfer 를 허용');
}
if (totalFailed > 0) {
  console.error(`\n💥 FAILED: ${totalFailed}, Passed: ${totalPassed}`);
  process.exit(1);
}
console.log(`\n🎉 ALL TESTS PASSED! Total: ${totalPassed}, Failed: ${totalFailed}`);
