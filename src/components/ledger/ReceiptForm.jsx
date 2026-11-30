// 입고 등록: 포장 단위 → 기본 단위, 공급처·공급사 로트·소비기한·제조일자, 입고 검사 3항목·확인자.
// 단가는 원가 권한자만 입력한다(material_lot_prices). 검사 부적합이면 부적합 로트 + 부적합·반품 기록(수량 0).
import React, { useMemo, useState } from 'react';
import { getTodayStr } from '../../utils/date';
import {
  INSPECTION_ITEMS, isRejected, validateReceipt, buildReceipt, inputToBase, nextInternalLotNo,
  priceDiffers, formatQty, baseUnitLabel, expiryRequired
} from '../../utils/materialLedger';
import { Field, ChipGroup, ErrorList, SaveReview, MaterialSelect, cardStyle, gridStyle, hintStyle, formatWon, packageLabel } from './ledgerUi';
import { newLedgerId } from './useLedgerData';

const emptyForm = (myId) => ({
  receivedDate: getTodayStr(),
  materialId: '',
  qty: '',
  qtyMode: 'package',
  supplier: '',
  supplierLotNo: '',
  expiryDate: '',
  manufacturedDate: '',
  inspection: { appearance: null, temperature: null, labeling: null },
  inspectionNote: '',
  inspectedBy: myId || '',
  rejectReason: '',
  price: ''
});

const PASS_OPTIONS = [
  { value: true, label: '적합' },
  { value: false, label: '부적합', danger: true }
];

