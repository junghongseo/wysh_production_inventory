import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORK_RECORD_KINDS, validateWorkRecord, normalizeWorkRecord, canEditWorkRecord, canChooseWorkRecordMember,
  recordsOnDate, recordsInRange, sortWorkRecords, workRecordLabel,
  rowToWorkRecord, workRecordToRow, applyPendingWorkRecords
} from './workRecords.js';

const me = { id: 'u-me', is_active: true, is_admin: false };
const admin = { id: 'u-admin', is_active: true, is_admin: true };
const base = { id: 'w1', memberId: 'u-me', kind: 'annual', startDate: '2026-12-14', endDate: '2026-12-16', note: '' };

test('종류 키는 DB CHECK 와 같다', () => {
  assert.deepEqual(WORK_RECORD_KINDS.map(k => k.key), ['annual', 'half_am', 'half_pm', 'substitute', 'other']);
});

test('입력 확인', () => {
  assert.equal(validateWorkRecord(base), null);
  assert.match(validateWorkRecord({ ...base, memberId: '' }), /대상자/);
  assert.match(validateWorkRecord({ ...base, kind: 'sick' }), /종류/);
  assert.match(validateWorkRecord({ ...base, startDate: '' }), /시작일/);
  assert.match(validateWorkRecord({ ...base, endDate: '2026-13-40' }), /종료일/);
  assert.match(validateWorkRecord({ ...base, endDate: '2026-12-13' }), /앞설 수 없/);
  assert.match(validateWorkRecord({ ...base, kind: 'half_am' }), /반차는 하루/);
  assert.equal(validateWorkRecord({ ...base, kind: 'half_pm', endDate: base.startDate }), null);
  assert.match(validateWorkRecord({ ...base, note: 'x'.repeat(501) }), /500자/);
});

test('정리: 반차는 종료일을 시작일로, 메모 공백 제거', () => {
  const half = normalizeWorkRecord({ ...base, kind: 'half_am', note: '  병원  ' });
  assert.equal(half.endDate, base.startDate);
  assert.equal(half.note, '병원');
  assert.equal(normalizeWorkRecord({ ...base, endDate: '' }).endDate, base.startDate);
  assert.equal(normalizeWorkRecord(base).endDate, base.endDate);
});

test('수정·삭제 권한: 본인 또는 관리자', () => {
  assert.equal(canEditWorkRecord(me, base), true);
  assert.equal(canEditWorkRecord(me, { ...base, memberId: 'u-other' }), false);
  assert.equal(canEditWorkRecord(admin, { ...base, memberId: 'u-other' }), true);
  assert.equal(canEditWorkRecord({ ...me, is_active: false }, base), false);
  assert.equal(canEditWorkRecord(null, base), false);
  assert.equal(canChooseWorkRecordMember(me), false);
  assert.equal(canChooseWorkRecordMember(admin), true);
});

test('날짜·기간에 걸리는 기록 (주말 포함)', () => {
  const recs = [base, { ...base, id: 'w2', startDate: '2026-12-18', endDate: '2026-12-18' }];
  assert.deepEqual(recordsOnDate(recs, '2026-12-14').map(r => r.id), ['w1']);
  assert.deepEqual(recordsOnDate(recs, '2026-12-16').map(r => r.id), ['w1']);
  assert.deepEqual(recordsOnDate(recs, '2026-12-17').map(r => r.id), []);
  assert.deepEqual(recordsInRange(recs, '2026-12-01', '2026-12-14').map(r => r.id), ['w1']);
  assert.deepEqual(recordsInRange(recs, '2026-12-17', '2026-12-31').map(r => r.id), ['w2']);
});

test('같은 사람 기록이 겹쳐도 둘 다 보인다 (설계 Q14)', () => {
  const dup = { ...base, id: 'w3', kind: 'other', startDate: '2026-12-15', endDate: '2026-12-15' };
  assert.equal(validateWorkRecord(dup), null);
  assert.equal(recordsOnDate([base, dup], '2026-12-15').length, 2);
});

test('정렬: 시작일 → 종류 → 이름', () => {
  const names = { a: '보람', b: '금석' };
  const recs = [
    { id: '1', memberId: 'a', kind: 'half_am', startDate: '2026-12-04', endDate: '2026-12-04' },
    { id: '2', memberId: 'a', kind: 'annual', startDate: '2026-12-04', endDate: '2026-12-04' },
    { id: '3', memberId: 'b', kind: 'annual', startDate: '2026-12-04', endDate: '2026-12-04' },
    { id: '4', memberId: 'b', kind: 'annual', startDate: '2026-12-01', endDate: '2026-12-04' }
  ];
  assert.deepEqual(sortWorkRecords(recs, id => names[id]).map(r => r.id), ['4', '3', '2', '1']);
});

test('칩 문구: 기타는 메모 첫 줄', () => {
  assert.equal(workRecordLabel(base, '보람'), '보람 연차');
  assert.equal(workRecordLabel({ ...base, kind: 'other', note: '막근\n인수인계' }, '영웅'), '영웅 막근');
  assert.equal(workRecordLabel({ ...base, kind: 'other', note: '' }, '영웅'), '영웅 기타');
  assert.equal(workRecordLabel(base, ''), '— 연차');
});

test('DB 행 변환: 작성자·시각은 보내지 않는다', () => {
  const row = { id: 'w1', member_id: 'u-me', kind: 'annual', start_date: '2026-12-14', end_date: '2026-12-16', note: null, created_by: 'u-me', created_at: 't', updated_at: 't2' };
  const rec = rowToWorkRecord(row);
  assert.equal(rec.memberId, 'u-me');
  assert.equal(rec.note, '');
  assert.deepEqual(workRecordToRow(rec), { id: 'w1', member_id: 'u-me', kind: 'annual', start_date: '2026-12-14', end_date: '2026-12-16', note: '' });
});

test('대기 중 저장·삭제를 서버 목록 위에 덮는다', () => {
  const server = [base, { ...base, id: 'w2' }];
  const queue = [
    { kind: 'workRecord', op: 'upsert', key: 'w1', payload: { ...base, note: '수정' } },
    { kind: 'workRecord', op: 'delete', key: 'w2' },
    { kind: 'workRecord', op: 'upsert', key: 'w9', payload: { ...base, id: 'w9' } },
    { kind: 'plan', op: 'delete', key: 'w1' }
  ];
  const { records, pendingIds } = applyPendingWorkRecords(server, queue);
  assert.deepEqual(records.map(r => r.id).sort(), ['w1', 'w9']);
  assert.equal(records.find(r => r.id === 'w1').note, '수정');
  assert.deepEqual([...pendingIds].sort(), ['w1', 'w9']);
});
