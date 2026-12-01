// 근무 기록 등록·수정 모달 (docs/work-records-design.md 4장)
// 칸: 종류, 시작일, 종료일(반차는 시작일로 고정), 메모. 대상자 선택은 관리자에게만 보인다(Q9).
import React, { useEffect, useMemo, useState } from 'react';
import {
  WORK_RECORD_KINDS, NOTE_MAX_LENGTH, isHalfDayKind, canChooseWorkRecordMember, canEditWorkRecord
} from '../../utils/workRecords';

const emptyForm = (dateStr, memberId) => ({
  id: null,
  memberId: memberId || '',
  kind: 'annual',
  startDate: dateStr || '',
  endDate: dateStr || '',
  note: ''
});

const WorkRecordModal = ({
  isOpen,
  onClose,
  dateStr,         // 새 기록의 기본 날짜
  record = null,   // 수정할 기록 (없으면 새 기록)
  profile,         // 로그인한 사람
  profiles = [],   // 대상자 후보 (관리자만 씀)
  onSave,          // (record) => 오류 문구 | null
  onDelete         // (id) => void, 수정 중일 때만
}) => {
  const [form, setForm] = useState(() => emptyForm(dateStr, profile?.id));
  const [error, setError] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setForm(record
      ? { id: record.id, memberId: record.memberId, kind: record.kind, startDate: record.startDate, endDate: record.endDate, note: record.note || '' }
      : emptyForm(dateStr, profile?.id));
    setError('');
    setConfirmingDelete(false);
  }, [isOpen, record, dateStr, profile?.id]);

  const chooseMember = canChooseWorkRecordMember(profile);
  const editable = !record || canEditWorkRecord(profile, record);

  // 대상자 후보: 활성 팀원 + (수정 중인 기록의 대상자가 비활성이면 그 사람도)
  const memberOptions = useMemo(() => {
    const list = profiles.filter(p => p.is_active || p.id === form.memberId);
    return list.slice().sort((a, b) => String(a.display_name).localeCompare(String(b.display_name), 'ko'));
  }, [profiles, form.memberId]);

  if (!isOpen) return null;

  const half = isHalfDayKind(form.kind);
  const set = (patch) => {
    setError('');
    setForm(prev => {
      const next = { ...prev, ...patch };
      if (isHalfDayKind(next.kind)) next.endDate = next.startDate;
      else if (next.startDate && next.endDate && next.endDate < next.startDate) next.endDate = next.startDate;
      return next;
    });
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!editable) return;
    const problem = onSave({ ...form, id: form.id || undefined });
    if (problem) {
      setError(problem);
      return;
    }
    onClose();
  };

  const memberName = (id) => profiles.find(p => p.id === id)?.display_name || '—';

  return (
    <div className="modal-overlay open" id="work-record-modal">
      <div className="modal-content" style={{ width: '440px' }}>
        <div className="modal-header">
          <h3>🗓️ {!editable ? '근무 기록 보기' : record ? '근무 기록 수정' : '근무 기록 추가'}</h3>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="닫기">
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label htmlFor="work-record-member">대상자</label>
              {chooseMember && editable ? (
                <select
                  id="work-record-member"
                  className="form-control"
                  value={form.memberId}
                  onChange={(e) => set({ memberId: e.target.value })}
                >
                  {memberOptions.map(p => (
                    <option key={p.id} value={p.id}>{p.display_name}{p.is_active ? '' : ' (비활성)'}</option>
                  ))}
                </select>
              ) : (
                <div className="work-record-member-fixed" id="work-record-member">{memberName(form.memberId)}</div>
              )}
            </div>

            <div className="form-group" style={{ marginTop: '12px' }}>
              <label>종류</label>
              <div className="work-record-kind-options" role="radiogroup" aria-label="종류">
                {WORK_RECORD_KINDS.map(k => (
                  <button
                    key={k.key}
                    type="button"
                    role="radio"
                    aria-checked={form.kind === k.key}
                    disabled={!editable}
                    className={`work-record-kind-option ${form.kind === k.key ? 'active' : ''}`}
                    style={{ '--work-kind-color': k.color }}
                    onClick={() => set({ kind: k.key })}
                  >
                    {k.label}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '12px' }}>
              <div className="form-group">
                <label htmlFor="work-record-start">시작일</label>
                <input
                  id="work-record-start"
                  type="date"
                  className="form-control"
                  value={form.startDate}
                  onChange={(e) => set({ startDate: e.target.value })}
                  required
                  readOnly={!editable}
                />
              </div>
              <div className="form-group">
                <label htmlFor="work-record-end">종료일{half ? ' (반차는 하루)' : ''}</label>
                <input
                  id="work-record-end"
                  type="date"
                  className="form-control"
                  value={form.endDate}
                  min={form.startDate || undefined}
                  onChange={(e) => set({ endDate: e.target.value })}
                  disabled={half}
                  required
                  readOnly={!editable}
                />
              </div>
            </div>

            <div className="form-group" style={{ marginTop: '12px' }}>
              <label htmlFor="work-record-note">메모{form.kind === 'other' ? ' (기타는 내용을 적어 주세요)' : ' (선택)'}</label>
              <textarea
                id="work-record-note"
                className="form-control"
                rows="3"
                maxLength={NOTE_MAX_LENGTH}
                placeholder={form.kind === 'other' ? '예: 막근, 외부 행사 근무' : '사유나 참고 내용'}
                value={form.note}
                onChange={(e) => set({ note: e.target.value })}
                style={{ resize: 'vertical', minHeight: '70px', fontFamily: 'inherit', fontSize: '0.9rem', padding: '10px' }}
                readOnly={!editable}
              />
            </div>

            {error && (
              <div role="alert" style={{ marginTop: '10px', padding: '8px 10px', borderRadius: '6px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--color-danger)', background: 'rgba(var(--color-danger-rgb), 0.08)', border: '1px solid rgba(var(--color-danger-rgb), 0.3)' }}>
                {error}
              </div>
            )}

          </div>
          <div className="modal-footer" style={{ display: 'flex', gap: '8px', justifyContent: 'center' }}>
            {confirmingDelete ? (
              <div role="alert" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <span style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--color-danger)', textAlign: 'center' }}>
                  이 근무 기록을 삭제할까요? 되돌릴 수 없습니다.
                </span>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="button" className="btn-secondary" onClick={() => setConfirmingDelete(false)} style={{ flex: 1, height: '38px', justifyContent: 'center' }}>취소</button>
                  <button
                    type="button"
                    className="btn-success"
                    onClick={() => { onDelete(record.id); onClose(); }}
                    style={{ flex: 1, height: '38px', justifyContent: 'center', backgroundColor: 'var(--color-danger)', borderColor: 'var(--color-danger)', color: '#ffffff' }}
                  >
                    삭제
                  </button>
                </div>
              </div>
            ) : !editable ? (
              <button type="button" className="btn-primary" onClick={onClose} style={{ flex: 1, height: '38px', justifyContent: 'center' }}>확인</button>
            ) : (
              <>
                <button type="button" className="btn-secondary" onClick={onClose} style={{ flex: 1, height: '38px', justifyContent: 'center' }}>취소</button>
                {record && onDelete && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setConfirmingDelete(true)}
                    style={{ flex: 1, height: '38px', justifyContent: 'center', color: 'var(--color-danger)', borderColor: 'rgba(var(--color-danger-rgb), 0.4)' }}
                  >
                    삭제
                  </button>
                )}
                <button type="submit" className="btn-primary" style={{ flex: 1, height: '38px', justifyContent: 'center' }}>저장</button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};

export default WorkRecordModal;
