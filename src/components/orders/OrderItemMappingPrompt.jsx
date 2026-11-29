// 주문 상품명 ↔ 앱 제품 연결 묻기 (설계 문서 5장, 8장 3단계 PR I).
// 출고표를 저장할 때 연결표에 없는 상품명이 있으면 한 번 묻고 기억한다.
// "요거트 몇 개로 칠지"는 박스를 고르는 데 쓴다(묶음 상품은 2 이상, 요거트가 아닌 상품은 0).
// 건너뛰면 연결하지 않은 채 저장하고, 포장재 계산은 수량 그대로 센다(경고).
import React, { useMemo, useState } from 'react';
import { resolveProductCategory } from '../../utils/productCategory';
import { validateMappings } from '../../utils/shippingPackaging';

const cellStyle = { padding: '8px 10px', borderBottom: '1px solid var(--border-color)', verticalAlign: 'middle', fontSize: '0.86rem' };
const headStyle = { ...cellStyle, textAlign: 'left', background: 'var(--bg-tertiary)', color: 'var(--text-secondary)', fontWeight: 700, whiteSpace: 'nowrap' };

/**
 * props: names(연결 없는 상품명), products, onSubmit(forms) — forms: [{ orderName, productId, yogurtsPerUnit }], onSkip(), onCancel()
 */
export default function OrderItemMappingPrompt({ names, products = [], onSubmit, onSkip, onCancel }) {
  const yogurtProducts = useMemo(
    () => products.filter(p => !resolveProductCategory(p).isSubIngredient).slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko')),
    [products]
  );
  const [forms, setForms] = useState(() => names.map(name => ({ orderName: name, productId: '', yogurtsPerUnit: '1' })));
  const [errors, setErrors] = useState([]);
  const set = (i, patch) => { setForms(prev => prev.map((f, j) => (j === i ? { ...f, ...patch } : f))); setErrors([]); };

  const submit = () => {
    const errs = validateMappings(forms);
    setErrors(errs);
    if (errs.length === 0) onSubmit(forms);
  };

  return (
    <div className="modal-overlay open" style={{ zIndex: 9000 }}>
      <div className="modal-content" role="dialog" aria-label="새 주문 상품명 연결" style={{ width: '640px', padding: '20px 22px', gap: '14px', overflowY: 'auto' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>새 주문 상품명 연결</h3>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
            처음 보는 상품명입니다. 앱 제품과 "요거트 몇 개로 칠지"를 정하면 기억해 두고 출고 포장재(박스) 계산에 씁니다.
            묶음 상품은 들어 있는 요거트 수, 요거트가 아닌 상품은 0으로 정하세요.
          </div>
        </div>
        <div style={{ overflowX: 'auto', border: '1px solid var(--border-color)', borderRadius: '10px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={headStyle}>주문 상품명</th>
                <th style={headStyle}>앱 제품 (선택)</th>
                <th style={headStyle}>요거트 몇 개</th>
              </tr>
            </thead>
            <tbody>
              {forms.map((f, i) => (
                <tr key={f.orderName}>
                  <td style={cellStyle}><strong>{f.orderName}</strong></td>
                  <td style={cellStyle}>
                    <select className="form-control" value={f.productId} onChange={(e) => set(i, { productId: e.target.value })} aria-label={`${f.orderName} 앱 제품`} style={{ minWidth: '160px' }}>
                      <option value="">연결 안 함</option>
                      {yogurtProducts.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </td>
                  <td style={cellStyle}>
                    <input type="number" min="0" max="999" step="any" inputMode="decimal" className="form-control" value={f.yogurtsPerUnit}
                      onChange={(e) => set(i, { yogurtsPerUnit: e.target.value })} aria-label={`${f.orderName} 요거트 몇 개로 칠지`} style={{ width: '80px' }} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {errors.length > 0 && (
          <ul role="alert" style={{ margin: 0, paddingLeft: '18px', color: '#b91c1c', fontSize: '0.84rem' }}>
            {errors.map(e => <li key={e}>{e}</li>)}
          </ul>
        )}
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap', borderTop: '1px solid var(--border-color)', paddingTop: '12px' }}>
          <button type="button" className="btn-secondary" onClick={onCancel}>취소 (저장 안 함)</button>
          <button type="button" className="btn-secondary" onClick={onSkip}>건너뛰고 저장</button>
          <button type="button" className="btn-primary" onClick={submit}>연결하고 저장</button>
        </div>
      </div>
    </div>
  );
}
