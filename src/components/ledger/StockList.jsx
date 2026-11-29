// 재고 현황: 원료별 잔량과 로트(잔량·유통기한). 원가 권한자는 로트의 입고 단가를 보고 "단가 미입력"을 채운다.
import React, { useMemo, useState } from 'react';
import { materialSummaries, summarizeLots, formatQty, priceDiffers } from '../../utils/materialLedger';
import { Badge, chipStyle, cardStyle, tableWrapStyle, tableStyle, thStyle, tdStyle, numStyle, hintStyle, formatWon } from './ledgerUi';
import { newLedgerId } from './useLedgerData';

const CATEGORY_OPTIONS = [
  { value: 'all', label: '전체' },
  { value: 'raw', label: '원재료' },
  { value: 'packaging', label: '부자재' }
];

const lotStatus = (lot) => {
  if (lot.status === 'rejected') return <Badge tone="danger" title={lot.rejectReason}>부적합</Badge>;
  if (lot.isOpening) return <Badge>기초</Badge>;
  return <Badge tone="ok">입고</Badge>;
};

const LotPriceCell = ({ lot, priceRow, myId, onSave, onUpdatePriceTable }) => {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  if (lot.status === 'rejected') return <span style={{ color: 'var(--text-secondary)' }}>—</span>;

  const submit = () => {
    const n = Number(value);
    if (value === '' || !Number.isFinite(n) || n < 0) { window.alert('단가를 0 이상 숫자로 입력하세요.'); return; }
    const ok = window.confirm(`로트 ${lot.lotNo} 입고 단가를 ${formatWon(n)}(포장 1개, VAT 포함)으로 저장할까요?\n단가는 이력으로 남고 지울 수 없습니다.`);
    if (!ok) return;
    onSave([{ kind: 'ledgerLotPrice', payload: { id: newLedgerId(), lotId: lot.id, priceVatInclusive: n, createdBy: myId } }]);
    if (priceRow && priceDiffers(n, priceRow.priceVatInclusive)
      && window.confirm(`단가표의 현재 단가 ${formatWon(priceRow.priceVatInclusive)}과 다릅니다.\n단가표도 이 값으로 바꿀까요?`)) {
      onUpdatePriceTable(priceRow, n);
    }
    setEditing(false);
    setValue('');
  };

  if (editing) {
    return (
      <span style={{ display: 'inline-flex', gap: '4px', alignItems: 'center' }}>
        <input type="number" min="0" step="any" className="form-control" value={value} autoFocus onChange={(e) => setValue(e.target.value)} style={{ width: '110px', padding: '4px 8px' }} aria-label={`${lot.lotNo} 입고 단가`} />
        <button type="button" className="btn-primary" onClick={submit} style={{ padding: '4px 10px' }}>저장</button>
        <button type="button" className="btn-secondary" onClick={() => setEditing(false)} style={{ padding: '4px 10px' }}>취소</button>
      </span>
    );
  }
  return (
    <span style={{ display: 'inline-flex', gap: '6px', alignItems: 'center', whiteSpace: 'nowrap' }}>
      {lot.price ? formatWon(lot.price.priceVatInclusive) : <Badge tone="warn">단가 미입력</Badge>}
      <button
        type="button"
        className="btn-secondary"
        onClick={() => { setValue(lot.price ? String(lot.price.priceVatInclusive) : (priceRow ? String(priceRow.priceVatInclusive) : '')); setEditing(true); }}
        style={{ padding: '2px 8px', fontSize: '0.76rem' }}
      >
        {lot.price ? '변경' : '입력'}
      </button>
    </span>
  );
};

