// 실사 조정 (정정·조정 권한): 로트별로 실제로 센 수량을 넣으면 장부와의 차이를 실사 조정 기록으로 남긴다.
// 차이가 없어도 0 으로 남긴다(그날 실사했다는 기록, 월 1회 실사 알림이 본다). 빈 칸은 세지 않은 로트.
import React, { useMemo, useState } from 'react';
import { getTodayStr } from '../../utils/date';
import { validateStocktake, buildStocktake, lotBalancesAsOf, formatQty, baseUnitLabel, roundQty } from '../../utils/materialLedger';
import { Field, ErrorList, SaveReview, Badge, chipStyle, cardStyle, gridStyle, hintStyle, tableWrapStyle, tableStyle, thStyle, tdStyle, numStyle } from './ledgerUi';
import { newLedgerId } from './useLedgerData';

const CATEGORY_OPTIONS = [
  { value: 'all', label: '전체' },
  { value: 'raw', label: '원재료' },
  { value: 'packaging', label: '부자재' }
];

const signed = (n, unit) => `${n > 0 ? '+' : ''}${formatQty(n, unit)}`;

export default function StocktakeForm({ materials, lots, entries, startDate, reminder, myId, onSave }) {
  const today = getTodayStr();
  const [form, setForm] = useState({ date: today, reason: '월간 실사', counts: {} });
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [showEmpty, setShowEmpty] = useState(false);
  const [errors, setErrors] = useState([]);
  const [review, setReview] = useState(null);
  const [savedNote, setSavedNote] = useState('');

  const materialById = useMemo(() => new Map(materials.map(m => [m.id, m])), [materials]);
  const balances = useMemo(() => lotBalancesAsOf(entries, form.date), [entries, form.date]);

  // 실사 대상: 수불부 원료의 정상 로트 중 그날까지 입고된 것. 기본은 장부 잔량이 있는 로트만.
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return materials
      .filter(m => (category === 'all' || (category === 'packaging' ? m.category === 'packaging' : m.category !== 'packaging'))
        && (!q || `${m.name} ${m.manufacturer}`.toLowerCase().includes(q)))
      .map(m => ({
        material: m,
        lots: lots
          .filter(l => l.materialId === m.id && l.status === 'accepted' && !l.pending && (!form.date || l.receivedDate <= form.date)
            && (showEmpty || (balances.get(l.id) || 0) !== 0 || form.counts[l.id] !== undefined))
          .sort((a, b) => (a.expiryDate || '').localeCompare(b.expiryDate || ''))
      }))
      .filter(g => g.lots.length > 0);
  }, [materials, lots, balances, category, query, showEmpty, form.date, form.counts]);

  const touch = () => { setReview(null); setSavedNote(''); };
  const setCount = (lotId, value) => {
    setForm(f => {
      const counts = { ...f.counts };
      if (value === '') delete counts[lotId];
      else counts[lotId] = value;
      return { ...f, counts };
    });
    touch();
  };
  const countedCount = Object.keys(form.counts).length;

  const handleCheck = (e) => {
    e.preventDefault();
    const errs = validateStocktake(form, { startDate, today });
    setErrors(errs);
    if (errs.length > 0) return;
    setReview(buildStocktake(form, lots, entries, { newId: newLedgerId, userId: myId }));
  };

  const handleConfirm = () => {
    onSave(review.map(r => ({ kind: 'ledgerEntry', payload: r.entry })));
    const diffs = review.filter(r => r.diff !== 0).length;
    setSavedNote(`${form.date} 실사 ${review.length}개 로트를 저장했습니다 (차이 있는 로트 ${diffs}개).`);
    setReview(null);
    setForm(f => ({ ...f, counts: {} }));
  };

  if (!startDate) {
    return (
      <div className="glass-card" style={cardStyle}>
        <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>실사 조정</h3>
        <div style={hintStyle}>기초 재고가 없어 아직 실사할 수 없습니다. 기초 재고부터 입력하세요.</div>
      </div>
    );
  }

  return (
    <form className="glass-card" style={cardStyle} onSubmit={handleCheck} noValidate>
      <div>
        <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>실사 조정</h3>
        <p style={hintStyle}>
          로트별로 실제로 센 수량을 기본 단위(g·ml·개)로 입력합니다. 장부와의 차이가 실사 조정 기록으로 남고, 차이가 없어도 실사한 사실이 0으로 남습니다.
          비워 둔 로트는 세지 않은 것으로 봅니다. 월 1회 실사를 권장합니다.
        </p>
        {reminder && (
          <div style={{ fontSize: '0.84rem', color: reminder.due ? '#b45309' : 'var(--text-secondary)', fontWeight: reminder.due ? 700 : 400 }}>
            {reminder.lastDate ? `마지막 실사 ${reminder.lastDate} (${reminder.days}일 전)` : `수불부 시작(${startDate}) 뒤 아직 실사하지 않았습니다`}
            {reminder.due && ' · 실사할 때가 되었습니다.'}
          </div>
        )}
      </div>

      <div style={gridStyle}>
        <Field label="실사일" required hint="장부 잔량은 이날까지의 기록으로 계산합니다.">
          <input type="date" className="form-control" value={form.date} min={startDate} max={today} onChange={(e) => { const v = e.target.value; setForm(f => ({ ...f, date: v })); touch(); }} />
        </Field>
        <Field label="사유" required hint="모든 조정 기록에 같이 남습니다.">
          <input type="text" className="form-control" value={form.reason} onChange={(e) => { const v = e.target.value; setForm(f => ({ ...f, reason: v })); touch(); }} />
        </Field>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: '6px' }}>
          {CATEGORY_OPTIONS.map(o => (
            <button key={o.value} type="button" aria-pressed={category === o.value} style={chipStyle(category === o.value)} onClick={() => setCategory(o.value)}>{o.label}</button>
          ))}
        </div>
        <input type="search" className="form-control" placeholder="원료 검색" value={query} onChange={(e) => setQuery(e.target.value)} style={{ maxWidth: '200px' }} aria-label="실사 원료 검색" />
        <label style={{ display: 'inline-flex', gap: '4px', alignItems: 'center', fontSize: '0.84rem', cursor: 'pointer' }}>
          <input type="checkbox" checked={showEmpty} onChange={(e) => setShowEmpty(e.target.checked)} />
          장부 잔량 0 로트도 보기
        </label>
        <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>입력 {countedCount}개 로트</span>
      </div>

      <div style={tableWrapStyle}>
        <table style={tableStyle}>
          <thead>
            <tr>
              <th style={thStyle}>원료</th>
              <th style={thStyle}>로트</th>
              <th style={thStyle}>소비기한</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>장부 잔량</th>
              <th style={thStyle}>실사 수량</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>차이</th>
            </tr>
          </thead>
          <tbody>
            {groups.length === 0 && (
              <tr><td colSpan={6} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-secondary)' }}>실사할 로트가 없습니다.</td></tr>
            )}
            {groups.map(g => g.lots.map((l, i) => {
              const book = balances.get(l.id) || 0;
              const value = form.counts[l.id] ?? '';
              const n = value === '' ? null : Number(value);
              const diff = n !== null && Number.isFinite(n) ? roundQty(n - book) : null;
              return (
                <tr key={l.id}>
                  <td style={tdStyle}>{i === 0 ? <strong>{g.material.name}</strong> : ''}</td>
                  <td style={tdStyle}>{l.lotNo}</td>
                  <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{l.expiryDate || '—'}</td>
                  <td style={numStyle}>{formatQty(book, g.material.unit)}</td>
                  <td style={tdStyle}>
                    <span style={{ display: 'inline-flex', gap: '4px', alignItems: 'center' }}>
                      <input type="number" inputMode="decimal" min="0" step="any" className="form-control" value={value} onChange={(e) => setCount(l.id, e.target.value)} aria-label={`${g.material.name} ${l.lotNo} 실사 수량`} style={{ width: '110px', padding: '4px 8px' }} />
                      <span style={{ color: 'var(--text-secondary)' }}>{baseUnitLabel(g.material.unit)}</span>
                    </span>
                  </td>
                  <td style={numStyle}>
                    {diff === null ? '—' : diff === 0 ? <Badge tone="ok">일치</Badge> : <Badge tone="warn">{signed(diff, g.material.unit)}</Badge>}
                  </td>
                </tr>
              );
            }))}
          </tbody>
        </table>
      </div>

      <ErrorList errors={errors} />
      {savedNote && <div role="status" style={{ fontSize: '0.86rem', color: '#047857', fontWeight: 600 }}>✓ {savedNote}</div>}

      {review ? (
        <SaveReview
          title={`${form.date} 실사 ${review.length}개 로트를 저장할까요?`}
          lines={[
            `사유: ${form.reason.trim()}`,
            ...review.map(r => {
              const m = materialById.get(r.lot.materialId);
              const unit = m?.unit;
              return `${m?.name || ''} · 로트 ${r.lot.lotNo} · 장부 ${formatQty(r.book, unit)} → 실사 ${formatQty(r.counted, unit)} (${r.diff === 0 ? '차이 없음' : signed(r.diff, unit)})`;
            })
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
