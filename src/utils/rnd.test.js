import test from 'node:test';
import assert from 'node:assert/strict';
import {
  setRecipeBase, recipeRatioSum, duplicateMaterialIds, isUnlinkedLine,
  versionToFlavorProduct, flavorProductToRecipe,
  nextVersionNo, projectVersions, newFirstVersion, copyVersion,
  isVersionLocked, canDeleteVersion, canDeleteProject, countFeedbackByVersion,
  estimateVersionCost, defaultUnitWeight,
  validateProject, filterProjects, countProjectsByStatus,
  rowToProject, projectToRow, rowToVersion, versionToRow, applyPendingRnd
} from './rnd.js';

const plain = { id: 'p-plain', name: '위시그릭 019', isFlavor: false, weight: 450, yield: 28, ingredients: [{ name: '원유', ratio: 100, materialId: 'm-milk' }] };
const plain2 = { id: 'p-plain2', name: '위시그릭 무가당', isFlavor: false, weight: 450, yield: 28, ingredients: [{ name: '원유', ratio: 100, materialId: 'm-milk' }] };
const flavorA = { id: 'f-a', name: '딸기', isFlavor: true, baseProductId: 'p-plain', weight: 130, yield: 100, ingredients: [] };
const flavorB = { id: 'f-b', name: '망고', isFlavor: true, baseProductId: 'p-plain', weight: 130, yield: 100, ingredients: [] };
const flavorC = { id: 'f-c', name: '큰 통', isFlavor: true, baseProductId: 'p-plain2', weight: 400, yield: 100, ingredients: [] };
const products = [plain, plain2, flavorA, flavorB, flavorC];

// 원유 1000g 1,000원(면세) → 1원/g, 설탕 1000g 2,000원 → 2원/g
const materials = [
  { id: 'm-milk', category: 'raw', name: '원유', unit: 'g', packageQty: 1000, priceVatInclusive: 1000, taxType: 'exempt' },
  { id: 'm-sugar', category: 'raw', name: '설탕', unit: 'g', packageQty: 1000, priceVatInclusive: 2000, taxType: 'exempt' },
  { id: 'm-noprice', category: 'raw', name: '향료', unit: 'g', packageQty: 0, priceVatInclusive: 0, taxType: 'exempt' }
];

test('베이스 바꾸기: 베이스 줄 이름·id 를 맞추고 비율은 유지', () => {
  let r = setRecipeBase({ ingredients: [{ name: '설탕', ratio: 10, materialId: 'm-sugar' }] }, plain);
  assert.deepEqual(r.ingredients[0], { productId: 'p-plain', name: '위시그릭 019', ratio: 0 });
  assert.equal(r.baseProductId, 'p-plain');
  r.ingredients[0].ratio = 90;
  r = setRecipeBase(r, plain2);
  assert.deepEqual(r.ingredients[0], { productId: 'p-plain2', name: '위시그릭 무가당', ratio: 90 });
  assert.equal(r.ingredients.length, 2);
  r = setRecipeBase(r, null);
  assert.equal(r.baseProductId, null);
  assert.deepEqual(r.ingredients, [{ name: '설탕', ratio: 10, materialId: 'm-sugar' }]);
});

test('비율 합계·중복 원재료·연결 안 된 줄', () => {
  const lines = [{ productId: 'p', name: 'b', ratio: 70.1 }, { materialId: 'm1', name: 'a', ratio: '19.9' }, { materialId: 'm1', name: 'a', ratio: 10 }];
  assert.equal(recipeRatioSum(lines), 100);
  assert.deepEqual(duplicateMaterialIds(lines), ['m1']);
  assert.equal(isUnlinkedLine({ name: '새 원재료', ratio: 1 }), true);
  assert.equal(isUnlinkedLine(lines[0]), false);
  assert.equal(isUnlinkedLine(lines[1]), false);
});

test('버전 레시피 → 플레이버 제품: 베이스 줄이 0번, 이름은 지금 베이스 이름', () => {
  const v = {
    id: 'v1', baseProductId: 'p-plain',
    ingredients: [
      { materialId: 'm-sugar', name: '설탕', ratio: 10 },
      { productId: 'p-plain', name: '예전 이름', ratio: 85 },
      { name: '새 원재료', ratio: 5 }
    ]
  };
  const p = versionToFlavorProduct(v, products, { name: '시제품', weight: 130 });
  assert.equal(p.isFlavor, true);
  assert.equal(p.baseProductId, 'p-plain');
  assert.equal(p.weight, 130);
  assert.deepEqual(p.ingredients, [
    { name: '위시그릭 019', ratio: 85 },
    { name: '설탕', ratio: 10, materialId: 'm-sugar' },
    { name: '새 원재료', ratio: 5 }
  ]);
});

