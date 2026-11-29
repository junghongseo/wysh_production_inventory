// 수불부 화면 공용 조각
import React from 'react';

export const labelStyle = { fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-primary)', display: 'block', marginBottom: '6px' };
export const hintStyle = { fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '4px' };
export const cardStyle = { padding: '18px', borderRadius: '16px', display: 'flex', flexDirection: 'column', gap: '14px' };
export const gridStyle = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' };
export const tableWrapStyle = { overflowX: 'auto', border: '1px solid var(--border-color)', borderRadius: '10px' };
export const tableStyle = { width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' };
export const thStyle = { textAlign: 'left', padding: '8px 10px', background: 'var(--bg-tertiary)', color: 'var(--text-secondary)', fontWeight: 700, whiteSpace: 'nowrap', borderBottom: '1px solid var(--border-color)' };
export const tdStyle = { padding: '8px 10px', borderBottom: '1px solid var(--border-color)', color: 'var(--text-primary)', verticalAlign: 'top' };
export const numStyle = { ...tdStyle, textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };

export const Field = ({ label, required, hint, children, style }) => (
  <div className="form-group" style={{ margin: 0, ...style }}>
    <label style={labelStyle}>
      {label}{required && <span style={{ color: 'var(--color-danger)' }}> *</span>}
    </label>
    {children}
    {hint && <div style={hintStyle}>{hint}</div>}
  </div>
);

// 선택 칩 (앱 공용 chip-button 은 기본 모양이 없어 여기서 정한다)
export const chipStyle = (active, danger = false) => ({
  padding: '6px 14px',
  borderRadius: '999px',
  border: `1px solid ${active ? (danger ? 'var(--color-danger)' : 'var(--text-primary)') : 'var(--border-color)'}`,
  background: active ? (danger ? 'var(--color-danger)' : 'var(--text-primary)') : 'var(--bg-primary, #fff)',
  color: active ? 'var(--bg-primary, #fff)' : 'var(--text-primary)',
  fontSize: '0.84rem',
  fontWeight: 600,
  cursor: 'pointer',
  whiteSpace: 'nowrap'
});

export const ChipGroup = ({ options, value, onChange, ariaLabel }) => (
  <div role="radiogroup" aria-label={ariaLabel} style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
    {options.map(o => (
      <button
        key={String(o.value)}
        type="button"
        role="radio"
        aria-checked={value === o.value}
        onClick={() => onChange(o.value)}
        style={chipStyle(value === o.value, o.danger)}
      >
        {o.label}
      </button>
    ))}
  </div>
);

const BADGE_COLORS = {
  ok: { background: 'rgba(16, 185, 129, 0.12)', color: '#047857' },
  warn: { background: 'rgba(245, 158, 11, 0.14)', color: '#b45309' },
  danger: { background: 'rgba(239, 68, 68, 0.12)', color: '#b91c1c' },
  muted: { background: 'var(--bg-tertiary)', color: 'var(--text-secondary)' }
};

export const Badge = ({ tone = 'muted', children, title }) => (
  <span title={title} style={{ ...BADGE_COLORS[tone], padding: '2px 8px', borderRadius: '999px', fontSize: '0.74rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
    {children}
  </span>
);

export const ErrorList = ({ errors }) => (errors.length === 0 ? null : (
  <div role="alert" style={{ padding: '10px 14px', borderRadius: '10px', background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.35)', color: '#b91c1c', fontSize: '0.84rem' }}>
    <ul style={{ margin: 0, paddingLeft: '18px' }}>
      {errors.map(e => <li key={e}>{e}</li>)}
    </ul>
  </div>
));

/** 저장 전 마지막 확인. 수불부 기록은 지울 수 없다. */
export const SaveReview = ({ title, lines, onConfirm, onCancel, confirmLabel = '저장' }) => (
  <div role="dialog" aria-label={title} style={{ padding: '14px 16px', borderRadius: '12px', background: 'rgba(2, 132, 199, 0.06)', border: '1px solid rgba(56, 189, 248, 0.45)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
    <strong style={{ color: 'var(--text-primary)' }}>{title}</strong>
    <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '0.86rem', color: 'var(--text-primary)', lineHeight: 1.6 }}>
      {lines.map((l, i) => <li key={i}>{l}</li>)}
    </ul>
    <div style={{ fontSize: '0.8rem', color: '#b45309' }}>
      저장한 수불부 기록은 지우거나 고칠 수 없습니다. 잘못 저장하면 정정 기록으로 바로잡아야 합니다.
    </div>
    <div style={{ display: 'flex', gap: '8px' }}>
      <button type="button" className="btn-primary" onClick={onConfirm}>{confirmLabel}</button>
      <button type="button" className="btn-secondary" onClick={onCancel}>고치기</button>
    </div>
  </div>
);

export const MaterialSelect = ({ materials, value, onChange, id }) => {
  const raw = materials.filter(m => m.category !== 'packaging');
  const pack = materials.filter(m => m.category === 'packaging');
  const option = (m) => (
    <option key={m.id} value={m.id}>{m.name}{m.manufacturer ? ` (${m.manufacturer})` : ''}{m.isInactive ? ' · 사용 중지' : ''}</option>
  );
  return (
    <select id={id} className="form-control" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">원료 선택</option>
      {raw.length > 0 && <optgroup label="원재료">{raw.map(option)}</optgroup>}
      {pack.length > 0 && <optgroup label="부자재">{pack.map(option)}</optgroup>}
    </select>
  );
};

export const formatWon = (n) => `${Math.round(Number(n) || 0).toLocaleString('ko-KR')}원`;

export const packageLabel = (m) => (m && m.packageQty > 0 ? `1포장 = ${Number(m.packageQty).toLocaleString('ko-KR')} ${m.unit}` : '포장 용량 없음');