export default function StockList({ catalog, materials, lots, entries, prices, canSeePrices, priceTable, myId, onSave, onUpdatePriceTable, showInactive, setShowInactive }) {
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState(null);

  const summaries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return materialSummaries(materials, lots, entries).filter(s =>
      (category === 'all' || (category === 'packaging' ? s.material.category === 'packaging' : s.material.category !== 'packaging'))
      && (!q || `${s.material.name} ${s.material.manufacturer} ${s.material.supplier}`.toLowerCase().includes(q)));
  }, [materials, lots, entries, category, query]);

  const unpricedCount = useMemo(() => {
    if (!canSeePrices) return 0;
    const priced = new Set(prices.map(p => p.lotId));
    return lots.filter(l => !l.isOpening && l.status === 'accepted' && !priced.has(l.id)).length;
  }, [canSeePrices, lots, prices]);

  const excludedCount = catalog.filter(m => m.ledgerExcluded).length;
  const inactiveCount = catalog.filter(m => !m.ledgerExcluded && m.isInactive).length;

  return (
    <div className="glass-card" style={cardStyle}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
        <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, marginRight: 'auto' }}>재고 현황</h3>
        <div style={{ display: 'flex', gap: '6px' }}>
          {CATEGORY_OPTIONS.map(o => (
            <button key={o.value} type="button" aria-pressed={category === o.value} style={chipStyle(category === o.value)} onClick={() => setCategory(o.value)}>{o.label}</button>
          ))}
        </div>
        <input type="search" className="form-control" placeholder="원료 검색" value={query} onChange={(e) => setQuery(e.target.value)} style={{ maxWidth: '200px' }} aria-label="원료 검색" />
      </div>
      <div style={{ ...hintStyle, marginTop: 0, display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
        <span>잔량은 수불 기록을 합산한 값입니다.</span>
        {excludedCount > 0 && <span>수불부 관리 제외 {excludedCount}개는 보이지 않습니다.</span>}
        {inactiveCount > 0 && (
          <label style={{ display: 'inline-flex', gap: '4px', alignItems: 'center', cursor: 'pointer' }}>
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
            사용 중지 {inactiveCount}개 표시
          </label>
        )}
        {unpricedCount > 0 && <Badge tone="warn">단가 미입력 로트 {unpricedCount}개</Badge>}
      </div>

      <div style={tableWrapStyle}>
        <table style={tableStyle}>
          <thead>
            <tr>
              <th style={thStyle}>원료</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>잔량</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>남은 로트</th>
              <th style={thStyle}>가장 빠른 유통기한</th>
            </tr>
          </thead>
          <tbody>
            {summaries.length === 0 && (
              <tr><td style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-secondary)' }} colSpan={4}>표시할 원료가 없습니다.</td></tr>
            )}
            {summaries.map(s => {
              const isOpen = openId === s.material.id;
              const materialLots = isOpen ? summarizeLots(lots.filter(l => l.materialId === s.material.id), entries, prices) : [];
              const priceRow = canSeePrices ? priceTable.find(p => p.id === s.material.id) : null;
              return (
                <React.Fragment key={s.material.id}>
                  <tr
                    onClick={() => setOpenId(isOpen ? null : s.material.id)}
                    style={{ cursor: 'pointer', background: isOpen ? 'var(--bg-tertiary)' : undefined }}
                    aria-expanded={isOpen}
                  >
                    <td style={tdStyle}>
                      <span style={{ marginRight: '6px', color: 'var(--text-secondary)' }}>{isOpen ? '▾' : '▸'}</span>
                      <strong>{s.material.name}</strong>
                      {s.material.manufacturer && <span style={{ color: 'var(--text-secondary)' }}> · {s.material.manufacturer}</span>}
                      {s.material.isInactive && <> <Badge>사용 중지</Badge></>}
                    </td>
                    <td style={numStyle}>{s.hasRecords ? formatQty(s.balance, s.material.unit) : <span style={{ color: 'var(--text-secondary)' }}>기록 없음</span>}</td>
                    <td style={numStyle}>{s.openLotCount}</td>
                    <td style={tdStyle}>{s.nearestExpiry || '—'}</td>
                  </tr>
                  {isOpen && (
                    <tr>
                      <td colSpan={4} style={{ ...tdStyle, background: 'var(--bg-secondary)', padding: '10px' }}>
                        {materialLots.length === 0 ? (
                          <span style={{ color: 'var(--text-secondary)' }}>로트가 없습니다. 기초 재고나 입고를 먼저 등록하세요.</span>
                        ) : (
                          <div style={tableWrapStyle}>
                            <table style={tableStyle}>
                              <thead>
                                <tr>
                                  <th style={thStyle}>로트번호</th>
                                  <th style={thStyle}>구분</th>
                                  <th style={thStyle}>입고일</th>
                                  <th style={thStyle}>유통기한</th>
                                  <th style={{ ...thStyle, textAlign: 'right' }}>입고량</th>
                                  <th style={{ ...thStyle, textAlign: 'right' }}>잔량</th>
                                  <th style={thStyle}>공급처</th>
                                  {canSeePrices && <th style={thStyle}>입고 단가</th>}
                                </tr>
                              </thead>
                              <tbody>
                                {materialLots.map(l => (
                                  <tr key={l.id}>
                                    <td style={tdStyle}>
                                      {l.lotNo}
                                      {l.lotNoInternal && <span style={{ color: 'var(--text-secondary)', fontSize: '0.76rem' }}> (내부)</span>}
                                      {l.pending && <> <Badge tone="warn">전송 대기</Badge></>}
                                    </td>
                                    <td style={tdStyle}>{lotStatus(l)}</td>
                                    <td style={tdStyle}>{l.receivedDate}</td>
                                    <td style={tdStyle}>{l.expiryDate}</td>
                                    <td style={numStyle}>{formatQty(l.receivedQty, s.material.unit)}</td>
                                    <td style={numStyle}>{l.status === 'rejected' ? '—' : formatQty(l.balance, s.material.unit)}</td>
                                    <td style={tdStyle}>{l.supplier || '—'}</td>
                                    {canSeePrices && (
                                      <td style={tdStyle}>
                                        <LotPriceCell lot={l} priceRow={priceRow} myId={myId} onSave={onSave} onUpdatePriceTable={onUpdatePriceTable} />
                                      </td>
                                    )}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