test('플레이버 제품 → 버전 레시피 (왕복)', () => {
  const product = {
    isFlavor: true, baseProductId: 'p-plain',
    ingredients: [{ name: '위시그릭 019', ratio: 80 }, { name: '설탕', ratio: 15, materialId: 'm-sugar' }, { name: '잼', ratio: 5, subProductId: 'sub-1', materialId: 'x' }]
  };
  const r = flavorProductToRecipe(product);
  assert.equal(r.baseProductId, 'p-plain');
  assert.deepEqual(r.ingredients, [
    { productId: 'p-plain', name: '위시그릭 019', ratio: 80 },
    { name: '설탕', ratio: 15, materialId: 'm-sugar' },
    { name: '잼', ratio: 5 }
  ]);
  const back = versionToFlavorProduct({ id: 'x', ...r }, products);
  assert.deepEqual(back.ingredients.slice(0, 2), [{ name: '위시그릭 019', ratio: 80 }, { name: '설탕', ratio: 15, materialId: 'm-sugar' }]);
});

test('다음 버전 번호', () => {
  assert.equal(nextVersionNo([]), 1);
  assert.equal(nextVersionNo([{ versionNo: 1 }, { versionNo: 3 }]), 4);
});

test('첫 버전: 빈 레시피(프로젝트 베이스가 있으면 베이스 줄만)', () => {
  const v = newFirstVersion({ id: 'v1', project: { id: 'pr1', baseProductId: 'p-plain' }, products });
  assert.equal(v.versionNo, 1);
  assert.equal(v.tastingStatus, 'none');
  assert.deepEqual(v.ingredients, [{ productId: 'p-plain', name: '위시그릭 019', ratio: 0 }]);
  const empty = newFirstVersion({ id: 'v1', project: { id: 'pr1', baseProductId: null }, products });
  assert.deepEqual(empty.ingredients, []);
  assert.equal(empty.baseProductId, null);
});

test('버전 복사: 레시피·메모 복사, 번호는 프로젝트 안에서 다음, 시식 상태는 요청 전', () => {
  const from = { id: 'v2', projectId: 'pr1', versionNo: 2, baseProductId: 'p-plain', ingredients: [{ productId: 'p-plain', name: 'b', ratio: 90 }], memo: '발효 6시간', tastingStatus: 'closed' };
  const versions = [from, { id: 'v1', projectId: 'pr1', versionNo: 1 }, { id: 'o9', projectId: 'other', versionNo: 9 }];
  const c = copyVersion({ id: 'v3', from, versions });
  assert.equal(c.versionNo, 3);
  assert.equal(c.tastingStatus, 'none');
  assert.equal(c.memo, '발효 6시간');
  assert.deepEqual(c.ingredients, from.ingredients);
  c.ingredients[0].ratio = 1;
  assert.equal(from.ingredients[0].ratio, 90, '원본 레시피는 바뀌지 않음');
  assert.deepEqual(projectVersions(versions, 'pr1').map(v => v.id), ['v1', 'v2']);
});

test('잠금·삭제 판정', () => {
  assert.equal(isVersionLocked({ tastingStatus: 'none' }, 0), false);
  assert.equal(isVersionLocked({ tastingStatus: 'open' }, 0), true);
  assert.equal(isVersionLocked({ tastingStatus: 'closed' }, 0), true);
  assert.equal(isVersionLocked({ tastingStatus: 'none' }, 1), true);
  assert.equal(canDeleteVersion(0), true);
  assert.equal(canDeleteVersion(2), false);
  const versions = [{ id: 'a', projectId: 'p1' }, { id: 'b', projectId: 'p1' }, { id: 'c', projectId: 'p2' }];
  const counts = countFeedbackByVersion([{ version_id: 'b' }, { version_id: 'b' }]);
  assert.deepEqual(counts, { b: 2 });
  assert.equal(canDeleteProject('p1', versions, counts), false);
  assert.equal(canDeleteProject('p2', versions, counts), true);
  assert.equal(canDeleteProject('p3', versions, counts), true, '버전 없는 프로젝트');
});

test('예상 원가: 베이스 + 원재료, 100g당과 1개 원가', () => {
  // 베이스(위시그릭 019): 원유 100%, 수율 28% → 1/0.28 원/g
  const v = { id: 'v', baseProductId: 'p-plain', ingredients: [{ productId: 'p-plain', name: 'b', ratio: 90 }, { materialId: 'm-sugar', name: '설탕', ratio: 10 }] };
  const r = estimateVersionCost(v, products, materials, 130);
  const perGram = 0.9 * (1 / 0.28) + 0.1 * 2;
  assert.equal(r.complete, true);
  assert.ok(Math.abs(r.per100g - perGram * 100) < 1e-9);
  assert.ok(Math.abs(r.unitCost - perGram * 130) < 1e-9);
});

test('예상 원가: 단가 없는 원재료·연결 안 된 줄은 미완성', () => {
  const v = { id: 'v', baseProductId: null, ingredients: [{ materialId: 'm-sugar', name: '설탕', ratio: 50 }, { materialId: 'm-noprice', name: '향료', ratio: 1 }] };
  const r = estimateVersionCost(v, products, materials, 0);
  assert.equal(r.complete, false);
  assert.equal(r.per100g, null);
  assert.equal(r.unitCost, null);
  assert.ok(Math.abs(r.partialPer100g - 100) < 1e-9);
  assert.equal(r.missing.length, 1);
  const empty = estimateVersionCost({ id: 'e', ingredients: [] }, products, materials, 130);
  assert.equal(empty.empty, true);
});

