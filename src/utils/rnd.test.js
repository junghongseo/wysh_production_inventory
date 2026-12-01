import test from 'node:test';
import assert from 'node:assert/strict';
import {
  setRecipeBase, recipeRatioSum, duplicateMaterialIds, isUnlinkedLine,
  versionToFlavorProduct, flavorProductToRecipe,
  nextVersionNo, projectVersions, newFirstVersion, copyVersion,
  isVersionLocked, canDeleteVersion, canDeleteProject, countFeedbackByVersion,
  estimateVersionCost, defaultUnitWeight,
  validateProject, filterProjects, countProjectsByStatus,
  rowToProject, projectToRow, rowToVersion, versionToRow, applyPendingRnd,
  canOpenTasting, canCloseTasting, validateFeedback, rowToFeedback, feedbackToRow, summarizeFeedback,
  groupFeedbackByVersion, rowToTastingRequest, applyPendingTastings, countPendingTastings, applyPendingFeedback,
  registeredProduct, registrationBlockers, buildRegisteredProduct, validateRegistration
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
  assert.equal(v1.tastingStatus, 'closed', '같은 프로젝트에 새 버전(v3)이 생기면 열린 시식은 마감으로 보인다 (R3)');
  assert.equal(r.versions.find(v => v.id === 'v3').tastingStatus, 'none');
  assert.ok(r.pendingIds.has('v3'));
});

// --- R3: 시식 요청·피드백 ---

test('시식 요청: 요청 전이고 레시피가 있을 때만 열고, 시식 중일 때만 마감', () => {
  assert.equal(canOpenTasting({ tastingStatus: 'none', ingredients: [{ materialId: 'm', ratio: 1 }] }), true);
  assert.equal(canOpenTasting({ tastingStatus: 'none', ingredients: [] }), false);
  assert.equal(canOpenTasting({ tastingStatus: 'open', ingredients: [{ materialId: 'm', ratio: 1 }] }), false);
  assert.equal(canCloseTasting({ tastingStatus: 'open' }), true);
  assert.equal(canCloseTasting({ tastingStatus: 'closed' }), false);
});

test('피드백 검사: 다섯 항목 모두 1~5 정수', () => {
  const ok = { sweetness: 3, acidity: 2, texture: 5, aroma: 1, overall: 4 };
  assert.equal(validateFeedback(ok), null);
  assert.match(validateFeedback({ ...ok, acidity: 0, overall: null }), /산미, 전체 만족도/);
  assert.match(validateFeedback({ ...ok, aroma: 2.5 }), /향/);
});

test('피드백 행 변환: 코멘트 공백 정리, 점수 숫자, id·시각은 보내지 않음', () => {
  const row = feedbackToRow({ id: 'x', versionId: 'v1', authorId: 'u1', sweetness: '3', acidity: 2, texture: 5, aroma: 1, overall: 4, comment: '  좋아요 ', createdAt: 't' });
  assert.deepEqual(row, { version_id: 'v1', author_id: 'u1', comment: '좋아요', sweetness: 3, acidity: 2, texture: 5, aroma: 1, overall: 4 });
  const back = rowToFeedback({ ...row, id: 'f1', created_at: 'c', updated_at: 'u' });
  assert.equal(back.versionId, 'v1');
  assert.equal(back.overall, 4);
  assert.equal(back.comment, '좋아요');
});

test('피드백 요약: 항목별 평균, 없으면 null', () => {
  const s = summarizeFeedback([
    { sweetness: 3, acidity: 2, texture: 5, aroma: 1, overall: 4 },
    { sweetness: 4, acidity: 2, texture: 4, aroma: 2, overall: 5 }
  ]);
  assert.equal(s.count, 2);
  assert.equal(s.averages.sweetness, 3.5);
  assert.equal(s.averages.overall, 4.5);
  assert.equal(summarizeFeedback([]).averages.overall, null);
});

