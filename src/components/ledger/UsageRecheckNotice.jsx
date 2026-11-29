// 사용량을 확정한 뒤 리포트를 고쳤을 때 "사용량을 다시 확인하세요" 안내 (설계 문서 4장, 8장 PR G).
// 수불 기록은 자동으로 바뀌지 않으므로, 수불부 탭 "기록 조회·정정"에서 그 계획의 기록을 보고 정정 기록으로 바로잡는다.
import React from 'react';
import { USAGE_SOURCE_LABELS } from '../../utils/materialLedger';
import { hintStyle } from './ledgerUi';

/** target: { planId, source } | null. onOpenEntries: 수불부 기록 조회·정정 열기 (수불부 탭을 볼 수 없으면 null) */
export default function UsageRecheckNotice({ target, planLabel, onOpenEntries, onClose }) {
  if (!target) return null;
  const sourceLabel = USAGE_SOURCE_LABELS[target.source] || '리포트';
  return (
    <div className="modal-overlay open" style={{ zIndex: 9000 }}>
      <div className="modal-content" role="alertdialog" aria-label="사용량을 다시 확인하세요" style={{ width: '480px', padding: '20px 22px', gap: '12px' }}>
        <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>사용량을 다시 확인하세요</h3>
        <div style={{ fontSize: '0.9rem', lineHeight: 1.6 }}>
          <strong>{planLabel || '이 생산계획'}</strong>의 원료 사용량은 이미 확정되어 있습니다.
          {' '}{sourceLabel}를 고친 내용은 원료 수불부에 자동으로 반영되지 않습니다.
        </div>
        <div style={hintStyle}>
          원료 수불부의 "기록 조회·정정"에서 이 계획의 사용 기록을 확인하고, 실제와 다르면 정정 기록으로 바로잡으세요.
          {!onOpenEntries && ' (정정은 수불부 정정·조정 권한자가 합니다.)'}
        </div>
        <div style={{ display: 'flex', gap: '8px', borderTop: '1px solid var(--border-color)', paddingTop: '12px' }}>
          {onOpenEntries && <button type="button" className="btn-primary" onClick={onOpenEntries}>기록 조회·정정 열기</button>}
          <button type="button" className="btn-secondary" onClick={onClose}>닫기</button>
        </div>
      </div>
    </div>
  );
}