test('1개 원가 기본 중량', () => {
  assert.equal(defaultUnitWeight('p-plain', products), 130);
  assert.equal(defaultUnitWeight('p-plain2', products), 400);
  assert.equal(defaultUnitWeight(null, products), 130, '베이스 없음: 가장 흔한 플레이버 중량');
  assert.equal(defaultUnitWeight('p-plain', [plain]), 450, '플레이버 제품 없음: 베이스 중량');
});

test('프로젝트 검사·필터·건수', () => {
  assert.match(validateProject({ name: ' ', status: 'active' }), /이름/);
  assert.match(validateProject({ name: 'a', status: 'x' }), /상태/);
  assert.match(validateProject({ name: 'a', status: 'active', targetCost: -1 }), /목표 원가/);
  assert.equal(validateProject({ name: 'a', status: 'active', targetCost: '' }), null);
  const list = [
    { id: '1', name: '나', status: 'active', startDate: '2026-11-01' },
    { id: '2', name: '가', status: 'active', startDate: '2026-11-20' },
    { id: '3', name: '다', status: 'dropped', startDate: '2026-12-01' }
  ];
  assert.deepEqual(filterProjects(list, 'active').map(p => p.id), ['2', '1']);
  assert.deepEqual(filterProjects(list, 'all').map(p => p.id), ['3', '2', '1']);
  assert.deepEqual(countProjectsByStatus(list), { all: 3, active: 2, on_hold: 0, done: 0, dropped: 1 });
});

test('DB 행 변환: 목표 원가가 없으면 보내지 않음, 버전은 시식 상태를 보내지 않음', () => {
  const p = rowToProject({ id: 'x', name: 'n', status: 'on_hold', target_cost: '1500', start_date: '2026-11-30' });
  assert.equal(p.targetCost, 1500);
  assert.equal(projectToRow(p).target_cost, 1500);
  const { targetCost, ...noCost } = p;
  assert.equal('target_cost' in projectToRow(noCost), false);
  assert.equal('created_by' in projectToRow(p), false);
  assert.equal(projectToRow({ ...p, targetCost: '' }).target_cost, null);

  const v = rowToVersion({ id: 'v', project_id: 'x', version_no: 2, ingredients: [{ materialId: 'm', name: 'a', ratio: '3', junk: 1 }], tasting_status: 'open' });
  assert.deepEqual(v.ingredients, [{ materialId: 'm', name: 'a', ratio: 3 }]);
  assert.equal(v.tastingStatus, 'open');
  const row = versionToRow({ ...v, ingredients: [{ materialId: 'm', name: 'a', ratio: 3 }, { productId: 'b', name: 'base', ratio: 97 }] });
  assert.equal('tasting_status' in row, false);
  assert.equal(row.ingredients[0].productId, 'b', '베이스 줄을 맨 앞으로');
});

test('저장 대기 덮어 보이기', () => {
  const server = {
    projects: [{ id: 'p1', name: '옛 이름', status: 'active', targetCost: 1000 }, { id: 'p2', name: '지울 것' }],
    versions: [{ id: 'v1', projectId: 'p1', versionNo: 1, tastingStatus: 'open', memo: '' }, { id: 'v2', projectId: 'p2', versionNo: 1 }]
  };
  const queue = [
    { kind: 'rndProject', op: 'upsert', key: 'p1', payload: { id: 'p1', name: '새 이름', status: 'active' } },
    { kind: 'rndVersion', op: 'upsert', key: 'v1', payload: { id: 'v1', projectId: 'p1', versionNo: 1, memo: '메모' } },
    { kind: 'rndVersion', op: 'upsert', key: 'v3', payload: { id: 'v3', projectId: 'p1', versionNo: 2, memo: '' } },
    { kind: 'rndProject', op: 'delete', key: 'p2' },
    { kind: 'ledgerLot', op: 'upsert', key: 'z', payload: {} }
  ];
  const r = applyPendingRnd(server, queue);
  const p1 = r.projects.find(p => p.id === 'p1');
  assert.equal(p1.name, '새 이름');
  assert.equal(p1.targetCost, 1000, '원가 권한 없는 저장은 서버 목표 원가 유지');
  assert.equal(r.projects.some(p => p.id === 'p2'), false);
  assert.deepEqual(r.versions.map(v => v.id).sort(), ['v1', 'v3']);
  const v1 = r.versions.find(v => v.id === 'v1');
  assert.equal(v1.memo, '메모');
  assert.equal(v1.tastingStatus, 'open', '시식 상태는 서버 값');
  assert.equal(r.versions.find(v => v.id === 'v3').tastingStatus, 'none');
  assert.ok(r.pendingIds.has('v3'));
});
