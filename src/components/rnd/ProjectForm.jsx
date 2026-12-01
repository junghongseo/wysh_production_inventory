// 개발 프로젝트 만들기·편집 (docs/rnd-design.md 2장). 목표 원가는 원가 권한자에게만 보인다.
import React, { useState } from 'react';
import { Field, ChipGroup, ErrorList, gridStyle, cardStyle } from '../ledger/ledgerUi';
import { RND_STATUSES, validateProject } from '../../utils/rnd';
import { getTodayStr } from '../../utils/date';

export default function ProjectForm({ initial, isNew, myId, profiles, baseProducts, canSeeCost, onSave, onCancel }) {
  const [form, setForm] = useState(() => ({
    name: initial?.name || '',
    concept: initial?.concept || '',
    developerId: initial?.developerId || myId || '',
    startDate: initial?.startDate || getTodayStr(),
    status: initial?.status || 'active',
    baseProductId: initial?.baseProductId || '',
    targetCost: initial?.targetCost ?? ''
  }));
  const [errors, setErrors] = useState([]);
  const set = (patch) => setForm(prev => ({ ...prev, ...patch }));

  // 담당 개발자: 활성 계정 + 지금 지정된 사람(비활성이어도 남김)
  const developerOptions = profiles.filter(p => p.is_active || p.id === form.developerId);

  const submit = (e) => {
    e.preventDefault();
    const err = validateProject(form);
    if (err) { setErrors([err]); return; }
    const next = {
      ...(initial || {}),
      name: form.name.trim(),
      concept: form.concept.trim(),
      developerId: form.developerId || null,
      startDate: form.startDate,
      status: form.status,
      baseProductId: form.baseProductId || null
    };
    if (canSeeCost) next.targetCost = form.targetCost === '' ? null : Number(form.targetCost);
    // 원가 권한이 없으면 목표 원가 칸을 보내지 않아 서버 값을 지킨다
    else delete next.targetCost;
    delete next.pending;
    onSave(next);
  };

  return (
    <form className="glass-card" style={cardStyle} onSubmit={submit}>
      <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>{isNew ? '새 개발 프로젝트' : '프로젝트 편집'}</h3>
      <ErrorList errors={errors} />
      <div style={gridStyle}>
        <Field label="프로젝트 이름" required>
          <input type="text" className="form-control" value={form.name} onChange={(e) => set({ name: e.target.value })} maxLength={80} autoFocus={isNew} />
        </Field>
        <Field label="담당 개발자">
          <select className="form-control" value={form.developerId} onChange={(e) => set({ developerId: e.target.value })}>
            <option value="">(정하지 않음)</option>
            {developerOptions.map(p => <option key={p.id} value={p.id}>{p.display_name}</option>)}
          </select>
        </Field>
        <Field label="시작일">
          <input type="date" className="form-control" value={form.startDate} onChange={(e) => set({ startDate: e.target.value })} />
        </Field>
        <Field label="베이스 제품" hint="첫 버전 레시피의 베이스로 들어갑니다. 버전마다 바꿀 수 있습니다.">
          <select className="form-control" value={form.baseProductId} onChange={(e) => set({ baseProductId: e.target.value })}>
            <option value="">(정하지 않음)</option>
            {baseProducts.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        {canSeeCost && (
          <Field label="목표 원가 (원/개, 선택)" hint="VAT 제외 원재료비 기준">
            <input type="number" inputMode="decimal" min="0" step="any" className="form-control" value={form.targetCost} onChange={(e) => set({ targetCost: e.target.value })} />
          </Field>
        )}
      </div>
      <Field label="목표 맛·컨셉">
        <textarea className="form-control" rows={3} value={form.concept} onChange={(e) => set({ concept: e.target.value })} placeholder="예: 산미를 줄인 딸기 그릭, 생과 식감" />
      </Field>
      <Field label="상태">
        <ChipGroup ariaLabel="프로젝트 상태" options={RND_STATUSES.map(s => ({ value: s.key, label: s.label }))} value={form.status} onChange={(status) => set({ status })} />
      </Field>
      <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
        <button type="button" className="btn-secondary" onClick={onCancel}>취소</button>
        <button type="submit" className="btn-primary">{isNew ? '만들기' : '저장'}</button>
      </div>
    </form>
  );
}
