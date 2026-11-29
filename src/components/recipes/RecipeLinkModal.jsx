import React, { useMemo, useState } from 'react';
import { FREE_MATERIAL_ID } from '../../utils/costCalculator';
import { applyLinksToProducts } from '../../utils/recipeLinks';

const isSubProduct = (p) => !!p && (p.isSubIngredient || p.category === 'sub_ingredient');

const STATUS_LABEL = {
  learned: '다른 제품 연결',
  exact: '이름 같음',
  auto: '자동 매칭',
  linked: '이름 같음',
  product: '같은 이름 반제품'
};

// 이름으로만 연결된 레시피 원재료를 단가표·반제품·0원 처리에 한꺼번에 연결한다.
// groups: findUnlinkedIngredients() 결과
const RecipeLinkModal = ({ groups, products, materials, onSave, onClose }) => {
  const productsById = useMemo(() => Object.fromEntries(products.map(p => [p.id, p])), [products]);
  const subProducts = useMemo(
    () => products.filter(isSubProduct).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko')),
    [products]
  );
  const rawMaterials = useMemo(
    () => materials.filter(m => m.category === 'raw').sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko')),
    [materials]
  );

  // 반제품 안에는 반제품을 넣지 않는다 (레시피 편집 화면과 같은 규칙)
  const allowSub = (group) => !group.rows.some(r => isSubProduct(productsById[r.productId]));

  const [links, setLinks] = useState(() => Object.fromEntries(groups.map(g => {
    const v = g.suggestion.value;
    return [g.key, v.startsWith('sub:') && !allowSub(g) ? '' : v];
  })));

  const chosen = groups.filter(g => links[g.key]);
  const pendingProducts = useMemo(
    () => applyLinksToProducts(products, links, materials),
    [products, links, materials]
  );

  const handleSave = () => {
    if (pendingProducts.length === 0) return;
    onSave(pendingProducts, links);
  };

  return (
    <div className="modal-overlay open" onClick={onClose} style={{ zIndex: 11000, padding: '16px' }}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '760px', width: '100%', margin: 'auto' }}>
        <div className="modal-header">
          <h2>레시피 원재료 한꺼번에 연결</h2>
          <button type="button" className="close-btn" onClick={onClose} aria-label="닫기" style={{ background: 'transparent', border: 'none', color: 'inherit', fontSize: '1.5rem', lineHeight: 1, width: 'auto', height: 'auto', cursor: 'pointer' }}>×</button>
        </div>
        <div style={{ padding: '16px 20px 20px' }}>
        <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 12px' }}>
          아래 원재료는 이름으로만 이어져 있습니다. 원료 수불부는 단가표 항목으로 사용량을 기록하므로, 각 원재료를 단가표 원재료·반제품·0원 처리 중 하나에 연결해 주세요.
          추천 값은 지금 원가 계산에 쓰이는 연결입니다. 같은 이름의 원재료는 모든 제품에서 함께 연결됩니다.
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '60vh', overflowY: 'auto' }}>
          {groups.map(g => {
            const subAllowed = allowSub(g);
            const candidates = (g.suggestion.candidates || []).filter(m => m.category === 'raw');
            const status = g.suggestion.value ? STATUS_LABEL[g.suggestion.status] || '추천' : '직접 선택 필요';
            return (
              <div key={g.key} style={{ border: '1px solid var(--border-color)', borderRadius: '10px', padding: '10px 12px', display: 'flex', flexWrap: 'wrap', gap: '6px 12px', alignItems: 'center' }}>
                <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                  <div style={{ fontWeight: 700 }}>{g.name}</div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    {[...new Set(g.rows.map(r => r.productName))].join(', ')}
                  </div>
                </div>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: g.suggestion.value ? '#0369a1' : '#b45309' }}>{status}</span>
                <select
                  className="form-control"
                  value={links[g.key] || ''}
                  onChange={(e) => setLinks(prev => ({ ...prev, [g.key]: e.target.value }))}
                  aria-label={`${g.name} 연결`}
                  style={{ flex: '0 1 260px', width: 'auto', fontSize: '0.82rem' }}
                >
                  <option value="">연결 선택…</option>
                  {candidates.length > 0 && (
                    <optgroup label="비슷한 단가표 원재료">
                      {candidates.map(m => <option key={`c-${m.id}`} value={`mat:${m.id}`}>{m.name}</option>)}
                    </optgroup>
                  )}
                  {subAllowed && subProducts.length > 0 && (
                    <optgroup label="반제품">
                      {subProducts.filter(s => !g.rows.some(r => r.productId === s.id)).map(s => (
                        <option key={`s-${s.id}`} value={`sub:${s.id}`}>{s.name}</option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="단가표 원재료">
                    {rawMaterials.map(m => <option key={`m-${m.id}`} value={`mat:${m.id}`}>{m.name}</option>)}
                  </optgroup>
                  <option value={FREE_MATERIAL_ID}>0원 처리 (정제수 등)</option>
                </select>
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginTop: '16px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            {chosen.length}/{groups.length}개 선택 · 제품 {pendingProducts.length}개 저장
          </span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" className="btn-secondary" onClick={onClose}>취소</button>
            <button type="button" className="btn-primary" onClick={handleSave} disabled={pendingProducts.length === 0}>
              연결 저장
            </button>
          </div>
        </div>
        </div>
      </div>
    </div>
  );
};

export default RecipeLinkModal;
