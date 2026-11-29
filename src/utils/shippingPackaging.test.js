import {
  parseOrderType, orderNameKey, yogurtsPerUnitOf, orderYogurtCount, unmappedOrderNames, rowToMapping, mappingToRow,
  packableMaterials, usableBoxes, pickBoxes, boxPreview, validateBoxRule, buildBoxRule, boxRuleToForm,
  rowToBoxRule, boxRuleToRow, applyPendingBoxRules, suggestShippingUsage,
  applyPendingMappings, validateMappings, buildMappings,
  shippingResaveChangedIds, liveUsageEntries, shippingResaveChanges, validateResave, buildResaveCorrection, RESAVE_REASON
} from './shippingPackaging.js';
import { usageStatus, lotBalances } from './materialLedger.js';
import { parseRawOrderRows } from './orderParser.js';

let totalPassed = 0;
let totalFailed = 0;
const assert = (cond, msg) => {
  if (cond) { totalPassed++; console.log(`  ✅ ${msg}`); }
  else { totalFailed++; console.error(`  ❌ ${msg}`); }
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const catalog = [
  { id: 'box-s', name: '박스 S', unit: '개', ledgerExcluded: false },
  { id: 'box-m', name: '박스 M', unit: '개', ledgerExcluded: false },
  { id: 'box-l', name: '박스 L', unit: '개', ledgerExcluded: false },
  { id: 'pad', name: '완충재', unit: '장', ledgerExcluded: false },
  { id: 'ice', name: '아이스팩', unit: '개', ledgerExcluded: true },
  { id: 'tape', name: '테이프', unit: 'g', ledgerExcluded: false },
  { id: 'milk', name: '원유', unit: 'kg', ledgerExcluded: false }
];
const rules = [
  { id: 'r-l', materialId: 'box-l', capacity: 8, extras: [], isActive: true },
  { id: 'r-s', materialId: 'box-s', capacity: 2, extras: [{ materialId: 'pad', qty: 1 }], isActive: true },
  { id: 'r-m', materialId: 'box-m', capacity: 4, extras: [{ materialId: 'pad', qty: 2 }], isActive: true }
];
const { boxes } = usableBoxes(rules, catalog);
const pickNames = (count) => (pickBoxes(count, boxes) || []).map(p => `${p.box.materialId}x${p.n}`).join('+');

console.log('\n[parseOrderType]');
assert(same(parseOrderType('위시그릭 019 [1개]'), [{ name: '위시그릭 019', qty: 1 }]), '상품 1개');
assert(same(parseOrderType('위시그릭 019 [1개], 위시크림 블랙카카오밀키웨이 [2개]'),
  [{ name: '위시그릭 019', qty: 1 }, { name: '위시크림 블랙카카오밀키웨이', qty: 2 }]), '여러 상품');
assert(same(parseOrderType('선물세트, 대 [1개], WYSH 이벤트 [12개]'),
  [{ name: '선물세트, 대', qty: 1 }, { name: 'WYSH 이벤트', qty: 12 }]), '상품명 안의 쉼표');
assert(parseOrderType('').length === 0 && parseOrderType(null).length === 0, '빈 값은 []');
assert(parseOrderType('위시그릭 019').length === 0, '[n개] 가 없으면 []');
assert(parseOrderType('위시그릭 019 [1개], 끝이 이상함').length === 0, '뒤가 모양이 다르면 []');
{
  const parsed = parseRawOrderRows([
    ['주문번호', '상품명', '수량'],
    ['A1', '위시크림 블랙카카오밀키웨이 330g', 2],
    ['A1', '위시그릭 019', 1],
    ['A2', 'WYSH 이벤트', 1]
  ]);
  const back = parsed.results.map(r => parseOrderType(r.orderType));
  assert(back.every(items => items.length > 0), 'orderParser 가 만든 구성 문자열을 모두 읽는다');
  assert(back.some(items => same(items, [{ name: '위시그릭 019', qty: 1 }, { name: '위시크림 블랙카카오밀키웨이', qty: 2 }])), '정리된 이름·수량 그대로');
}

console.log('\n[상품명 연결표]');
const mappings = [
  { orderName: '위시그릭 019', productId: 'p-greek', yogurtsPerUnit: 1 },
  { orderName: 'WYSH 이벤트', productId: null, yogurtsPerUnit: 3 },
  { orderName: '스푼', productId: null, yogurtsPerUnit: 0 }
];
assert(orderNameKey('  위시그릭 019 ') === '위시그릭 019', '키는 앞뒤 공백을 뺀다');
assert(yogurtsPerUnitOf(null) === 1 && yogurtsPerUnitOf({ yogurtsPerUnit: 'x' }) === 1 && yogurtsPerUnitOf({ yogurtsPerUnit: 0 }) === 0, '요거트 개수 기본 1, 0 허용');
{
  const r = orderYogurtCount([{ name: '위시그릭 019', qty: 2 }, { name: 'WYSH 이벤트', qty: 1 }, { name: '새 상품', qty: 1 }], mappings);
  assert(r.count === 6, '연결은 수량 × 요거트 개수, 연결 없음은 수량 그대로 (2 + 3 + 1)');
  assert(same(r.unmapped, ['새 상품']), '연결 없는 상품명을 알려 준다');
}
assert(orderYogurtCount([{ name: '스푼', qty: 3 }], mappings).count === 0, '요거트 0개로 친 상품은 세지 않는다');
assert(same(unmappedOrderNames([
  { orderType: '위시그릭 019 [1개], 새 상품 [1개]', count: 2 },
  { orderType: '새 상품 [2개], 또 다른 [1개]', count: 1 }
], mappings), ['새 상품', '또 다른']), '출고표에서 연결 없는 상품명 (중복 없이)');
{
  const row = mappingToRow({ orderName: ' WYSH 이벤트 ', productId: '', yogurtsPerUnit: 3, updatedBy: 'u1', updatedAt: 't' });
  assert(same(row, { order_name: 'WYSH 이벤트', product_id: null, yogurts_per_unit: 3, updated_by: 'u1', updated_at: 't' }), '연결 → DB 행');
  const back = rowToMapping({ order_name: 'WYSH 이벤트', product_id: null, yogurts_per_unit: '3', updated_by: 'u1', updated_at: 't' });
  assert(back.orderName === 'WYSH 이벤트' && back.yogurtsPerUnit === 3 && back.productId === null, 'DB 행 → 연결');
}

{
  const merged = applyPendingMappings(mappings, [{ orderName: ' WYSH 이벤트 ', yogurtsPerUnit: 4 }, { orderName: '새 상품', yogurtsPerUnit: 1 }]);
  assert(merged.length === 4 && merged[1].yogurtsPerUnit === 4 && merged[1].pending && merged[3].orderName === '새 상품', '대기 중인 연결을 덮어 보인다');
  assert(validateMappings([{ orderName: 'A', yogurtsPerUnit: '2' }, { orderName: 'B', yogurtsPerUnit: '0' }]).length === 0, '연결 입력: 0 이상 숫자');
  assert(validateMappings([{ orderName: 'A', yogurtsPerUnit: '' }, { orderName: 'B', yogurtsPerUnit: '-1' }]).length === 2, '빈 값·음수는 오류');
  const built = buildMappings([{ orderName: ' A ', productId: '', yogurtsPerUnit: '2' }], { userId: 'u1', now: 't' });
  assert(same(built, [{ orderName: 'A', productId: null, yogurtsPerUnit: 2, updatedBy: 'u1', updatedAt: 't' }]), '입력 → 연결');
}

console.log('\n[박스 규칙]');
assert(same(packableMaterials(catalog).map(m => m.id), ['box-s', 'box-m', 'box-l', 'pad']), '고를 수 있는 항목: 개 계열 + 관리 제외 아님');
assert(same(boxes.map(b => b.id), ['r-s', 'r-m', 'r-l']), '사용할 박스는 최대 개수 작은 순');
{
  const r = usableBoxes([
    ...rules,
    { id: 'r-off', materialId: 'box-s', capacity: 3, isActive: false },
    { id: 'r-ice', materialId: 'ice', capacity: 5, isActive: true },
    { id: 'r-gone', materialId: 'nope', capacity: 6, isActive: true },
    { id: 'r-zero', materialId: 'box-m', capacity: 0, isActive: true }
  ], catalog);
  assert(r.boxes.length === 3, '사용 중지·최대 개수 0·문제 있는 박스는 계산에서 뺀다');
  assert(same(r.invalid.map(x => x.problem), ['excluded', 'unlinked']), '관리 제외·단가표에 없는 박스는 invalid');
}
assert(pickNames(1) === 'box-sx1' && pickNames(2) === 'box-sx1', '2개까지 S');
assert(pickNames(3) === 'box-mx1' && pickNames(4) === 'box-mx1', '3~4개는 M (들어가는 가장 작은 박스)');
assert(pickNames(5) === 'box-lx1' && pickNames(8) === 'box-lx1', '5~8개는 L');
assert(pickNames(10) === 'box-lx1+box-sx1', '가장 큰 박스 초과: L 1 + 나머지 2개는 S');
assert(pickNames(13) === 'box-lx2','13개 = L 1 + 나머지 5개는 L (같은 박스는 합친다)');
assert(pickNames(16) === 'box-lx2', '16개 = L 2');
assert(pickNames(19) === 'box-lx2+box-mx1', '19개 = L 2 + 나머지 3개는 M');
assert(pickNames(2.5) === 'box-mx1', '소수 개수는 올림');
assert(same(pickBoxes(0, boxes), []), '0개는 박스 없음');
assert(pickBoxes(3, []) === null, '규칙이 없으면 null');
{
  const preview = boxPreview(boxes, 10);
  assert(preview.length === 10 && preview[0].boxes[0].name === '박스 S' && preview[9].boxes.length === 2, '미리보기 1~10개');
  assert(boxPreview([], 3).every(r => r.boxes === null), '규칙이 없으면 미리보기는 null');
}

console.log('\n[validateBoxRule]');
{
  const ok = { materialId: 'box-xl', capacity: '12', extras: [{ materialId: 'pad', qty: '3' }], isActive: true };
  const cat = [...catalog, { id: 'box-xl', name: '박스 XL', unit: '개' }];
  assert(validateBoxRule(ok, rules, cat).length === 0, '올바른 규칙');
  assert(validateBoxRule({ ...ok, materialId: '' }, rules, cat).some(e => e.includes('박스를 고르세요')), '박스 필수');
  assert(validateBoxRule({ ...ok, materialId: 'ice' }, rules, cat).length > 0, '관리 제외 박스는 못 고른다');
  assert(validateBoxRule({ ...ok, materialId: 'tape' }, rules, cat).length > 0, 'g 단위는 못 고른다');
  assert(validateBoxRule({ ...ok, capacity: '0' }, rules, cat).length > 0, '최대 개수 1 이상');
  assert(validateBoxRule({ ...ok, capacity: '2.5' }, rules, cat).length > 0, '최대 개수는 정수');
  assert(validateBoxRule({ ...ok, capacity: '4' }, rules, cat).some(e => e.includes('최대 4개')), '최대 개수가 겹치면 안 된다');
  assert(validateBoxRule({ ...ok, materialId: 'box-m', capacity: '5' }, rules, cat).some(e => e.includes('같은 박스')), '같은 박스 규칙 중복 불가');
  assert(validateBoxRule({ ...ok, id: 'r-m', materialId: 'box-m', capacity: '4' }, rules, cat).length === 0, '자기 자신은 겹침 검사에서 뺀다');
  assert(validateBoxRule({ ...ok, capacity: '4', isActive: false }, rules, cat).length === 0, '사용 중지 규칙은 겹쳐도 된다');
  assert(validateBoxRule({ ...ok, extras: [{ materialId: '', qty: '1' }] }, rules, cat).length > 0, '부자재 필수');
  assert(validateBoxRule({ ...ok, extras: [{ materialId: 'pad', qty: '0' }] }, rules, cat).length > 0, '부자재 개수 > 0');
  assert(validateBoxRule({ ...ok, extras: [{ materialId: 'pad', qty: '1' }, { materialId: 'pad', qty: '1' }] }, rules, cat).length > 0, '같은 부자재 두 번 불가');
  assert(validateBoxRule({ ...ok, extras: [{ materialId: 'box-xl', qty: '1' }] }, rules, cat).length > 0, '박스 자신은 부자재로 못 고른다');
  assert(validateBoxRule({ ...ok, extras: [{ materialId: 'ice', qty: '1' }] }, rules, cat).length > 0, '관리 제외 부자재는 못 고른다');
}

console.log('\n[규칙 저장 모양]');
{
  const rule = buildBoxRule({ materialId: 'box-s', capacity: '2', extras: [{ materialId: 'pad', qty: '1' }] }, { newId: () => 'new-1', userId: 'u1', now: 't' });
  assert(same(rule, { id: 'new-1', materialId: 'box-s', capacity: 2, extras: [{ materialId: 'pad', qty: 1 }], isActive: true, updatedBy: 'u1', updatedAt: 't' }), '입력 → 규칙');
  assert(buildBoxRule({ id: 'keep', materialId: 'box-s', capacity: '2', isActive: false }, { newId: () => 'x' }).id === 'keep', '고칠 때는 id 유지');
  const row = boxRuleToRow(rule);
  assert(same(row, { id: 'new-1', material_id: 'box-s', capacity: 2, extras: [{ material_id: 'pad', qty: 1 }], is_active: true, updated_by: 'u1', updated_at: 't' }), '규칙 → DB 행');
  const back = rowToBoxRule(row);
  assert(same(back, rule), 'DB 행 → 규칙 (왕복)');
  assert(same(boxRuleToForm(rule), { id: 'new-1', materialId: 'box-s', capacity: '2', extras: [{ materialId: 'pad', qty: '1' }], isActive: true }), '규칙 → 입력');
  assert(boxRuleToForm(null).isActive === true && boxRuleToForm(null).capacity === '', '새 입력 기본값');
  const merged = applyPendingBoxRules([rule, { ...rule, id: 'other' }], [{ ...rule, capacity: 3 }, { ...rule, id: 'new-2' }]);
  assert(merged.length === 3 && merged[0].capacity === 3 && merged[0].pending && merged[2].pending && !merged[1].pending, '대기 중인 규칙을 덮어 보인다');
}

console.log('\n[suggestShippingUsage]');
{
  const chart = {
    date: '2026-12-01',
    results: [
      { orderType: '위시크림 블랙카카오밀키웨이 [2개]', count: 65 },          // S 65, 완충재 65
      { orderType: '위시그릭 019 [1개], 위시크림 블랙카카오밀키웨이 [1개]', count: 23 }, // S 23, 완충재 23
      { orderType: '위시크림 블랙카카오밀키웨이 [3개]', count: 7 },           // M 7, 완충재 14
      { orderType: 'WYSH 이벤트 [2개]', count: 1 },                        // 6개 → L 1
      { orderType: '이상한 줄', count: 2 },
      { orderType: '위시그릭 019 [1개]', count: 0 }
    ]
  };
  const r = suggestShippingUsage(chart, { boxRules: rules, mappings, catalog });
  const qty = (id) => r.lines.find(l => l.materialId === id)?.suggested;
  assert(qty('box-s') === 88, '박스 S = 65 + 23');
  assert(qty('box-m') === 7, '박스 M = 7');
  assert(qty('box-l') === 1, '묶음 상품은 요거트 개수로 친다 (이벤트 2 × 3 = 6 → L)');
  assert(qty('pad') === 65 + 23 + 14, '함께 쓰는 부자재 = 박스 수 × 박스당 개수');
  assert(r.orders === 96, '주문 수 (읽지 못한 줄·0건 제외)');
  assert(same(r.skipped.unmapped, ['위시크림 블랙카카오밀키웨이']), '연결 없는 상품명 경고 (계산은 개수 그대로)');
  assert(same(r.skipped.unparsed, ['이상한 줄']), '읽지 못한 구성은 빼고 알려 준다');
  assert(r.lines.every(l => l.unit && l.name), '줄마다 이름·단위');
}
{
  const r = suggestShippingUsage({ results: [{ orderType: 'A [1개]', count: 3 }] }, { boxRules: [], mappings: [], catalog });
  assert(r.lines.length === 0 && r.skipped.noBoxOrders === 3, '박스 규칙이 없으면 계산하지 못한 주문 수를 알려 준다');
}
{
  const r = suggestShippingUsage({ results: [{ orderType: 'A [1개]', count: 2 }] }, {
    boxRules: [
      { id: 'r1', materialId: 'box-s', capacity: 2, extras: [{ materialId: 'ice', qty: 1 }, { materialId: 'tape', qty: 5 }, { materialId: 'gone', qty: 1 }] },
      { id: 'r2', materialId: 'ice', capacity: 9 }
    ],
    mappings: [{ orderName: 'A', yogurtsPerUnit: 1 }],
    catalog
  });
  assert(r.lines.length === 1 && r.lines[0].materialId === 'box-s' && r.lines[0].suggested === 2, '문제 있는 부자재는 빼고 박스만');
  assert(same(r.skipped.excluded, ['아이스팩']) && same(r.skipped.otherUnit, ['테이프']) && same(r.skipped.unlinked, ['단가표에 없는 부자재']), '뺀 부자재를 종류별로 알려 준다');
  assert(same(r.skipped.invalidRules, ['아이스팩']), '박스 원료가 관리 제외인 규칙을 알려 준다');
  assert(r.skipped.unmapped.length === 0, '연결된 상품명은 경고하지 않는다');
}
assert(suggestShippingUsage(null).lines.length === 0, '출고표가 없으면 빈 제안');

// --- 출고표 재저장 정정 (PR J) ---
{
  const planId = 'shipping:2026-12-01';
  const conf = (id, createdAt, lines, usageDate = '2026-12-01') => ({ id, planId, source: 'shipping', usageDate, createdAt, lines });
  const confirmations = [conf('c1', '2026-12-01T10:00:00Z', [
    { materialId: 'box-s', suggested: 4, quantity: 4, status: 'used' },
    { materialId: 'box-m', suggested: 2, quantity: 3, status: 'used' }, // 작업자가 제안 2 → 3 으로 고쳐 확정
    { materialId: 'pad', suggested: 6, quantity: 6, status: 'used' },
    { materialId: 'box-l', suggested: 1, quantity: 0, status: 'no_lot' }
  ])];
  const status = usageStatus(planId, 'shipping', confirmations);
  const suggestion = { lines: [
    { materialId: 'box-s', name: '박스 S', unit: '개', suggested: 5 },
    { materialId: 'box-m', name: '박스 M', unit: '개', suggested: 2 },
    { materialId: 'box-l', name: '박스 L', unit: '개', suggested: 2 },
    { materialId: 'tape2', name: '새 부자재', unit: '개', suggested: 1 }
  ] };
  const ids = shippingResaveChangedIds(status, suggestion);
  assert(same(ids.slice().sort(), ['box-s', 'pad', 'tape2']), '재저장: 제안값이 바뀐 포장재만 (새로 생김·없어짐 포함, no_lot 줄 제외)');
  assert(!ids.includes('box-m'), '재저장: 제안값이 그대로면 작업자가 고친 확정값은 건드리지 않는다');
  assert(shippingResaveChangedIds(usageStatus(planId, 'shipping', []), suggestion).length === 0, '재저장: 확정 기록이 없으면 정정 대상 없음');
  assert(shippingResaveChangedIds(status, { lines: [
    { materialId: 'box-s', suggested: 4 }, { materialId: 'box-m', suggested: 2 }, { materialId: 'pad', suggested: 6 }
  ] }).length === 0, '재저장: 제안값이 같으면 묻지 않는다');

  // 다시 확정한 뒤에는 마지막 확정 줄과 비교한다
  const later = [...confirmations, conf('c2', '2026-12-01T12:00:00Z', [{ materialId: 'box-s', suggested: 5, quantity: 5, status: 'used' }])];
  assert(!shippingResaveChangedIds(usageStatus(planId, 'shipping', later), suggestion).includes('box-s'), '재저장: 마지막 확정의 제안값과 비교');

  const lots = [
    { id: 'L1', materialId: 'box-s', status: 'accepted', receivedDate: '2026-11-01', expiryDate: '2027-01-01', lotNo: 'S-1' },
    { id: 'L2', materialId: 'box-s', status: 'accepted', receivedDate: '2026-11-01', expiryDate: '2027-06-01', lotNo: 'S-2' },
    { id: 'P1', materialId: 'pad', status: 'accepted', receivedDate: '2026-11-01', expiryDate: '2027-06-01', lotNo: 'P-1' }
  ];
  const entries = [
    { id: 'o1', materialId: 'box-s', lotId: 'L1', entryDate: '2026-11-01', kind: 'opening', quantity: 3 },
    { id: 'o2', materialId: 'box-s', lotId: 'L2', entryDate: '2026-11-01', kind: 'opening', quantity: 10 },
    { id: 'o3', materialId: 'pad', lotId: 'P1', entryDate: '2026-11-01', kind: 'opening', quantity: 20 },
    { id: 'u1', materialId: 'box-s', lotId: 'L1', entryDate: '2026-12-01', kind: 'use', quantity: -3, source: 'shipping', planId },
    { id: 'u2', materialId: 'box-s', lotId: 'L2', entryDate: '2026-12-01', kind: 'use', quantity: -1, source: 'shipping', planId },
    { id: 'u3', materialId: 'pad', lotId: 'P1', entryDate: '2026-12-01', kind: 'use', quantity: -8, source: 'shipping', planId },
    // 수동 정정: pad 8 → 6
    { id: 'x3', materialId: 'pad', lotId: 'P1', entryDate: '2026-12-01', kind: 'correction', quantity: 8, correctsId: 'u3', source: 'shipping', planId },
    { id: 'u4', materialId: 'pad', lotId: 'P1', entryDate: '2026-12-01', kind: 'use', quantity: -6, source: 'shipping', planId },
    { id: 'other', materialId: 'box-s', lotId: 'L2', entryDate: '2026-12-01', kind: 'use', quantity: -2, source: 'shipping', planId: 'shipping:2026-12-02' }
  ];
  assert(same(liveUsageEntries(planId, 'shipping', entries).map(e => e.id), ['u1', 'u2', 'u4']), '재저장: 정정되지 않은 그 날짜 사용 기록만');

  const changes = shippingResaveChanges(status, suggestion, { planId, entries, catalog });
  const line = (id) => changes.lines.find(l => l.materialId === id);
  assert(changes.usageDate === '2026-12-01', '재저장: 새 기록 일자 = 마지막 확정의 사용 일자');
  assert(line('box-s').prevSuggested === 4 && line('box-s').recorded === 4 && line('box-s').newSuggested === 5, '재저장 줄: 이전 제안·지금 기록·새 제안');
  assert(line('pad').recorded === 6 && line('pad').newSuggested === 0 && line('pad').name === '완충재', '재저장 줄: 수동 정정 뒤 기록 합계, 없어진 포장재는 새 제안 0 (이름은 단가표에서)');
  assert(line('tape2').prevSuggested === 0 && Object.is(line('tape2').recorded, 0), '재저장 줄: 새로 생긴 포장재 (기록 0, -0 아님)');
  assert(changes.lines.every(l => !l.blocker), '재저장 줄: 전송된 기록은 막지 않는다');
  const pendingEntries = entries.map(e => (e.id === 'u1' ? { ...e, pending: true } : e));
  assert(!!shippingResaveChanges(status, suggestion, { planId, entries: pendingEntries, catalog }).lines.find(l => l.materialId === 'box-s').blocker, '재저장 줄: 전송 대기 중인 기록이 있으면 막는다');

  const form = { date: '2026-12-01', lines: [
    { materialId: 'box-s', name: '박스 S', newSuggested: 5, qty: '5' },
    { materialId: 'pad', name: '완충재', newSuggested: 0, qty: '0' },
    { materialId: 'tape2', name: '새 부자재', newSuggested: 1, qty: '1' }
  ] };
  assert(validateResave(form, { canCorrect: true }).length === 0, '재저장 검사: 통과');
  assert(validateResave(form, { canCorrect: false }).length === 1, '재저장 검사: 정정·조정 권한 필요');
  assert(validateResave({ date: '2026-12-01', lines: [{ name: 'A', qty: '-1' }] }, { canCorrect: true }).length === 1, '재저장 검사: 음수 수량');
  assert(validateResave({ date: '2026-12-01', lines: [{ name: 'A', qty: '1', blocker: '대기 중' }] }, { canCorrect: true }).length === 1, '재저장 검사: 전송 대기 기록');
  assert(validateResave({ date: '2026-12-01', lines: [] }, { canCorrect: true }).length === 1, '재저장 검사: 바뀐 포장재 없음');

  let n = 0;
  const built = buildResaveCorrection(form, { planId, sourceId: '2026-12-01', entries, lots, newId: () => `n${++n}`, userId: 'me' });
  const corr = built.entries.filter(e => e.kind === 'correction');
  const uses = built.entries.filter(e => e.kind === 'use');
  assert(same(corr.map(e => e.correctsId).sort(), ['u1', 'u2', 'u4']), '재저장 정정: 바뀐 포장재의 살아 있는 사용 기록을 모두 취소');
  assert(corr.every(e => e.reason === RESAVE_REASON && e.planId === planId && e.source === 'shipping'), '재저장 정정: 사유 "출고표 재저장"');
  assert(corr.find(e => e.correctsId === 'u1').quantity === 3 && corr.find(e => e.correctsId === 'u1').lotId === 'L1', '재저장 정정: 같은 로트에서 수량을 정확히 취소');
  assert(same(uses.map(e => [e.lotId, e.quantity]), [['L1', -3], ['L2', -2]]), '재저장 새 기록: 취소분을 되돌린 잔량으로 유통기한 빠른 순 배정');
  assert(uses.every(e => e.entryDate === '2026-12-01' && e.reason === RESAVE_REASON && e.sourceId === '2026-12-01'), '재저장 새 기록: 일자·사유·출처 id');
  const bal = lotBalances([...entries, ...built.entries]);
  assert(bal.get('L1') === 0 && bal.get('L2') === 6 && bal.get('P1') === 20, '재저장 뒤 잔량 = 새 수량만 쓴 것과 같음 (다른 날짜 기록은 그대로)');
  const cl = (id) => built.confirmation.lines.find(l => l.materialId === id);
  assert(built.confirmation.lines.length === 3 && built.confirmation.planId === planId, '재저장 확정 기록: 바뀐 포장재 줄만');
  assert(cl('box-s').status === 'used' && cl('box-s').quantity === 5 && cl('box-s').suggested === 5, '재저장 확정 줄: 썼음 · 새 제안값');
  assert(cl('pad').status === 'not_used' && cl('pad').quantity === 0, '재저장 확정 줄: 새 수량 0 은 안 씀');
  assert(cl('tape2').status === 'no_lot', '재저장 확정 줄: 로트가 없으면 미확정으로 남김');
  assert(built.results.find(r => r.materialId === 'box-s').cancelled === 4, '재저장 결과: 취소한 양');
  // 확정 기록을 더하면 같은 제안값으로는 다시 묻지 않는다
  const st2 = usageStatus(planId, 'shipping', [...confirmations, { ...built.confirmation, createdAt: '2026-12-01T13:00:00Z' }]);
  assert(shippingResaveChangedIds(st2, suggestion).length === 0, '재저장 정정 뒤 같은 제안값이면 다시 묻지 않는다');
  assert(st2.state === 'partial', '로트 없는 새 포장재는 일부 미확정으로 보인다');
}

console.log(`\n📊 shippingPackaging: ${totalPassed} passed, ${totalFailed} failed`);
if (totalFailed > 0) process.exit(1);
