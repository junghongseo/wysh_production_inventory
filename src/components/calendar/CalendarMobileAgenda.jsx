import React from 'react';
import WorkRecordChip from '../workRecords/WorkRecordChip';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

const formatDayHeading = (dateStr, todayStr) => {
  const d = new Date(dateStr + 'T00:00:00');
  const label = `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEKDAYS[d.getDay()]})`;
  return dateStr === todayStr ? `오늘 · ${label}` : label;
};

// 모바일 생산 일정: 달력 아래에 날짜별 일정 목록을 보여 준다.
// 일정을 누르면 상세가 하단 시트로 열리고, 메모는 바로 열람·등록할 수 있다.
const CalendarMobileAgenda = ({
  days,
  todayStr,
  selectedPlanId,
  canManagePlans,
  canEditNotes,
  onSelectPlan,
  onOpenNote,
  onRegister,
  usageStateOf = null, // 반제품 계획의 원료 사용량 미확정 상태 ('none' | 'partial' | null)
  // 근무 기록: days[].works 를 칩으로 보여 준다. 누르면 기록을 연다(본인·관리자는 수정·삭제)
  canAddWorkRecord = false,
  onAddWorkRecord = null,
  onOpenWorkRecord = null
}) => {
  const firstDate = days[0]?.dateStr;

  return (
    <section className="glass-card mobile-agenda" aria-label="날짜별 일정">
      <div className="mobile-agenda-head">
        <h3>{firstDate === todayStr ? '오늘부터 7일' : '선택한 날부터 7일'}</h3>
        {canManagePlans && (
          <button type="button" className="btn-primary mobile-agenda-register" onClick={onRegister}>
            + 생산계획 등록
          </button>
        )}
      </div>

      {days.map(({ dateStr, events, note, works = [] }) => (
        <div key={dateStr} className={`mobile-agenda-day ${dateStr === todayStr ? 'is-today' : ''}`}>
          <div className="mobile-agenda-date">
            <span>{formatDayHeading(dateStr, todayStr)}</span>
            <span className="mobile-agenda-date-actions">
              {canAddWorkRecord && onAddWorkRecord && (
                <button type="button" className="mobile-agenda-add-note" onClick={() => onAddWorkRecord(dateStr)}>
                  + 근무
                </button>
              )}
              {!note && canEditNotes && (
                <button type="button" className="mobile-agenda-add-note" onClick={() => onOpenNote(dateStr, null)}>
                  + 메모
                </button>
              )}
            </span>
          </div>

          {events.length === 0 && !note && works.length === 0 && (
            <div className="mobile-agenda-empty">일정 없음</div>
          )}

          {events.map(evt => {
            const usageState = usageStateOf ? usageStateOf(evt.plan) : null;
            return (
            <button
              key={evt.plan.id}
              type="button"
              className={`mobile-agenda-event ${selectedPlanId === evt.plan.id ? 'selected' : ''}`}
              onClick={() => onSelectPlan(evt.plan)}
            >
              <span className={`calendar-event event-color-${evt.color} ${evt.dayClass} mobile-agenda-swatch`} aria-hidden="true" />
              <span className="mobile-agenda-event-text">
                <strong>
                  {evt.dayLabel}
                  {usageState && (
                    <span style={{ marginLeft: '6px', fontSize: '0.7rem', fontWeight: 700, color: '#b91c1c', background: 'rgba(239, 68, 68, 0.12)', padding: '1px 6px', borderRadius: '6px', whiteSpace: 'nowrap' }}>
                      {usageState === 'partial' ? '원료 일부 미확정' : '원료 미확정'}
                    </span>
                  )}
                </strong>
                <span>{evt.plan.name}{evt.prodName && !evt.dayLabel.includes(evt.prodName) ? ` · ${evt.prodName}` : ''}</span>
              </span>
              <span className="mobile-agenda-chevron" aria-hidden="true">›</span>
            </button>
            );
          })}

          {works.length > 0 && (
            <div className="mobile-agenda-works" aria-label="근무 기록">
              {works.map(w => (
                <WorkRecordChip
                  key={w.record.id}
                  record={w.record}
                  label={w.label}
                  pending={w.pending}
                  onClick={onOpenWorkRecord ? () => onOpenWorkRecord(dateStr, w.record) : undefined}
                />
              ))}
            </div>
          )}

          {note && (
            <button type="button" className="mobile-agenda-note" onClick={() => onOpenNote(dateStr, note)}>
              <strong>📌 {note.title}</strong>
              {note.content && <span>{note.content}</span>}
            </button>
          )}
        </div>
      ))}
    </section>
  );
};

export default CalendarMobileAgenda;
