// 반출: 생산이 아닌 곳(원료를 함께 쓰는 다른 브랜드 등)으로 가져간 양을 기록한다.
// 가져간 양을 넣으면 소비기한 빠른 로트부터 자동으로 나누고, 필요하면 로트별로 직접 고친다.
// 저장은 사용(use) 기록 + 출처 반출. 장부보다 많이 빼도 막지 않고 경고한다(잔량 음수 → 실사 필요).
import React, { useMemo, useState } from 'react';
import { getTodayStr } from '../../utils/date';
import {
  usableLots, allocateLots, overdrawnLots, inputToBase, validateTransfer, buildTransfer, recentTransferDestinations,
  transferReason, formatQty, baseUnitLabel, roundQty
} from '../../utils/materialLedger';
import { Field, ErrorList, SaveReview, MaterialSelect, Badge, cardStyle, gridStyle, hintStyle, tableWrapStyle, tableStyle, thStyle, tdStyle, numStyle, packageLabel } from './ledgerUi';
import { newLedgerId } from './useLedgerData';

const emptyForm = (keep = {}) => ({
  date: getTodayStr(),
  materialId: '',
  qty: '',
  qtyMode: 'base',
  destination: '',
  memo: '',
  ...keep
});

export default function TransferForm({ materials, lots, entries, startDate, myId, onSave }) {
  const today = getTodayStr();
  const [form, setForm] = useState(() => emptyForm());
  // 로트별 직접 입력 (null 이면 자동 배정)
  const [manual, setManual] = useState(null);
  const [errors, setErrors] = useState([]);
  const [review, setReview] = useState(null);
  const [savedNote, setSavedNote] = useState('');

  const material = materials.find(m => m.id === form.materialId) || null;
  const unit = material?.unit || 'g';
  const destinations = useMemo(() => recentTransferDestinations(entries), [entries]);
  const usable = useMemo(
    () => (material && form.date ? usableLots(material.id, lots, entries, form.date) : []),
    [material, lots, entries, form.date]
  );
  const baseQty = material ? inputToBase(form.qty, form.qtyMode, material) : null;
  const auto = useMemo(() => allocateLots(baseQty || 0, usable), [baseQty, usable]);

  const allocations = manual
    ? Object.entries(manual).map(([lotId, qty]) => ({ lotId, qty }))
    : auto.allocations;
  const total = roundQty(allocations.reduce((s, a) => s + (Number(a.qty) || 0), 0));
  const over = overdrawnLots(allocations.filter(a => Number(a.qty) > 0), usable);
  const lotRows = usable.filter(l => l.available > 0 || allocations.some(a => a.lotId === l.id));

  const touch = () => { setReview(null); setSavedNote(''); };
  const set = (patch) => { setForm(f => ({ ...f, ...patch })); setManual(null); touch(); };

  const chooseMaterial = (id) => {
    const m = materials.find(x => x.id === id);
    set({ materialId: id, qty: '', qtyMode: m && m.packageQty > 0 ? 'package' : 'base' });
  };

  const startManual = () => {
    setManual(Object.fromEntries(lotRows.map(l => [l.id, String(auto.allocations.find(a => a.lotId === l.id)?.qty ?? '')])));
    touch();
  };
  const setLotQty = (lotId, value) => { setManual(m => ({ ...m, [lotId]: value })); touch(); };

  const toCheck = () => ({ ...form, allocations: allocations.map(a => ({ ...a, qty: a.qty === '' ? 0 : a.qty })) });

  const handleCheck = (e) => {
    e.preventDefault();
    const f = toCheck();
    const errs = validateTransfer(f, material, { startDate, today });
    setErrors(errs);
    if (errs.length > 0) return;
    setReview(buildTransfer(f, material, { newId: newLedgerId, userId: myId }));
  };

  const handleConfirm = () => {
    onSave(review.map(e => ({ kind: 'ledgerEntry', payload: e })));
    const sum = roundQty(review.reduce((s, e) => s - e.quantity, 0));
    setSavedNote(`${form.date} ${material.name} ${formatQty(sum, unit)} 반출(${form.destination.trim()})을 저장했습니다.`);
    setReview(null);
    setManual(null);
    setForm(f => emptyForm({ date: f.date, destination: f.destination }));
  };

  const lotNo = (id) => lots.find(l => l.id === id)?.lotNo || id;

  if (!startDate) {
    return (
      <div className="glass-card" style={cardStyle}>
        <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>반출</h3>
        <div style={hintStyle}>기초 재고가 없어 아직 반출을 기록할 수 없습니다. 기초 재고부터 입력하세요.</div>
      </div>
    );
  }

  return (
    <form className="glass-card" style={cardStyle} onSubmit={handleCheck} noValidate>
      <div>
        <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>반출</h3>
        <p style={hintStyle}>
          생산에 쓰지 않고 가져간 원료를 기록합니다. 예: 원료를 함께 쓰는 머드스콘에서 소분실의 탈지분유를 가져간 경우.
          가져간 양을 넣으면 소비기한이 빠른 로트부터 뺍니다. 수불부에는 '반출'로 따로 남습니다.
        </p>
      </div>

      <div style={gridStyle}>
        <Field label="반출일" required>
          <input type="date" className="form-control" value={form.date} min={startDate} max={today} onChange={(e) => set({ date: e.target.value })} />
        </Field>
        <Field label="원료" required>
          <MaterialSelect materials={materials} value={form.materialId} onChange={chooseMaterial} />
        </Field>
      </div>

      <div style={gridStyle}>
        <Field
          label="가져간 양"
          required={!manual}
          hint={manual ? '로트별로 직접 나누는 중입니다. 아래 표의 합계가 반출량입니다.' : (material ? (baseQty > 0 ? `= ${formatQty(baseQty, unit)}` : packageLabel(material)) : '포대째 재고 빈 포대 무게를 빼면 정확합니다.')}
        >
          <div style={{ display: 'flex', gap: '6px' }}>
            <input type="number" inputMode="decimal" min="0" step="any" className="form-control" value={form.qty} disabled={!!manual} onChange={(e) => set({ qty: e.target.value })} style={{ flex: 1 }} aria-label="가져간 양" />
            <select className="form-control" value={form.qtyMode} disabled={!!manual} onChange={(e) => set({ qtyMode: e.target.value })} style={{ flex: '0 0 96px' }} aria-label="가져간 양 단위">
              <option value="package" disabled={!(material?.packageQty > 0)}>포장</option>
              <option value="base">{material ? baseUnitLabel(unit) : 'g·ml·개'}</option>
            </select>
          </div>
        </Field>
        <Field label="반출처" required hint="전에 쓴 반출처는 목록에서 고를 수 있습니다.">
          <input type="text" className="form-control" list="ledger-transfer-destinations" value={form.destination} placeholder="예: 머드스콘" onChange={(e) => { const v = e.target.value; setForm(f => ({ ...f, destination: v })); touch(); }} />
          <datalist id="ledger-transfer-destinations">
            {destinations.map(d => <option key={d} value={d} />)}
          </datalist>
        </Field>
        <Field label="메모" hint="가져간 사람, 용도 등">
          <input type="text" className="form-control" value={form.memo} onChange={(e) => { const v = e.target.value; setForm(f => ({ ...f, memo: v })); touch(); }} />
        </Field>
      </div>

      {material && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
            <strong style={{ fontSize: '0.9rem' }}>로트별 반출량</strong>
            <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>합계 {formatQty(total, unit)}</span>
            {lotRows.length > 0 && (manual
              ? <button type="button" className="btn-secondary" style={{ padding: '2px 10px', fontSize: '0.78rem' }} onClick={() => { setManual(null); touch(); }}>자동 배정으로</button>
              : <button type="button" className="btn-secondary" style={{ padding: '2px 10px', fontSize: '0.78rem' }} onClick={startManual}>로트 직접 나누기</button>)}
          </div>
          {lotRows.length === 0 ? (
            <div style={hintStyle}>{form.date}에 이 원료의 남은 로트가 없습니다.</div>
          ) : (
            <div style={tableWrapStyle}>
              <table style={tableStyle}>
                <thead>
                  <tr>
                    <th style={thStyle}>로트</th>
                    <th style={thStyle}>소비기한</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>장부 잔량</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>반출량 ({baseUnitLabel(unit)})</th>
                  </tr>
                </thead>
                <tbody>
                  {lotRows.map(l => {
                    const a = allocations.find(x => x.lotId === l.id);
                    const isOver = over.some(o => o.lotId === l.id);
                    return (
                      <tr key={l.id}>
                        <td style={tdStyle}>{l.lotNo}</td>
                        <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{l.expiryDate || '—'}</td>
                        <td style={numStyle}>{formatQty(l.available, unit)}</td>
                        <td style={numStyle}>
                          {manual ? (
                            <input type="number" inputMode="decimal" min="0" step="any" className="form-control" value={manual[l.id] ?? ''} onChange={(e) => setLotQty(l.id, e.target.value)} aria-label={`로트 ${l.lotNo} 반출량`} style={{ maxWidth: '130px', marginLeft: 'auto' }} />
                          ) : (a ? formatQty(a.qty, unit) : '—')}
                          {isOver && <div><Badge tone="warn">장부보다 많음</Badge></div>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {over.length > 0 && (
            <div style={{ fontSize: '0.84rem', color: '#b45309' }}>
              장부 잔량보다 많이 뺍니다. 저장은 되지만 그 로트는 잔량이 0보다 작아져 '실사 필요'로 표시됩니다.
            </div>
          )}
        </div>
      )}

      <ErrorList errors={errors} />
      {savedNote && <div role="status" style={{ fontSize: '0.86rem', color: '#047857', fontWeight: 600 }}>✓ {savedNote}</div>}

      {review ? (
        <SaveReview
          title="반출을 저장할까요?"
          lines={[
            `반출일 ${form.date} · ${material.name} · 반출처 ${transferReason(form.destination, form.memo)}`,
            ...review.map(e => `로트 ${lotNo(e.lotId)}: ${formatQty(-e.quantity, unit)}`),
            `합계 ${formatQty(roundQty(review.reduce((s, e) => s - e.quantity, 0)), unit)}`
          ]}
          onConfirm={handleConfirm}
          onCancel={() => setReview(null)}
        />
      ) : (
        <div>
          <button type="submit" className="btn-primary">확인</button>
        </div>
      )}
    </form>
  );
}
