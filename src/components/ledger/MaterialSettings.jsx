// 원료 설정 (원가 권한자): 단가표(material_costs)의 수불부 칸 — 관리 제외, 사용 중지, 안전 재고량, 임박 알림 일수, 원료코드.
// 단가표 저장과 같은 경로(WyshContext updateMaterialCost → 저장 대기열)로 저장한다.
import React, { useMemo, useState } from 'react';
import {
  validateMaterialSettings, settingsToMaterialPatch, materialToSettingsForm, settingsChanged, lotCodeFor, baseUnitLabel,
  DEFAULT_EXPIRY_ALERT_DAYS
} from '../../utils/materialLedger';
import { Badge, chipStyle, cardStyle, hintStyle, tableWrapStyle, tableStyle, thStyle, tdStyle } from './ledgerUi';

const FILTERS = [
  { value: 'all', label: '전체' },
  { value: 'raw', label: '원재료' },
  { value: 'packaging', label: '부자재' },
  { value: 'excluded', label: '관리 제외' },
  { value: 'inactive', label: '사용 중지' }
];

const matches = (m, filter) => {
  if (filter === 'raw') return m.category !== 'packaging';
  if (filter === 'packaging') return m.category === 'packaging';
  if (filter === 'excluded') return m.ledgerExcluded;
  if (filter === 'inactive') return m.isInactive;
  return true;
};

const SettingsRow = ({ material, priceRow, others, hasRecords, onSave }) => {
  const [form, setForm] = useState(() => materialToSettingsForm(material));
  const [errors, setErrors] = useState([]);
  const [saved, setSaved] = useState(false);
  const dirty = settingsChanged(form, material);
  const set = (patch) => { setForm(f => ({ ...f, ...patch })); setSaved(false); setErrors([]); };

  const save = () => {
    const errs = validateMaterialSettings(form, material, others);
    setErrors(errs);
    if (errs.length > 0) return;
    const patch = settingsToMaterialPatch(form);
    if (patch.ledgerExcluded && !material.ledgerExcluded && hasRecords
      && !window.confirm(`${material.name}에는 수불 기록이 있습니다. 관리 제외로 바꾸면 수불부 목록·입고·실사에서 빠집니다 (기존 기록은 남습니다).\n바꿀까요?`)) return;
    if (!priceRow) { window.alert('단가표에서 이 원료를 찾지 못했습니다. 새로고침 후 다시 해 주세요.'); return; }
    onSave(priceRow, patch);
    setForm(materialToSettingsForm({ ...material, ...patch }));
    setSaved(true);
  };

  const preview = lotCodeFor({ ...material, materialCode: String(form.materialCode || '').trim().toUpperCase() });

  return (
    <tr style={form.ledgerExcluded ? { color: 'var(--text-secondary)' } : undefined}>
      <td style={tdStyle}>
        <strong>{material.name}</strong>
        {material.manufacturer && <span style={{ color: 'var(--text-secondary)' }}> · {material.manufacturer}</span>}
        <div style={{ display: 'flex', gap: '4px', marginTop: '4px', flexWrap: 'wrap' }}>
          <Badge>{material.category === 'packaging' ? '부자재' : '원재료'}</Badge>
          {hasRecords && <Badge tone="ok">수불 기록 있음</Badge>}
        </div>
      </td>
      <td style={tdStyle}>
        <label style={{ display: 'inline-flex', gap: '4px', alignItems: 'center', cursor: 'pointer', whiteSpace: 'nowrap' }}>
          <input type="checkbox" checked={form.ledgerExcluded} onChange={(e) => set({ ledgerExcluded: e.target.checked })} aria-label={`${material.name} 수불부 관리 제외`} />
          관리 제외
        </label>
      </td>
      <td style={tdStyle}>
        <label style={{ display: 'inline-flex', gap: '4px', alignItems: 'center', cursor: 'pointer', whiteSpace: 'nowrap' }}>
          <input type="checkbox" checked={form.isInactive} onChange={(e) => set({ isInactive: e.target.checked })} aria-label={`${material.name} 사용 중지`} />
          사용 중지
        </label>
      </td>
      <td style={tdStyle}>
        <span style={{ display: 'inline-flex', gap: '4px', alignItems: 'center' }}>
          <input type="number" min="0" step="any" inputMode="decimal" className="form-control" value={form.safetyStock} placeholder="없음" onChange={(e) => set({ safetyStock: e.target.value })} style={{ width: '100px', padding: '4px 8px' }} aria-label={`${material.name} 안전 재고량`} />
          <span style={{ color: 'var(--text-secondary)' }}>{baseUnitLabel(material.unit)}</span>
        </span>
      </td>
      <td style={tdStyle}>
        <span style={{ display: 'inline-flex', gap: '4px', alignItems: 'center' }}>
          <input type="number" min="0" max="365" step="1" inputMode="numeric" className="form-control" value={form.expiryAlertDays} placeholder={String(DEFAULT_EXPIRY_ALERT_DAYS)} onChange={(e) => set({ expiryAlertDays: e.target.value })} style={{ width: '70px', padding: '4px 8px' }} aria-label={`${material.name} 임박 알림 일수`} />
          <span style={{ color: 'var(--text-secondary)' }}>일 전</span>
        </span>
      </td>
      <td style={tdStyle}>
        <input type="text" className="form-control" value={form.materialCode} placeholder="예: MILK" maxLength={12} onChange={(e) => set({ materialCode: e.target.value })} style={{ width: '110px', padding: '4px 8px', textTransform: 'uppercase' }} aria-label={`${material.name} 원료코드`} />
        <div style={hintStyle}>{preview}-YYYYMMDD-01</div>
      </td>
      <td style={tdStyle}>
        <button type="button" className="btn-primary" disabled={!dirty} onClick={save} style={{ padding: '4px 12px', whiteSpace: 'nowrap' }}>저장</button>
        {saved && !dirty && <div role="status" style={{ ...hintStyle, color: '#047857' }}>✓ 저장</div>}
        {errors.length > 0 && <div role="alert" style={{ ...hintStyle, color: '#b91c1c', maxWidth: '220px' }}>{errors.join(' ')}</div>}
      </td>
    </tr>
  );
};

