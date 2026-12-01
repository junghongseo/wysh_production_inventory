// 날짜 상세 영역의 "근무 기록" 구역 (설계 Q8): 그날 목록, 추가 버튼(모든 팀원), 본인·관리자의 수정·삭제
import React from 'react';
import { workRecordKind } from '../../utils/workRecords';

const rangeText = (r) => (r.startDate === r.endDate ? r.startDate : `${r.startDate} ~ ${r.endDate}`);

const WorkRecordsDaySection = ({ items, missing = false, loadError = null, onAdd, onEdit, onDelete }) => (
  <section className="work-records-day" aria-label="근무 기록">
    <div className="work-records-day-head">
      <strong>🗓️ 근무 기록</strong>
      {!missing && (
        <button type="button" className="btn-secondary work-records-add" onClick={onAdd}>
          + 근무 기록 추가
        </button>
      )}
    </div>

    {missing ? (
      <p className="work-records-day-empty">근무 기록 기능이 아직 서버에 준비되지 않았습니다.</p>
    ) : items.length === 0 ? (
      <p className="work-records-day-empty">{loadError ? '근무 기록을 불러오지 못했습니다.' : '이 날짜의 근무 기록이 없습니다.'}</p>
    ) : (
      <ul className="work-records-day-list">
        {items.map(({ record, name, canEdit, pending }) => {
          const kind = workRecordKind(record.kind);
          return (
            <li key={record.id} className="work-records-day-item">
              <span className="work-record-chip" style={{ '--work-kind-color': kind.color }}>{kind.label}</span>
              <div className="work-records-day-text">
                <strong>{name}</strong>
                <span>{rangeText(record)}{pending ? ' · 저장 중' : ''}</span>
                {record.note && <span className="work-records-day-note">{record.note}</span>}
              </div>
              {canEdit && (
                <div className="work-records-day-actions">
                  <button type="button" className="btn-secondary" onClick={() => onEdit(record)} aria-label={`${name} ${kind.label} 수정`}>수정</button>
                  <button type="button" className="btn-secondary work-records-delete" onClick={() => onDelete(record)} aria-label={`${name} ${kind.label} 삭제`}>삭제</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    )}
  </section>
);

export default WorkRecordsDaySection;