test('피드백 버전별 묶기: 남긴 순서', () => {
  const g = groupFeedbackByVersion([
    { versionId: 'v1', authorId: 'b', createdAt: '2026-12-02' },
    { versionId: 'v1', authorId: 'a', createdAt: '2026-12-01' },
    { versionId: 'v2', authorId: 'a', createdAt: '2026-12-01' }
  ]);
  assert.deepEqual(g.v1.map(f => f.authorId), ['a', 'b']);
  assert.equal(g.v2.length, 1);
});

test('시식 요청 배지: 남긴 요청은 빼고, 보내는 중인 피드백도 남긴 것으로 본다', () => {
  const reqs = [
    { version_id: 'v1', project_id: 'p1', project_name: '딸기', concept: '상큼', version_no: 2, tasting_opened_at: 't', my_feedback: false },
    { version_id: 'v2', project_id: 'p2', project_name: '망고', concept: '', version_no: 1, tasting_opened_at: 't', my_feedback: true },
    { version_id: 'v3', project_id: 'p3', project_name: '바닐라', concept: '', version_no: 1, tasting_opened_at: 't', my_feedback: false }
  ].map(rowToTastingRequest);
  assert.equal(reqs[0].projectName, '딸기');
  assert.equal(countPendingTastings(reqs), 2);
  const merged = applyPendingTastings(reqs, [
    { kind: 'rndFeedback', op: 'upsert', key: 'v1', payload: { versionId: 'v1' } },
    { kind: 'rndTasting', op: 'upsert', key: 'v3:closed', payload: { versionId: 'v3', status: 'closed' } }
  ]);
  assert.deepEqual(merged.map(r => r.versionId), ['v1', 'v2']);
  assert.equal(countPendingTastings(merged), 0);
});

test('보내는 중인 내 피드백을 서버 목록 위에 덮는다', () => {
  const server = [{ versionId: 'v1', authorId: 'u1', overall: 2, createdAt: 'c' }, { versionId: 'v1', authorId: 'u2', overall: 5 }];
  const { feedback, pendingVersionIds } = applyPendingFeedback(server, [
    { kind: 'rndFeedback', op: 'upsert', key: 'v1', payload: { versionId: 'v1', authorId: 'u1', overall: 4 } },
    { kind: 'rndFeedback', op: 'upsert', key: 'v2', payload: { versionId: 'v2', authorId: 'u1', overall: 3 } }
  ]);
  assert.equal(feedback.length, 3);
  const mine = feedback.find(f => f.versionId === 'v1' && f.authorId === 'u1');
  assert.equal(mine.overall, 4);
  assert.equal(mine.createdAt, 'c');
  assert.ok(pendingVersionIds.has('v2'));
});