export default function MaterialSettings({ catalog, priceTable, lots, onSave }) {
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');

  const withRecords = useMemo(() => new Set(lots.map(l => l.materialId)), [lots]);
  const priceById = useMemo(() => new Map(priceTable.map(p => [p.id, p])), [priceTable]);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalog.filter(m => matches(m, filter) && (!q || `${m.name} ${m.manufacturer} ${m.supplier}`.toLowerCase().includes(q)));
  }, [catalog, filter, query]);

  return (
    <div className="glass-card" style={cardStyle}>
      <div>
        <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>원료 설정</h3>
        <ul style={{ ...hintStyle, margin: '6px 0 0', paddingLeft: '18px', lineHeight: 1.6 }}>
          <li><strong>관리 제외</strong>: 택배비나 다른 브랜드와 함께 쓰는 소모품처럼 수불부로 관리하지 않는 항목. 수불부 목록·입고·실사·알림에서 빠지고, 단가표·원가 계산에는 남습니다.</li>
          <li><strong>사용 중지</strong>: 더 쓰지 않는 원료. 수불 기록이 있는 원료는 단가표에서 지울 수 없으니 이것으로 숨깁니다.</li>
          <li><strong>안전 재고량</strong>(기본 단위)보다 잔량이 적으면, 소비기한이 <strong>임박 알림 일수</strong> 안으로 들어온 로트가 있으면 수불부 탭에 알림이 뜹니다.</li>
          <li><strong>원료코드</strong>: 공급사 로트번호가 없을 때 붙이는 내부 로트번호의 앞부분(영문·숫자). 비우면 단가표 id 끝 6자리를 씁니다. 이미 붙은 번호는 바뀌지 않습니다.</li>
        </ul>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {FILTERS.map(o => (
            <button key={o.value} type="button" aria-pressed={filter === o.value} style={chipStyle(filter === o.value)} onClick={() => setFilter(o.value)}>{o.label}</button>
          ))}
        </div>
        <input type="search" className="form-control" placeholder="원료 검색" value={query} onChange={(e) => setQuery(e.target.value)} style={{ maxWidth: '200px' }} aria-label="원료 설정 검색" />
        <span style={hintStyle}>{rows.length}개</span>
      </div>
      <div style={tableWrapStyle}>
        <table style={tableStyle}>
          <thead>
            <tr>
              <th style={thStyle}>원료</th>
              <th style={thStyle}>수불부</th>
              <th style={thStyle}>상태</th>
              <th style={thStyle}>안전 재고량</th>
              <th style={thStyle}>임박 알림</th>
              <th style={thStyle}>원료코드</th>
              <th style={thStyle} aria-label="저장"></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={7} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-secondary)' }}>표시할 원료가 없습니다.</td></tr>
            )}
            {rows.map(m => (
              <SettingsRow
                key={m.id}
                material={m}
                priceRow={priceById.get(m.id)}
                others={catalog}
                hasRecords={withRecords.has(m.id)}
                onSave={onSave}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
