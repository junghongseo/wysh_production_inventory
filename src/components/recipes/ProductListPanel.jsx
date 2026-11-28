import React, { useMemo } from 'react';

// 레시피 화면 왼쪽: 제품·반제품 목록 (분류 탭, 선택, 삭제)
const isSubProduct = (p) => p.isSubIngredient || p.category === 'sub_ingredient';

// filterTab 은 부모가 들고 있다: 모바일에서 제품을 열면 목록이 사라졌다 다시 나타나도 선택한 분류가 유지되도록
const ProductListPanel = ({ products, selectedProduct, onSelectProduct, onOpenProductModal, onDeleteProduct, filterTab, setFilterTab }) => {

  const subIngredientsList = useMemo(() => products.filter(isSubProduct), [products]);

  const filteredProducts = useMemo(() => {
    if (filterTab === 'yogurt') return products.filter(p => !isSubProduct(p));
    if (filterTab === 'sub_ingredient') return products.filter(isSubProduct);
    return products;
  }, [products, filterTab]);

  return (
    <div className="glass-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <h3 style={{ fontSize: '1.1rem', fontWeight: 600 }}>제품 및 반제품 목록</h3>
          <span style={{ fontSize: '0.7rem', background: 'rgba(2, 132, 199, 0.1)', color: 'var(--color-primary)', padding: '2px 6px', borderRadius: '4px', fontWeight: 600 }}>Admin</span>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button className="btn-primary" onClick={onOpenProductModal} style={{ padding: '6px 12px', fontSize: '0.8rem' }}>
            + 신규 등록
          </button>
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div style={{ display: 'flex', gap: '4px', background: 'var(--bg-tertiary)', padding: '4px', borderRadius: '8px', marginBottom: '12px' }}>
        <button 
          type="button" 
          onClick={() => setFilterTab('all')}
          style={{ flex: 1, padding: '6px', fontSize: '0.78rem', borderRadius: '6px', border: 'none', background: filterTab === 'all' ? 'var(--bg-secondary)' : 'transparent', fontWeight: filterTab === 'all' ? 700 : 500, color: filterTab === 'all' ? 'var(--color-primary)' : 'var(--text-secondary)', cursor: 'pointer' }}
        >
          전체 ({products.length})
        </button>
        <button 
          type="button" 
          onClick={() => setFilterTab('yogurt')}
          style={{ flex: 1, padding: '6px', fontSize: '0.78rem', borderRadius: '6px', border: 'none', background: filterTab === 'yogurt' ? 'var(--bg-secondary)' : 'transparent', fontWeight: filterTab === 'yogurt' ? 700 : 500, color: filterTab === 'yogurt' ? 'var(--color-primary)' : 'var(--text-secondary)', cursor: 'pointer' }}
        >
          요거트 ({products.filter(p => !p.isSubIngredient && p.category !== 'sub_ingredient').length})
        </button>
        <button 
          type="button" 
          onClick={() => setFilterTab('sub_ingredient')}
          style={{ flex: 1, padding: '6px', fontSize: '0.78rem', borderRadius: '6px', border: 'none', background: filterTab === 'sub_ingredient' ? 'var(--bg-secondary)' : 'transparent', fontWeight: filterTab === 'sub_ingredient' ? 700 : 500, color: filterTab === 'sub_ingredient' ? 'var(--color-primary)' : 'var(--text-secondary)', cursor: 'pointer' }}
        >
          반제품 ({subIngredientsList.length})
        </button>
      </div>

      <div id="product-list-container">
        {filteredProducts.length === 0 ? (
          <div className="empty-state">
            <p>등록된 항목이 없습니다.</p>
          </div>
        ) : (
          filteredProducts.map(p => {
            const isSub = p.isSubIngredient || p.category === 'sub_ingredient';
            return (
              <div 
                key={p.id} 
                className={`product-item ${selectedProduct?.id === p.id ? 'active' : ''}`}
                onClick={() => {
                  onSelectProduct(p);
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <span className="name">{p.name}</span>
                    {isSub ? (
                      <span style={{ fontSize: '0.65rem', background: 'rgba(249, 115, 22, 0.12)', color: '#c2410c', padding: '1px 5px', borderRadius: '4px', fontWeight: 600 }}>
                        반제품
                      </span>
                    ) : p.isFlavor ? (
                      <span style={{ fontSize: '0.65rem', background: 'rgba(168, 85, 247, 0.12)', color: 'var(--color-accent, #a855f7)', padding: '1px 5px', borderRadius: '4px', fontWeight: 600 }}>
                        플레이버
                      </span>
                    ) : (
                      <span style={{ fontSize: '0.65rem', background: 'rgba(2, 132, 199, 0.12)', color: 'var(--color-primary)', padding: '1px 5px', borderRadius: '4px', fontWeight: 600 }}>
                        플레인
                      </span>
                    )}
                  </div>
                  <div className="weight">{isSub ? '소분/배합용' : `${p.weight} g`}</div>
                </div>
                <button 
                  className="btn-delete-tiny" 
                  title="항목 삭제"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteProduct(p.id);
                  }}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="3 6 5 6 21 6"></polyline>
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    <line x1="10" y1="11" x2="10" y2="17"></line>
                    <line x1="14" y1="11" x2="14" y2="17"></line>
                  </svg>
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export default ProductListPanel;
