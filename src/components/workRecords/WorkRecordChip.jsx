// 근무 기록 칩: 테두리형(배경 없음)이라 채운 생산 일정 막대·📌 메모 배지와 모양이 다르다 (설계 Q7)
import React from 'react';
import { workRecordKind } from '../../utils/workRecords';

const WorkRecordChip = ({ record, label, pending = false, onClick, className = '' }) => {
  const kind = workRecordKind(record.kind);
  const title = `${label}\n${record.startDate}${record.endDate !== record.startDate ? ` ~ ${record.endDate}` : ''}${record.note ? `\n${record.note}` : ''}${pending ? '\n(저장 중)' : ''}`;
  const Tag = onClick ? 'button' : 'span';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      className={`work-record-chip ${pending ? 'is-pending' : ''} ${className}`}
      style={{ '--work-kind-color': kind.color }}
      title={title}
      onClick={onClick}
    >
      {label}
    </Tag>
  );
};

export const WorkRecordMoreChip = ({ count }) => (
  <span className="work-record-chip work-record-chip-more" title={`근무 기록 ${count}건 더 있음`}>+{count}</span>
);

export default WorkRecordChip;
