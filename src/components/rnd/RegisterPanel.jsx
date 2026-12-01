// 마지막 버전을 배합표에 플레이버 제품으로 등록 (docs/rnd-design.md 5장, PR R4).
// 막는 이유(단가표 미연결 줄, 합계, 베이스 등)가 있으면 보여 주고 등록 버튼을 막는다.
import React, { useMemo, useState } from 'react';
import { Field, ErrorList, gridStyle, cardStyle, hintStyle } from '../ledger/ledgerUi';
import { registrationBlockers, validateRegistration } from '../../utils/rnd';

const COLORS = {
  blue: '#0ea5e9', purple: '#a855f7', green: '#10b981', orange: '#f97316', pink: '#ec4899', red: '#ef4444',
  brown: '#78350f', black: '#0f172a', gray: '#64748b', teal: '#14b8a6', yellow: '#eab308', indigo: '#6366f1'
};

export default function RegisterPanel({ project, version, versions, products, materials, defaultWeight, onRegister, onCancel }) {
  const sibling = useMemo(
    () => products.find(p => p.isFlavor && !p.isSubIngredient && p.baseProductId === version.baseProductId),
    [products, version.baseProductId]
  );
  const [name, setName] = useState(project.name || '');
  const [weight, setWeight] = useState(defaultWeight > 0 ? String(defaultWeight) : '');
  const [color, setColor] = useState(sibling?.color && COLORS[sibling.color] ? sibling.color : 'purple');
  const [errors, setErrors] = useState([]);

  const blockers = useMemo(
    () => registrationBlockers({ project, version, versions, products, materials }),
    [project, version, versions, products, materials]
  );
  const base = products.find(p => p.id === version.baseProductId);

  const submit = (e) => {
    e.preventDefault();
    if (blockers.length) return;
    const err = validateRegistration({ name, weight }, products);
    if (err) { setErrors([err]); return; }
    if (!window.confirm(`v${version.versionNo} 레시피로 배합표에 "${name.trim()}" 제품을 만듭니다.\n프로젝트는 "완료"로 바뀝니다. 등록할까요?`)) return;
    onRegister({ name: name.trim(), weight, color });
  };

  return (
    <form className="glass-card" style={cardStyle} onSubmit={submit}>
      <div>
        <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>v{version.versionNo} 배합표에 제품으로 등록</h3>
        <div style={hintStyle}>
          베이스 {base?.name || '—'} 플레이버 제품으로 만들어집니다. 등록한 뒤 배합표에서 제품을 고쳐도 이 버전의 레시피는 그대로 남습니다.
        </div>
      </div>

      {blockers.length > 0 ? (
        <div role="alert" style={{ border: '1px solid #fca5a5', background: 'rgba(239, 68, 68, 0.06)', borderRadius: '10px', padding: '12px 14px', fontSize: '0.86rem' }}>
          <strong style={{ color: '#b91c1c' }}>지금은 등록할 수 없습니다</strong>
          <ul style={{ margin: '6px 0 0', paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {blockers.map(b => <li key={b}>{b}</li>)}
          </ul>
          <div style={{ ...hintStyle, marginTop: '8px' }}>
            {(version.tastingStatus || 'none') !== 'none'
              ? '이 버전은 시식 요청을 보내 레시피가 잠겼습니다. 복사해서 새 버전을 만든 뒤 고치고 그 버전을 등록하세요.'
              : '아래 버전 카드의 "레시피 편집"에서 고치면 이 안내가 바로 바뀝니다.'}
          </div>
        </div>
      ) : (
        <>
          <div style={gridStyle}>
            <Field label="제품명" required>
              <input className="form-control" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 위시크림 바닐라" autoFocus />
            </Field>
            <Field label="1개 중량 (g)" required hint="같은 베이스 플레이버 제품에서 가장 흔한 중량">
              <input type="number" inputMode="decimal" min="1" step="1" className="form-control" value={weight} onChange={(e) => setWeight(e.target.value)} />
            </Field>
          </div>
          <Field label="표시 색상">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {Object.entries(COLORS).map(([key, hex]) => (
                <button
                  key={key}
                  type="button"
                  aria-label={`색상 ${key}`}
                  aria-pressed={color === key}
                  onClick={() => setColor(key)}
                  style={{ width: '28px', height: '28px', borderRadius: '50%', background: hex, cursor: 'pointer', border: color === key ? '3px solid var(--text-primary)' : '2px solid transparent', boxShadow: '0 0 0 1px var(--border-color)' }}
                />
              ))}
            </div>
          </Field>
          <div style={{ ...hintStyle, marginTop: 0 }}>
            출고·소비 기한과 공정 기본값은 {sibling ? `같은 베이스의 플레이버 제품 "${sibling.name}"` : '베이스 제품'}에서 가져옵니다. 부자재 구성은 등록 뒤 배합표에서 정하세요.
            버전 메모는 레시피 메모로 옮겨집니다.
          </div>
          <ErrorList errors={errors} />
        </>
      )}

      <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
        <button type="button" className="btn-secondary" onClick={onCancel}>{blockers.length > 0 ? '닫기' : '취소'}</button>
        {blockers.length === 0 && <button type="submit" className="btn-primary">배합표에 등록</button>}
      </div>
    </form>
  );
}
