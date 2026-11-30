// 기초 재고 (정정·조정 권한): 시작일 하루에 실제로 센 재고를 로트(소비기한)별로 입력한다.
// 시작일은 따로 저장하지 않고 첫 기초 재고 기록의 일자가 시작일이 된다.
import React, { useMemo, useState } from 'react';
import { getTodayStr } from '../../utils/date';
import {
  validateOpening, buildOpening, expiryRequired, inputToBase, formatQty, baseUnitLabel, summarizeLots
} from '../../utils/materialLedger';
import { Field, ErrorList, SaveReview, MaterialSelect, cardStyle, gridStyle, hintStyle, tableWrapStyle, tableStyle, thStyle, tdStyle, numStyle, packageLabel } from './ledgerUi';
import { newLedgerId } from './useLedgerData';

const emptyRow = () => ({ lotNo: '', expiryDate: '', manufacturedDate: '', qty: '' });

export default function OpeningForm({ materials, lots, entries, startDate, myId, onSave }) {
  const [date, setDate] = useState(startDate || getTodayStr());
  const [materialId, setMaterialId] = useState('');
  const [qtyMode, setQtyMode] = useState('base');
  const [rows, setRows] = useState([emptyRow()]);
  const [errors, setErrors] = useState([]);
  const [review, setReview] = useState(null);
  const [savedNote, setSavedNote] = useState('');

  const effectiveDate = startDate || date;
  const material = materials.find(m => m.id === materialId) || null;
  const existing = useMemo(
    () => (material ? summarizeLots(lots.filter(l => l.materialId === material.id && l.isOpening), entries) : []),
    [material, lots, entries]
  );

  const touch = () => { setReview(null); setSavedNote(''); };
  const setRow = (i, patch) => { setRows(rs => rs.map((r, j) => (j === i ? { ...r, ...patch } : r))); touch(); };
  const withMode = rows.map(r => ({ ...r, qtyMode }));

  const handleCheck = (e) => {
    e.preventDefault();
    const errs = validateOpening(withMode, material, { startDate: effectiveDate, entries, today: getTodayStr() });
    setErrors(errs);
    if (errs.length > 0) return;
    setReview(buildOpening(withMode, material, { startDate: effectiveDate, lots, newId: newLedgerId, userId: myId }));
  };

  const handleConfirm = () => {
    onSave(review.flatMap(({ lot, entry }) => [{ kind: 'ledgerLot', payload: lot }, { kind: 'ledgerEntry', payload: entry }]));
    const total = review.reduce((s, { lot }) => s + lot.receivedQty, 0);
    setSavedNote(`${material.name} 기초 재고 ${review.length}개 로트, 합계 ${formatQty(total, material.unit)}를 저장했습니다.`);
    setReview(null);
    setRows([emptyRow()]);
  };

  return (
    <form className="glass-card" style={cardStyle} onSubmit={handleCheck} noValidate>
      <div>
        <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>기초 재고</h3>
        <p style={hintStyle}>
          수불부 시작일에 실제로 센 재고를 로트(소비기한)별로 입력합니다. 시작일 이전은 수불부 범위 밖입니다.
          {startDate
            ? ` 시작일은 ${startDate}로 정해져 있습니다.`
            : ' 처음 저장하는 기초 재고의 일자가 수불부 시작일이 됩니다.'}
        </p>
      </div>

      <div style={gridStyle}>
        <Field label="시작일" required hint={startDate ? '첫 기초 재고 기록으로 정해졌습니다.' : '한 번 정하면 바꿀 수 없습니다.'}>
          <input type="date" className="form-control" value={effectiveDate} disabled={!!startDate} max={getTodayStr()} onChange={(e) => { setDate(e.target.value); touch(); }} />
        </Field>
        <Field label="원료" required hint={material ? packageLabel(material) : null}>
          <MaterialSelect materials={materials} value={materialId} onChange={(id) => { setMaterialId(id); setQtyMode('base'); touch(); }} />
        </Field>
        <Field label="수량 단위">
          <select className="form-control" value={qtyMode} onChange={(e) => { setQtyMode(e.target.value); touch(); }}>
            <option value="base">{material ? baseUnitLabel(material.unit) : 'g·ml·개'}</option>
            <option value="package" disabled={!(material?.packageQty > 0)}>포장</option>
          </select>
        </Field>
      </div>

      {existing.length > 0 && (
        <div style={{ fontSize: '0.84rem', color: '#b45309' }}>
          이 원료는 이미 기초 재고 로트 {existing.length}개가 있습니다 ({existing.map(l => `${l.lotNo} ${formatQty(l.receivedQty, material.unit)}`).join(', ')}). 같은 로트를 다시 넣지 않도록 확인하세요.
        </div>
      )}

      <div style={tableWrapStyle}>
        <table style={tableStyle}>
          <thead>
            <tr>
              <th style={thStyle}>로트번호</th>
              <th style={thStyle}>소비기한{material && !expiryRequired(material) ? ' (부자재는 선택)' : ' *'}</th>
              <th style={thStyle}>제조일자</th>
              <th style={thStyle}>수량 *</th>
              <th style={thStyle} aria-label="줄 삭제"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const base = material ? inputToBase(r.qty, qtyMode, material) : null;
              return (
                <tr key={i}>
                  <td style={tdStyle}><input type="text" className="form-control" value={r.lotNo} placeholder="비우면 내부 번호" onChange={(e) => setRow(i, { lotNo: e.target.value })} aria-label={`${i + 1}번 줄 로트번호`} /></td>
                  <td style={tdStyle}><input type="date" className="form-control" value={r.expiryDate} onChange={(e) => setRow(i, { expiryDate: e.target.value })} aria-label={`${i + 1}번 줄 소비기한`} /></td>
                  <td style={tdStyle}><input type="date" className="form-control" value={r.manufacturedDate} max={effectiveDate} onChange={(e) => setRow(i, { manufacturedDate: e.target.value })} aria-label={`${i + 1}번 줄 제조일자`} /></td>
                  <td style={tdStyle}>
                    <input type="number" inputMode="decimal" min="0" step="any" className="form-control" value={r.qty} onChange={(e) => setRow(i, { qty: e.target.value })} aria-label={`${i + 1}번 줄 수량`} style={{ minWidth: '90px' }} />
                    {qtyMode === 'package' && base > 0 && <div style={hintStyle}>= {formatQty(base, material.unit)}</div>}
                  </td>
                  <td style={numStyle}>
                    <button type="button" className="btn-secondary" disabled={rows.length === 1} onClick={() => { setRows(rs => rs.filter((_, j) => j !== i)); touch(); }} aria-label={`${i + 1}번 줄 삭제`}>×</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div>
        <button type="button" className="btn-secondary" onClick={() => { setRows(rs => [...rs, emptyRow()]); touch(); }}>+ 로트 추가</button>
      </div>

      <ErrorList errors={errors} />
      {savedNote && <div role="status" style={{ fontSize: '0.86rem', color: '#047857', fontWeight: 600 }}>✓ {savedNote}</div>}

      {review ? (
        <SaveReview
          title={`${material.name} 기초 재고를 저장할까요?`}
          lines={[
            `시작일 ${effectiveDate}${startDate ? '' : ' (이 저장으로 수불부 시작일이 정해집니다)'}`,
            ...review.map(({ lot }) => `로트 ${lot.lotNo}${lot.lotNoInternal ? ' (내부 번호)' : ''} · 소비기한 ${lot.expiryDate || '없음'} · ${formatQty(lot.receivedQty, material.unit)}`)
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