test('대기 중인 시식 요청·마감과 새 버전의 자동 마감을 화면에 덮는다', () => {
  const versions = [
    { id: 'v1', projectId: 'p1', versionNo: 1, tastingStatus: 'none' },
    { id: 'v2', projectId: 'p2', versionNo: 1, tastingStatus: 'open' }
  ];
  const projects = [{ id: 'p1' }, { id: 'p2' }];
  let r = applyPendingRnd({ projects, versions }, [
    { kind: 'rndTasting', op: 'upsert', key: 'v1:open', payload: { versionId: 'v1', projectId: 'p1', status: 'open' } }
  ]);
  assert.equal(r.versions.find(v => v.id === 'v1').tastingStatus, 'open');
  // 순서를 건너뛰는 변경(요청 전 → 마감)은 덮지 않는다
  r = applyPendingRnd({ projects, versions }, [
    { kind: 'rndTasting', op: 'upsert', key: 'v1:closed', payload: { versionId: 'v1', projectId: 'p1', status: 'closed' } }
  ]);
  assert.equal(r.versions.find(v => v.id === 'v1').tastingStatus, 'none');
  // 열고 바로 마감
  r = applyPendingRnd({ projects, versions }, [
    { kind: 'rndTasting', op: 'upsert', key: 'v1:open', payload: { versionId: 'v1', projectId: 'p1', status: 'open' } },
    { kind: 'rndTasting', op: 'upsert', key: 'v1:closed', payload: { versionId: 'v1', projectId: 'p1', status: 'closed' } }
  ]);
  assert.equal(r.versions.find(v => v.id === 'v1').tastingStatus, 'closed');
  // 기존 버전 저장(메모)은 열린 시식을 닫지 않는다
  r = applyPendingRnd({ projects, versions }, [
    { kind: 'rndVersion', op: 'upsert', key: 'v2', payload: { id: 'v2', projectId: 'p2', versionNo: 1, memo: 'x' } }
  ]);
  assert.equal(r.versions.find(v => v.id === 'v2').tastingStatus, 'open');
  // 새 버전 → 같은 프로젝트의 열린 v2 는 마감으로 보인다
  r = applyPendingRnd({ projects, versions }, [
    { kind: 'rndVersion', op: 'upsert', key: 'v3', payload: { id: 'v3', projectId: 'p2', versionNo: 2 } }
  ]);
  assert.equal(r.versions.find(v => v.id === 'v2').tastingStatus, 'closed');
  assert.equal(r.versions.find(v => v.id === 'v3').tastingStatus, 'none');
});

// --- R4 배합표 등록 ---

const regProject = { id: 'p1', name: '바닐라 프로젝트', status: 'active', registeredProductId: null };
const regV1 = { id: 'v1', projectId: 'p1', versionNo: 1, baseProductId: 'p-plain', memo: '', tastingStatus: 'closed',
  ingredients: [{ productId: 'p-plain', name: '위시그릭 019', ratio: 90 }, { materialId: 'm-sugar', name: '설탕', ratio: 10 }] };
const regV2 = { ...regV1, id: 'v2', versionNo: 2, memo: '설탕 먼저 녹임', tastingStatus: 'none' };

test('배합표 등록 막는 이유: 정상 버전은 없음', () => {
  assert.deepEqual(registrationBlockers({ project: regProject, version: regV2, versions: [regV1, regV2], products, materials }), []);
});

test('배합표 등록 막는 이유: 이미 등록·마지막 버전 아님·합계·연결 안 된 줄·베이스 없음·사라진 원재료·중복', () => {
  const versions = [regV1, regV2];
  let r = registrationBlockers({ project: { ...regProject, registeredProductId: 'f-a' }, version: regV2, versions, products, materials });
  assert.ok(r.some(m => m.includes('이미') && m.includes('딸기')));
  r = registrationBlockers({ project: regProject, version: regV1, versions, products, materials });
  assert.ok(r.some(m => m.includes('마지막 버전(v2)')));
  const v = (ingredients, extra = {}) => ({ ...regV2, ingredients, ...extra });
  r = registrationBlockers({ project: regProject, version: v([{ productId: 'p-plain', name: 'x', ratio: 80 }, { materialId: 'm-sugar', name: '설탕', ratio: 10 }]), versions: [], products, materials });
  assert.ok(r.some(m => m.includes('100%') && m.includes('90')));
  r = registrationBlockers({ project: regProject, version: v([{ productId: 'p-plain', name: 'x', ratio: 90 }, { name: '바닐라빈', ratio: 10 }]), versions: [], products, materials });
  assert.ok(r.some(m => m.includes('연결되지 않은') && m.includes('바닐라빈')));
  r = registrationBlockers({ project: regProject, version: v([{ materialId: 'm-sugar', name: '설탕', ratio: 100 }], { baseProductId: null }), versions: [], products, materials });
  assert.ok(r.some(m => m.includes('베이스')));
  r = registrationBlockers({ project: regProject, version: v([{ productId: 'p-plain', name: 'x', ratio: 90 }, { materialId: 'm-gone', name: '옛 원료', ratio: 10 }]), versions: [], products, materials });
  assert.ok(r.some(m => m.includes('찾을 수 없는') && m.includes('옛 원료')));
  // 원재료 목록을 모르면(null) 사라진 원재료 검사는 하지 않는다
  r = registrationBlockers({ project: regProject, version: v([{ productId: 'p-plain', name: 'x', ratio: 90 }, { materialId: 'm-gone', name: '옛 원료', ratio: 10 }]), versions: [], products, materials: null });
  assert.deepEqual(r, []);
  r = registrationBlockers({ project: regProject, version: v([{ productId: 'p-plain', name: 'x', ratio: 80 }, { materialId: 'm-sugar', name: '설탕', ratio: 10 }, { materialId: 'm-sugar', name: '설탕', ratio: 10 }]), versions: [], products, materials });
  assert.ok(r.some(m => m.includes('두 번')));
  r = registrationBlockers({ project: regProject, version: v([{ productId: 'p-plain', name: 'x', ratio: 100 }]), versions: [], products, materials });
  assert.ok(r.some(m => m.includes('원재료가 없습니다')));
});

