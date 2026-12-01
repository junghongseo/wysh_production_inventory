// 근무 기록(연차·반차·대체휴무 등) 순수 함수. docs/work-records-design.md
// 사람(계정)별 기록이고 시작일~종료일 범위를 한 건으로 저장한다. 표시용(승인·잔여일수 없음).

// 종류: 키는 DB work_records.kind 의 CHECK 와 같아야 한다. color 는 달력 칩 테두리·글자색.
export const WORK_RECORD_KINDS = [
  { key: 'annual', label: '연차', color: '#16a34a' },
  { key: 'half_am', label: '오전 반차', color: '#0891b2' },
  { key: 'half_pm', label: '오후 반차', color: '#2563eb' },
  { key: 'substitute', label: '대체휴무', color: '#9333ea' },
  { key: 'other', label: '기타', color: '#64748b' }
];

const KIND_MAP = Object.fromEntries(WORK_RECORD_KINDS.map(k => [k.key, k]));

export const HALF_DAY_KINDS = ['half_am', 'half_pm'];
export const isHalfDayKind = (kind) => HALF_DAY_KINDS.includes(kind);

export const workRecordKind = (kind) => KIND_MAP[kind] || KIND_MAP.other;

// 저장 대기열(outbox) 종류
export const WORK_RECORD_OUTBOX_KIND = 'workRecord';

export const NOTE_MAX_LENGTH = 500;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDateStr = (s) => typeof s === 'string' && DATE_RE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/**
 * 입력 확인. 문제가 있으면 안내 문구, 없으면 null.
 * 같은 사람의 기록이 겹치는 것은 허용한다(설계 Q14).
 */
export const validateWorkRecord = (record = {}) => {
  if (!record.memberId) return '대상자를 골라 주세요.';
  if (!KIND_MAP[record.kind]) return '종류를 골라 주세요.';
  if (!isDateStr(record.startDate)) return '시작일을 입력해 주세요.';
  if (!isDateStr(record.endDate)) return '종료일을 입력해 주세요.';
  if (record.endDate < record.startDate) return '종료일은 시작일보다 앞설 수 없습니다.';
  if (isHalfDayKind(record.kind) && record.endDate !== record.startDate) return '반차는 하루만 고를 수 있습니다.';
  if (String(record.note || '').length > NOTE_MAX_LENGTH) return `메모는 ${NOTE_MAX_LENGTH}자까지 입력할 수 있습니다.`;
  return null;
};

/** 반차는 종료일을 시작일로 맞추고, 메모 앞뒤 공백을 정리한다 */
export const normalizeWorkRecord = (record) => {
  const out = { ...record, note: String(record.note || '').trim() };
  if (isHalfDayKind(out.kind) || !out.endDate) out.endDate = out.startDate;
  return out;
};

/** 수정·삭제할 수 있는지: 본인 기록이거나 관리자 (DB 정책 work_records_update/delete 와 같음) */
export const canEditWorkRecord = (profile, record) => {
  if (!profile || !profile.is_active || !record) return false;
  return !!profile.is_admin || record.memberId === profile.id;
};

/** 다른 사람을 대상자로 고를 수 있는지 (관리자만, 설계 Q9) */
export const canChooseWorkRecordMember = (profile) => !!(profile && profile.is_active && profile.is_admin);

/** 그 날짜를 포함하는 기록 (dateStr: 'YYYY-MM-DD'). 주말도 범위 안이면 포함한다(설계 Q10). */
export const recordsOnDate = (records = [], dateStr) =>
  records.filter(r => r.startDate <= dateStr && dateStr <= r.endDate);

/** 기간 [from, to] 과 겹치는 기록 (달력 한 달 화면 등) */
export const recordsInRange = (records = [], from, to) =>
  records.filter(r => r.startDate <= to && from <= r.endDate);

/** 표시 순서: 시작일 → 종류 순서 → 이름 */
export const sortWorkRecords = (records = [], nameOf = () => '') => {
  const order = Object.fromEntries(WORK_RECORD_KINDS.map((k, i) => [k.key, i]));
  return records.slice().sort((a, b) =>
    a.startDate.localeCompare(b.startDate)
    || (order[a.kind] ?? 99) - (order[b.kind] ?? 99)
    || String(nameOf(a.memberId)).localeCompare(String(nameOf(b.memberId)), 'ko')
    || String(a.id).localeCompare(String(b.id))
  );
};

/** 칩 문구: "보람 연차", 기타는 메모 첫 줄이 있으면 그것을 쓴다 ("보람 막근") */
export const workRecordLabel = (record, name) => {
  const kind = workRecordKind(record.kind);
  const firstLine = String(record.note || '').split('\n')[0].trim();
  const what = record.kind === 'other' && firstLine ? firstLine : kind.label;
  return `${name || '—'} ${what}`;
};

// --- DB 행 변환 ----------------------------------------------------------------

export const rowToWorkRecord = (row) => ({
  id: row.id,
  memberId: row.member_id,
  kind: row.kind,
  startDate: row.start_date,
  endDate: row.end_date,
  note: row.note || '',
  createdBy: row.created_by || null,
  createdAt: row.created_at || null,
  updatedAt: row.updated_at || null
});

// 작성자·작성 시각은 보내지 않는다 (등록 때 DB 기본값 auth.uid(), 수정 때 트리거가 기존 값을 지킨다)
export const workRecordToRow = (record) => ({
  id: record.id,
  member_id: record.memberId,
  kind: record.kind,
  start_date: record.startDate,
  end_date: record.endDate,
  note: record.note || ''
});

/**
 * 서버 목록 위에 아직 보내지 않은(또는 보내는 중인) 저장·삭제를 덮어 보여 준다.
 * @param {object[]} records 서버에서 읽은 기록
 * @param {object[]} queue [{ kind, op, key, payload }] — 다른 종류는 무시
 * @returns {{ records: object[], pendingIds: Set<string> }}
 */
export const applyPendingWorkRecords = (records = [], queue = []) => {
  const map = new Map(records.map(r => [r.id, r]));
  const pendingIds = new Set();
  queue.forEach(e => {
    if (e.kind !== WORK_RECORD_OUTBOX_KIND) return;
    if (e.op === 'delete') {
      map.delete(e.key);
      pendingIds.delete(e.key);
    } else if (e.payload) {
      map.set(e.key, { ...(map.get(e.key) || {}), ...e.payload, pending: true });
      pendingIds.add(e.key);
    }
  });
  return { records: [...map.values()], pendingIds };
};
