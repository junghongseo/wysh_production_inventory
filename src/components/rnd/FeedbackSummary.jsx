// 시식 피드백 표: 항목별 평균 + 사람별 점수·코멘트 (docs/rnd-design.md 4장, PR R3).
// 개발 탭 버전 카드와 시식 양식(내 피드백을 남긴 뒤 다른 사람 것 보기)이 함께 쓴다.
import React from 'react';
import { Badge, hintStyle, tableWrapStyle, tableStyle, thStyle, tdStyle, numStyle } from '../ledger/ledgerUi';
import { FEEDBACK_ITEMS, summarizeFeedback } from '../../utils/rnd';

const fmtAvg = (v) => (v === null ? '—' : v.toLocaleString('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));

const fmtTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export default function FeedbackSummary({ feedback = [], nameOf, myId = null }) {
  if (feedback.length === 0) return <div style={hintStyle}>아직 피드백이 없습니다.</div>;
  const { averages } = summarizeFeedback(feedback);
  return (
    <div style={tableWrapStyle}>
      <table style={tableStyle}>
        <thead>
          <tr>
            <th style={thStyle}>이름</th>
            {FEEDBACK_ITEMS.map(it => (
              <th key={it.key} style={{ ...thStyle, textAlign: 'right' }} title={`1 ${it.low} – 5 ${it.high}`}>{it.label}</th>
            ))}
            <th style={thStyle}>코멘트</th>
          </tr>
        </thead>
        <tbody>
          <tr style={{ background: 'var(--bg-secondary)' }}>
            <td style={{ ...tdStyle, fontWeight: 700 }}>평균 ({feedback.length}명)</td>
            {FEEDBACK_ITEMS.map(it => (
              <td key={it.key} style={{ ...numStyle, fontWeight: 700 }}>{fmtAvg(averages[it.key])}</td>
            ))}
            <td style={tdStyle} />
          </tr>
          {feedback.map(f => (
            <tr key={`${f.versionId}:${f.authorId}`}>
              <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                {nameOf(f.authorId)}
                {f.authorId === myId && <span style={{ marginLeft: '4px' }}><Badge>나</Badge></span>}
                {f.pending && <span style={{ marginLeft: '4px' }}><Badge tone="warn">전송 대기</Badge></span>}
                <div style={{ ...hintStyle, marginTop: '2px' }}>{fmtTime(f.updatedAt || f.createdAt)}</div>
              </td>
              {FEEDBACK_ITEMS.map(it => <td key={it.key} style={numStyle}>{f[it.key] || '—'}</td>)}
              <td style={{ ...tdStyle, whiteSpace: 'pre-wrap', minWidth: '160px' }}>{f.comment || <span style={hintStyle}>—</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
