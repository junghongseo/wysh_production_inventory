// 사용량 미확정 목록 (설계 문서 8장 PR G): 발효·병입 리포트와 반제품 계획, 출고표(3단계) 중 사용량을 확정하지 않은 것.
// 수불부 시작일 이전 계획은 빠진다. 여기서 바로 확정 화면을 연다.
import React, { useState } from 'react';
import { USAGE_SOURCE_LABELS } from '../../utils/materialLedger';
import { Badge, hintStyle } from './ledgerUi';

const boxStyle = {
  padding: '12px 16px',
  borderRadius: '12px',
  border: '1px solid rgba(239, 68, 68, 0.4)',
  background: 'rgba(239, 68, 68, 0.05)',
  fontSize: '0.86rem',
  display: 'flex',
  flexDirection: 'column',
  gap: '6px'
};

const COLLAPSED_COUNT = 5;

/** list: pendingUsages 결과. onConfirm({ planId, source, reportId, chartDate? }) */
export default function PendingUsageList({ list, onConfirm }) {
  const [expanded, setExpanded] = useState(false);
  if (!list || list.length === 0) return null;
  const shown = expanded ? list : list.slice(0, COLLAPSED_COUNT);
  return (
    <div style={boxStyle} role="region" aria-label="사용량 미확정">
      <strong>사용량 미확정 {list.length}건</strong>
      <div style={{ ...hintStyle, marginTop: 0 }}>원료·포장재 사용량을 확정하지 않았거나, 로트가 없어 일부 원료가 남은 생산·출고입니다.</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        {shown.map(p => (
          <div key={p.key} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            {p.state === 'partial' ? <Badge tone="warn">일부 미확정</Badge> : <Badge tone="danger">미확정</Badge>}
            <span>{p.date} · {USAGE_SOURCE_LABELS[p.source] || p.source} · {p.plan?.name || p.planId}</span>
            {onConfirm && (
              <button type="button" className="btn-secondary" style={{ padding: '2px 10px', fontSize: '0.78rem' }}
                onClick={() => onConfirm({ planId: p.planId, source: p.source, reportId: p.reportId, chartDate: p.chartDate })}>
                확정하기
              </button>
            )}
          </div>
        ))}
      </div>
      {list.length > COLLAPSED_COUNT && (
        <div>
          <button type="button" className="btn-secondary" style={{ padding: '2px 10px', fontSize: '0.78rem' }} onClick={() => setExpanded(e => !e)}>
            {expanded ? '접기' : `${list.length - COLLAPSED_COUNT}건 더 보기`}
          </button>
        </div>
      )}
    </div>
  );
}