export default function ReceiptForm({ materials, lots, startDate, profiles, myId, canSeePrices, priceTable, onSave, onUpdatePriceTable }) {
  const [form, setForm] = useState(() => emptyForm(myId));
  const [errors, setErrors] = useState([]);
  const [review, setReview] = useState(null);
  const [savedNote, setSavedNote] = useState('');

  const material = materials.find(m => m.id === form.materialId) || null;
  const priceRow = canSeePrices && material ? priceTable.find(p => p.id === material.id) : null;
  const rejected = isRejected(form.inspection);
  const baseQty = material ? inputToBase(form.qty, form.qtyMode, material) : null;
  const previewLotNo = useMemo(
    () => (material && form.receivedDate ? nextInternalLotNo(material, form.receivedDate, lots) : ''),
    [material, form.receivedDate, lots]
  );

  const set = (patch) => { setForm(f => ({ ...f, ...patch })); setReview(null); setSavedNote(''); };

  const chooseMaterial = (id) => {
    const m = materials.find(x => x.id === id);
    const p = canSeePrices && m ? priceTable.find(x => x.id === m.id) : null;
    set({
      materialId: id,
      supplier: m?.supplier || '',
      qtyMode: m && m.packageQty > 0 ? 'package' : 'base',
      price: p && Number(p.priceVatInclusive) > 0 ? String(p.priceVatInclusive) : ''
    });
  };

  const handleCheck = (e) => {
    e.preventDefault();
    const errs = validateReceipt(canSeePrices ? form : { ...form, price: '' }, material, { startDate, today: getTodayStr() });
    setErrors(errs);
    if (errs.length > 0) return;
    const built = buildReceipt(canSeePrices ? form : { ...form, price: '' }, material, { lots, newId: newLedgerId, userId: myId });
    setReview(built);
  };

  const handleConfirm = () => {
    const { lot, entry, price, rejected: isRej } = review;
    const items = [{ kind: 'ledgerLot', payload: lot }, { kind: 'ledgerEntry', payload: entry }];
    if (price) items.push({ kind: 'ledgerLotPrice', payload: price });
    onSave(items);
    if (price && priceRow && priceDiffers(price.priceVatInclusive, priceRow.priceVatInclusive)) {
      const ok = window.confirm(
        `입고 단가 ${formatWon(price.priceVatInclusive)}이 단가표의 현재 단가 ${formatWon(priceRow.priceVatInclusive)}과 다릅니다.\n단가표도 이 값으로 바꿀까요?`
      );
      if (ok) onUpdatePriceTable(priceRow, price.priceVatInclusive);
    }
    setSavedNote(isRej
      ? `${material.name} 부적합·반품 기록을 저장했습니다 (로트 ${lot.lotNo}).`
      : `${material.name} ${formatQty(lot.receivedQty, material.unit)} 입고를 저장했습니다 (로트 ${lot.lotNo}).`);
    setReview(null);
    setForm(f => ({ ...emptyForm(myId), receivedDate: f.receivedDate }));
  };

  const activeProfiles = profiles.filter(p => p.is_active || p.id === form.inspectedBy);
  const nameOf = (id) => profiles.find(p => p.id === id)?.display_name || '—';

  const reviewLines = review ? [
    `입고일 ${review.lot.receivedDate} · ${material.name}`,
    review.rejected
      ? `검사 부적합 → 재고에 넣지 않음 (부적합·반품 기록, 사유: ${review.lot.rejectReason})`
      : `수량 ${formatQty(review.lot.receivedQty, material.unit)}`,
    `로트 ${review.lot.lotNo}${review.lot.lotNoInternal ? ' (내부 번호)' : ''} · 소비기한 ${review.lot.expiryDate || '없음'}${review.lot.manufacturedDate ? ` · 제조 ${review.lot.manufacturedDate}` : ''}`,
    `공급처 ${review.lot.supplier || '—'} · 확인자 ${nameOf(review.lot.inspectedBy)}`,
    ...(canSeePrices ? [review.price ? `입고 단가 ${formatWon(review.price.priceVatInclusive)} (포장 1개, VAT 포함)` : (review.rejected ? '부적합 로트는 단가를 넣지 않습니다' : '단가 미입력 (나중에 재고 현황에서 입력)')] : [])
  ] : [];

  return (
    <form className="glass-card" style={cardStyle} onSubmit={handleCheck} noValidate>
      <div>
        <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>입고 등록</h3>
        <p style={hintStyle}>입고 1건이 로트 1개가 됩니다. 수량은 기본 단위(g·ml·개)로 저장합니다.</p>
      </div>

      <div style={gridStyle}>
        <Field label="입고일" required>
          <input type="date" className="form-control" value={form.receivedDate} max={getTodayStr()} min={startDate || undefined} onChange={(e) => set({ receivedDate: e.target.value })} />
        </Field>
        <Field label="원료" required>
          <MaterialSelect materials={materials} value={form.materialId} onChange={chooseMaterial} />
        </Field>
      </div>

      <div style={gridStyle}>
        <Field label="수량" required hint={material ? (baseQty > 0 ? `= ${formatQty(baseQty, material.unit)}` : packageLabel(material)) : null}>
          <div style={{ display: 'flex', gap: '6px' }}>
            <input type="number" inputMode="decimal" min="0" step="any" className="form-control" value={form.qty} onChange={(e) => set({ qty: e.target.value })} style={{ flex: 1 }} aria-label="수량" />
            <select className="form-control" value={form.qtyMode} onChange={(e) => set({ qtyMode: e.target.value })} style={{ flex: '0 0 96px' }} aria-label="수량 단위">
              <option value="package" disabled={!(material?.packageQty > 0)}>포장</option>
              <option value="base">{material ? baseUnitLabel(material.unit) : 'g·ml·개'}</option>
            </select>
          </div>
        </Field>
        <Field label="공급처" hint="단가표 공급처가 기본값입니다.">
          <input type="text" className="form-control" value={form.supplier} onChange={(e) => set({ supplier: e.target.value })} />
        </Field>
      </div>

      <div style={gridStyle}>
        <Field label="공급사 로트번호" hint={previewLotNo ? `비우면 내부 번호 ${previewLotNo}` : '비우면 내부 번호(원료코드-입고일-순번)를 붙입니다.'}>
          <input type="text" className="form-control" value={form.supplierLotNo} onChange={(e) => set({ supplierLotNo: e.target.value })} />
        </Field>
        <Field label="소비기한" required={expiryRequired(material)} hint={material && !expiryRequired(material) ? '부자재는 비워 둘 수 있습니다.' : null}>
          <input type="date" className="form-control" value={form.expiryDate} min={form.receivedDate || undefined} onChange={(e) => set({ expiryDate: e.target.value })} />
        </Field>
        <Field label="제조일자">
          <input type="date" className="form-control" value={form.manufacturedDate} max={form.receivedDate || undefined} onChange={(e) => set({ manufacturedDate: e.target.value })} />
        </Field>
      </div>

      <fieldset style={{ border: '1px solid var(--border-color)', borderRadius: '12px', padding: '12px 14px', margin: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <legend style={{ fontSize: '0.84rem', fontWeight: 700, padding: '0 6px' }}>입고 검사 <span style={{ color: 'var(--color-danger)' }}>*</span></legend>
        {INSPECTION_ITEMS.map(item => (
          <div key={item.key} style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <span style={{ minWidth: '70px', fontSize: '0.86rem' }}>{item.label}</span>
            <ChipGroup
              ariaLabel={`${item.label} 검사`}
              options={PASS_OPTIONS}
              value={form.inspection[item.key]}
              onChange={(v) => {
                setForm(f => ({ ...f, inspection: { ...f.inspection, [item.key]: v } }));
                setReview(null);
                setSavedNote('');
              }}
            />
          </div>
        ))}
        <div style={gridStyle}>
          <Field label="확인자" required>
            <select className="form-control" value={form.inspectedBy} onChange={(e) => set({ inspectedBy: e.target.value })}>
              <option value="">선택</option>
              {activeProfiles.map(p => <option key={p.id} value={p.id}>{p.display_name}</option>)}
            </select>
          </Field>
          <Field label="검사 메모">
            <input type="text" className="form-control" value={form.inspectionNote} onChange={(e) => set({ inspectionNote: e.target.value })} placeholder="예: 입고 온도 3℃" />
          </Field>
        </div>
        {rejected && (
          <Field label="부적합 사유" required hint="부적합이면 재고에 넣지 않고 부적합·반품 기록만 남깁니다.">
            <input type="text" className="form-control" value={form.rejectReason} onChange={(e) => set({ rejectReason: e.target.value })} />
          </Field>
        )}
      </fieldset>

      {canSeePrices && !rejected && (
        <Field label="입고 단가 (포장 1개, VAT 포함)" hint={priceRow ? `단가표 현재 단가 ${formatWon(priceRow.priceVatInclusive)} · 비우면 "단가 미입력"으로 남습니다.` : '비우면 "단가 미입력"으로 남습니다.'}>
          <input type="number" inputMode="numeric" min="0" step="any" className="form-control" value={form.price} onChange={(e) => set({ price: e.target.value })} style={{ maxWidth: '240px' }} />
        </Field>
      )}

      <ErrorList errors={errors} />
      {savedNote && <div role="status" style={{ fontSize: '0.86rem', color: '#047857', fontWeight: 600 }}>✓ {savedNote}</div>}

      {review ? (
        <SaveReview
          title={review.rejected ? '부적합·반품 기록을 저장할까요?' : '입고를 저장할까요?'}
          lines={reviewLines}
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
