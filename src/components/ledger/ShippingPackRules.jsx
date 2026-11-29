// 출고 포장 규칙 (설계 문서 5장, 8장 3단계 PR H): 박스 종류와 박스마다 요거트 최대 개수, 함께 쓰는 부자재.
// 수불부 권한자가 고친다. 주문 1건에는 들어가는 가장 작은 박스를 쓰고, 가장 큰 박스보다 많으면 큰 박스 + 나머지 박스.
// 규칙은 전체 동기화에 넣지 않고 이 화면을 열 때 읽는다. 저장은 저장 대기열(shippingPackRule)을 거친다.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchShippingPackRules } from '../../services/supabaseService';
import { enqueueSave, getOutbox, subscribeOutbox } from '../../services/outbox';
import {
  rowToBoxRule, applyPendingBoxRules, usableBoxes, boxPreview, packableMaterials, validateBoxRule, buildBoxRule, boxRuleToForm
} from '../../utils/shippingPackaging';
import { newLedgerId } from './useLedgerData';
import { Field, ErrorList, Badge, cardStyle, hintStyle, tableWrapStyle, tableStyle, thStyle, tdStyle, numStyle } from './ledgerUi';

const OUTBOX_KIND = 'shippingPackRule';
const PREVIEW_UP_TO = 12;
const pendingRules = () => getOutbox().filter(e => e.kind === OUTBOX_KIND && e.op === 'upsert' && e.payload).map(e => e.payload);

const PROBLEM_TEXT = {
  unlinked: '단가표에 없는 박스',
  excluded: '수불부 관리 제외 항목',
  otherUnit: '개 단위가 아닌 항목'
};