test('등록 제품: 버전 레시피 그대로, 기한·공정값은 같은 베이스 플레이버 → 베이스 → 기본값, 메모에 출처', () => {
  const sib = { ...flavorA, color: 'pink', shippingLimitDays: 5, expiryDays: 14, defaultHeaterTemp: 50 };
  const list = [plain, sib, flavorB];
  const p = buildRegisteredProduct({ project: regProject, version: regV2, products: list, name: ' 바닐라 ', weight: '130' });
  assert.equal(p.id, undefined);
  assert.equal(p.name, '바닐라');
  assert.equal(p.weight, 130);
  assert.equal(p.category, 'flavor');
  assert.equal(p.isFlavor, true);
  assert.equal(p.baseProductId, 'p-plain');
  assert.equal(p.yield, 100);
  assert.deepEqual(p.packaging, []);
  assert.deepEqual(p.ingredients, [{ name: '위시그릭 019', ratio: 90 }, { name: '설탕', ratio: 10, materialId: 'm-sugar' }]);
  assert.equal(p.color, 'pink');
  assert.equal(p.shippingLimitDays, 5);
  assert.equal(p.expiryDays, 14);
  assert.equal(p.defaultHeaterTemp, 50);
  assert.equal(p.defaultSterilizationTemp, 85);
  assert.equal(p.recipeMemo, '제품 개발 "바닐라 프로젝트" v2에서 등록\n설탕 먼저 녹임');
  assert.equal(buildRegisteredProduct({ project: regProject, version: regV2, products: list, name: 'x', weight: 1, color: 'teal' }).color, 'teal');
});

test('등록 입력 검사·연결 제품 찾기', () => {
  assert.equal(validateRegistration({ name: '바닐라', weight: 130 }, products), null);
  assert.match(validateRegistration({ name: ' ', weight: 130 }, products), /제품명/);
  assert.match(validateRegistration({ name: '딸기', weight: 130 }, products), /이미/);
  assert.match(validateRegistration({ name: '바닐라', weight: 0 }, products), /중량/);
  assert.equal(registeredProduct({ registeredProductId: 'f-b' }, products), flavorB);
  assert.equal(registeredProduct({ registeredProductId: 'gone' }, products), null);
  assert.equal(registeredProduct({ registeredProductId: null }, products), null);
});

test('대기 중인 배합표 등록: 프로젝트에 제품 연결·완료로 보인다', () => {
  const r = applyPendingRnd({ projects: [regProject], versions: [regV2] }, [
    { kind: 'rndRegister', op: 'upsert', key: 'p1', payload: { projectId: 'p1', productId: 'prod-1' } }
  ]);
  assert.equal(r.projects[0].registeredProductId, 'prod-1');
  assert.equal(r.projects[0].status, 'done');
  assert.ok(r.pendingIds.has('p1'));
});