function useShippingPackRules() {
  const [server, setServer] = useState([]);
  const [missing, setMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(pendingRules);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { rows, missing: isMissing } = await fetchShippingPackRules();
      setServer(rows.map(rowToBoxRule));
      setMissing(isMissing);
      setError(null);
    } catch (e) {
      console.error('Shipping pack rules fetch failed:', e);
      setError(e?.message || '출고 포장 규칙을 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // 대기열이 줄면(전송 완료·포기) 다시 읽는다
  useEffect(() => {
    let prev = pendingRules().length;
    let timer = null;
    const unsubscribe = subscribeOutbox(() => {
      const next = pendingRules();
      setPending(next);
      if (next.length < prev) { clearTimeout(timer); timer = setTimeout(load, 400); }
      prev = next.length;
    });
    return () => { unsubscribe(); clearTimeout(timer); };
  }, [load]);

  const rules = useMemo(() => applyPendingBoxRules(server, pending), [server, pending]);
  const save = useCallback((rule) => enqueueSave(OUTBOX_KIND, 'upsert', rule.id, rule), []);
  return { rules, missing, loading, error, reload: load, save };
}

const emptyExtra = () => ({ materialId: '', qty: '1' });

function RuleForm({ initial, rules, catalog, materials, myId, onSave, onCancel }) {
  const [form, setForm] = useState(() => boxRuleToForm(initial));
  const [errors, setErrors] = useState([]);
  const set = (patch) => { setForm(f => ({ ...f, ...patch })); setErrors([]); };
  const setExtra = (i, patch) => set({ extras: form.extras.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  // 고칠 때 이미 고른 항목이 목록에서 빠졌어도(관리 제외 등) 보이게 둔다
  const options = useMemo(() => {
    const ids = new Set(materials.map(m => m.id));
    const extra = [form.materialId, ...form.extras.map(x => x.materialId)]
      .filter(id => id && !ids.has(id))
      .map(id => catalog.find(m => m.id === id) || { id, name: `${id} (단가표에 없음)` });
    return [...materials, ...extra];
  }, [materials, catalog, form.materialId, form.extras]);

  const submit = (e) => {
    e.preventDefault();
    const errs = validateBoxRule(form, rules, catalog);
    setErrors(errs);
    if (errs.length > 0) return;
    onSave(buildBoxRule(form, { newId: newLedgerId, userId: myId }));
  };

  return (
    <form onSubmit={submit} className="glass-card" style={{ ...cardStyle, border: '1px solid var(--border-highlight)' }}>
      <strong>{initial ? '박스 규칙 고치기' : '박스 추가'}</strong>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
        <Field label="박스" required hint="단가표의 개 단위 항목 중 수불부 관리 제외가 아닌 것">
          <select className="form-control" value={form.materialId} onChange={(e) => set({ materialId: e.target.value })} aria-label="박스">
            <option value="">고르세요</option>
            {options.map(m => <option key={m.id} value={m.id}>{m.name}{m.isInactive ? ' (사용 중지)' : ''}</option>)}
          </select>
        </Field>
        <Field label="요거트 최대 개수" required hint="이 박스 1개에 넣을 수 있는 요거트 수">
          <input type="number" min="1" max="999" step="1" inputMode="numeric" className="form-control" value={form.capacity} onChange={(e) => set({ capacity: e.target.value })} aria-label="요거트 최대 개수" />
        </Field>
      </div>
      <div>
        <div style={{ fontSize: '0.84rem', fontWeight: 700, marginBottom: '6px' }}>함께 쓰는 부자재 <span style={{ fontWeight: 400, color: 'var(--text-secondary)' }}>(박스 1개당, 선택)</span></div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {form.extras.map((x, i) => (
            <div key={i} style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
              <select className="form-control" value={x.materialId} onChange={(e) => setExtra(i, { materialId: e.target.value })} style={{ flex: '1 1 180px', minWidth: 0 }} aria-label={`함께 쓰는 부자재 ${i + 1}`}>
                <option value="">고르세요</option>
                {options.filter(m => m.id !== form.materialId).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <input type="number" min="0" step="any" inputMode="decimal" className="form-control" value={x.qty} onChange={(e) => setExtra(i, { qty: e.target.value })} style={{ width: '90px' }} aria-label={`함께 쓰는 부자재 ${i + 1} 박스당 개수`} />
              <button type="button" className="btn-secondary" onClick={() => set({ extras: form.extras.filter((_, j) => j !== i) })}>빼기</button>
            </div>
          ))}
          <div>
            <button type="button" className="btn-secondary" onClick={() => set({ extras: [...form.extras, emptyExtra()] })}>+ 부자재 추가</button>
          </div>
        </div>
      </div>
      {initial && (
        <label style={{ display: 'inline-flex', gap: '6px', alignItems: 'center', cursor: 'pointer' }}>
          <input type="checkbox" checked={!form.isActive} onChange={(e) => set({ isActive: !e.target.checked })} />
          사용 중지 (계산에서 빼고 목록에는 남긴다)
        </label>
      )}
      <ErrorList errors={errors} />
      <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
        <button type="button" className="btn-secondary" onClick={onCancel}>취소</button>
        <button type="submit" className="btn-primary">저장</button>
      </div>
    </form>
  );
}

export default function ShippingPackRules({ catalog, myId }) {
  const { rules, missing, loading, error, reload, save } = useShippingPackRules();
  const [editing, setEditing] = useState(null); // null | 'new' | rule
  const [savedNote, setSavedNote] = useState('');

  const byId = useMemo(() => new Map(catalog.map(m => [m.id, m])), [catalog]);
  const materials = useMemo(() => packableMaterials(catalog).filter(m => !m.isInactive), [catalog]);
  const { boxes, invalid } = useMemo(() => usableBoxes(rules, catalog), [rules, catalog]);
  const problemOf = useMemo(() => new Map(invalid.map(x => [x.rule.id, x.problem])), [invalid]);
  const preview = useMemo(() => boxPreview(boxes, Math.max(PREVIEW_UP_TO, (boxes[boxes.length - 1]?.capacity || 0) + 2)), [boxes]);
  const sorted = useMemo(
    () => rules.slice().sort((a, b) => (a.isActive === false) - (b.isActive === false) || a.capacity - b.capacity),
    [rules]
  );
  const nameOf = (id) => byId.get(id)?.name || '단가표에 없는 항목';

  const handleSave = (rule) => {
    save(rule);
    setEditing(null);
    setSavedNote(`${nameOf(rule.materialId)} 규칙을 저장했습니다.`);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <section className="glass-card" style={cardStyle}>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, marginRight: 'auto' }}>출고 포장 규칙</h3>
          <button type="button" className="btn-secondary" onClick={reload} disabled={loading}>{loading ? '불러오는 중…' : '새로고침'}</button>
          {!missing && <button type="button" className="btn-primary" onClick={() => { setEditing('new'); setSavedNote(''); }} disabled={editing === 'new'}>박스 추가</button>}
        </div>
        <p style={{ ...hintStyle, marginTop: 0 }}>
          주문 1건의 요거트 개수가 들어가는 가장 작은 박스 1개를 씁니다. 가장 큰 박스보다 많으면 가장 큰 박스를 채울 만큼 쓰고, 나머지 개수에 맞는 박스를 더합니다.
          출고표를 저장할 때 이 규칙으로 박스·부자재 사용량을 제안합니다(주문 상품명 연결은 주문 정리 탭에서 정합니다).
        </p>
        {missing && (
          <div role="alert" style={{ color: '#b45309', fontSize: '0.86rem' }}>
            출고 포장 규칙 표가 아직 서버에 없습니다. 관리자가 3단계 마이그레이션(supabase_material_ledger_phase3_migration.sql)을 적용하면 쓸 수 있습니다.
          </div>
        )}
        {error && <div role="alert" style={{ color: '#b91c1c', fontSize: '0.86rem' }}>{error}</div>}
        {savedNote && <div style={{ color: '#047857', fontSize: '0.86rem' }}>{savedNote}</div>}
      </section>

      {editing && (
        <RuleForm
          key={editing === 'new' ? 'new' : editing.id}
          initial={editing === 'new' ? null : editing}
          rules={rules}
          catalog={catalog}
          materials={materials}
          myId={myId}
          onSave={handleSave}
          onCancel={() => setEditing(null)}
        />
      )}

      {!missing && (
        <section className="glass-card" style={cardStyle}>
          <strong>박스 목록</strong>
          {sorted.length === 0 ? (
            <div style={hintStyle}>{loading ? '불러오는 중…' : '등록된 박스가 없습니다. "박스 추가"로 박스와 최대 개수를 등록하세요.'}</div>
          ) : (
            <div style={tableWrapStyle}>
              <table style={tableStyle}>
                <thead>
                  <tr>
                    <th style={thStyle}>박스</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>최대 개수</th>
                    <th style={thStyle}>함께 쓰는 부자재 (박스당)</th>
                    <th style={thStyle}></th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map(rule => {
                    const problem = rule.isActive !== false ? problemOf.get(rule.id) : null;
                    return (
                      <tr key={rule.id} style={rule.isActive === false ? { color: 'var(--text-secondary)' } : undefined}>
                        <td style={tdStyle}>
                          <strong>{nameOf(rule.materialId)}</strong>
                          <div style={{ display: 'flex', gap: '4px', marginTop: '4px', flexWrap: 'wrap' }}>
                            {rule.isActive === false && <Badge>사용 중지</Badge>}
                            {problem && <Badge tone="danger" title="계산에서 빠집니다">{PROBLEM_TEXT[problem]}</Badge>}
                            {rule.pending && <Badge tone="warn">전송 대기</Badge>}
                          </div>
                        </td>
                        <td style={numStyle}>{rule.capacity}개</td>
                        <td style={tdStyle}>
                          {(rule.extras || []).length === 0
                            ? <span style={{ color: 'var(--text-secondary)' }}>없음</span>
                            : rule.extras.map(x => `${nameOf(x.materialId)} ${x.qty}`).join(', ')}
                        </td>
                        <td style={{ ...tdStyle, textAlign: 'right' }}>
                          <button type="button" className="btn-secondary" onClick={() => { setEditing(rule); setSavedNote(''); }}>고치기</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {!missing && boxes.length > 0 && (
        <section className="glass-card" style={cardStyle}>
          <strong>미리보기 — 주문 1건의 요거트 개수별 박스</strong>
          <div style={tableWrapStyle}>
            <table style={tableStyle}>
              <thead>
                <tr><th style={{ ...thStyle, textAlign: 'right' }}>요거트</th><th style={thStyle}>쓰는 박스</th></tr>
              </thead>
              <tbody>
                {preview.map(row => (
                  <tr key={row.count}>
                    <td style={numStyle}>{row.count}개</td>
                    <td style={tdStyle}>{(row.boxes || []).map(b => `${b.name} ${b.n}개`).join(' + ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
