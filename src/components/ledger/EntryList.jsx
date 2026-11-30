// 기록 조회: 기간·원료·구분별 수불 기록. 잔량은 그 기록 뒤의 원료 잔량(전체 기록 누계)이다.
// 정정·조정 권한자는 기록을 정정(취소 + 바른 수량의 새 기록)할 수 있다. 원래 기록은 지우지 않는다.
import React, { useMemo, useState } from 'react';
import { getTodayStr } from '../../utils/date';
import {
  entriesInPeriod, runningBalances, formatQty, roundQty, baseUnitLabel,
  correctedIds, correctionBlocker, validateCorrection, buildCorrection,
  entryKindLabel, ENTRY_KIND_FILTERS, entryMatchesKind, isTransferEntry
} from '../../utils/materialLedger';
import { resolveWorkerName } from '../../utils/permissions';
import { Badge, MaterialSelect, Field, ErrorList, SaveReview, cardStyle, gridStyle, hintStyle, tableWrapStyle, tableStyle, thStyle, tdStyle, numStyle } from './ledgerUi';
import { newLedgerId } from './useLedgerData';

const KIND_TONE = { opening: 'muted', receipt: 'ok', use: 'muted', adjust: 'warn', correction: 'warn', reject: 'danger' };

const monthStart = (today) => `${today.slice(0, 8)}01`;

const signedQty = (q, unit) => `${q > 0 ? '+' : ''}${roundQty(q).toLocaleString('ko-KR', { maximumFractionDigits: 3 })} ${baseUnitLabel(unit)}`;

const REPLACE_HINT = {
  use: '실제로 쓴 양 (양수로 입력)',
  receipt: '실제 입고량',
  opening: '실제 기초 재고량',
  adjust: '바른 조정 수량 (+ 늘림, - 줄임)'
};

/** 정정 입력: 사유(필수)와 바른 수량(비우면 취소만) */
function CorrectionPanel({ target, material, lot, entries, myId, onSave, onClose }) {
  const [form, setForm] = useState({ reason: '', replaceQty: '' });
  const [errors, setErrors] = useState([]);
  const [review, setReview] = useState(null);
  const unit = material?.unit || 'g';

  const handleCheck = () => {
    const errs = validateCorrection(target, form, { entries, material });
    setErrors(errs);
    if (errs.length > 0) return;
    setReview(buildCorrection(target, form, { newId: newLedgerId, userId: myId }));
  };

  const handleConfirm = () => {
    onSave(review.map(e => ({ kind: 'ledgerEntry', payload: e })));
    onClose(`${target.entryDate} ${material?.name || ''} ${entryKindLabel(target)} 기록을 정정했습니다.`);
  };

  return (
    <div style={{ padding: '12px 14px', borderRadius: '12px', border: '1px solid rgba(245, 158, 11, 0.45)', background: 'rgba(245, 158, 11, 0.06)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <strong>기록 정정</strong>
      <div style={{ fontSize: '0.86rem' }}>
        {target.entryDate} · {material?.name} · {entryKindLabel(target)} {signedQty(target.quantity, unit)} · 로트 {lot?.lotNo || '—'}
      </div>
      <div style={hintStyle}>
        원래 기록은 그대로 두고, 같은 일자에 그 수량을 정확히 취소하는 정정 기록을 남깁니다. 바른 수량을 넣으면 그 값으로 새 기록도 함께 남깁니다.
        한 기록은 한 번만 정정할 수 있습니다.
      </div>
      <div style={gridStyle}>
        <Field label="정정 사유" required>
          <input type="text" className="form-control" value={form.reason} onChange={(e) => { const v = e.target.value; setForm(f => ({ ...f, reason: v })); setReview(null); }} placeholder="예: 수량 오기" />
        </Field>
        <Field label={`바른 수량 (${baseUnitLabel(unit)})`} hint={`비우면 취소만 합니다. ${isTransferEntry(target) ? '실제로 가져간 양 (양수로 입력)' : (REPLACE_HINT[target.kind] || '')}`}>
          <input type="number" inputMode="decimal" step="any" className="form-control" value={form.replaceQty} onChange={(e) => { const v = e.target.value; setForm(f => ({ ...f, replaceQty: v })); setReview(null); }} />
        </Field>
      </div>
      <ErrorList errors={errors} />
      {review ? (
        <SaveReview
          title="이 정정을 저장할까요?"
          lines={review.map(e => (e.kind === 'correction'
            ? `정정 기록 ${signedQty(e.quantity, unit)} (원래 기록 취소) · 사유: ${e.reason}`
            : `새 ${entryKindLabel(e)} 기록 ${signedQty(e.quantity, unit)}`))}
          onConfirm={handleConfirm}
          onCancel={() => setReview(null)}
        />
      ) : (
        <div style={{ display: 'flex', gap: '8px' }}>
          <button type="button" className="btn-primary" onClick={handleCheck}>확인</button>
          <button type="button" className="btn-secondary" onClick={() => onClose('')}>닫기</button>
        </div>
      )}
    </div>
  );
}

// focusPlan: { id, name } — 그 생산계획의 기록만 본다 (리포트 수정 후 "사용량을 다시 확인하세요"에서 열 때). 기간은 비워 전체.
export default function EntryList({ catalog, materials, lots, entries, profilesById, canAdjust = false, myId = null, onSave, focusPlan = null }) {
  const today = getTodayStr();
  const [planFilter, setPlanFilter] = useState(() => focusPlan?.id || '');
  const [from, setFrom] = useState(() => (focusPlan?.id ? '' : monthStart(today)));
  const [to, setTo] = useState(today);
  const [materialId, setMaterialId] = useState('');
  const [kind, setKind] = useState('');
  const [correcting, setCorrecting] = useState(null);
  const [savedNote, setSavedNote] = useState('');

  const materialById = useMemo(() => new Map(catalog.map(m => [m.id, m])), [catalog]);
  const lotById = useMemo(() => new Map(lots.map(l => [l.id, l])), [lots]);
  const running = useMemo(() => runningBalances(entries), [entries]);
  const corrected = useMemo(() => correctedIds(entries), [entries]);
  const entryById = useMemo(() => new Map(entries.map(e => [e.id, e])), [entries]);
  const target = correcting ? entryById.get(correcting) : null;
  const rows = useMemo(
    () => entriesInPeriod(entries, { from, to, materialId, planId: planFilter }).filter(e => entryMatchesKind(e, kind)),
    [entries, from, to, materialId, planFilter, kind]
  );

  const selected = materialId ? materialById.get(materialId) : null;
  const periodTotal = selected ? roundQty(rows.reduce((s, e) => s + e.quantity, 0)) : null;

  return (
    <div className="glass-card" style={cardStyle}>
      <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>기록 조회</h3>
      {planFilter && (
        <div role="status" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', padding: '10px 12px', borderRadius: '10px', background: 'rgba(245, 158, 11, 0.08)', border: '1px solid rgba(245, 158, 11, 0.4)', fontSize: '0.86rem' }}>
          <span>
            생산계획 <strong>{focusPlan?.id === planFilter && focusPlan?.name ? focusPlan.name : planFilter}</strong>의 기록만 보는 중입니다.
            {canAdjust ? ' 실제와 다른 사용 기록은 "정정"으로 바로잡으세요.' : ' 정정은 수불부 정정·조정 권한자가 합니다.'}
          </span>
          <button type="button" className="btn-secondary" style={{ padding: '2px 10px', fontSize: '0.78rem' }}
            onClick={() => { setPlanFilter(''); if (!from) setFrom(monthStart(today)); }}>
            모든 기록 보기
          </button>
        </div>
      )}
      <div style={gridStyle}>
        <Field label="시작">
          <input type="date" className="form-control" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="끝">
          <input type="date" className="form-control" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Field label="원료">
          <MaterialSelect materials={materials} value={materialId} onChange={setMaterialId} />
        </Field>
        <Field label="구분">
          <select className="form-control" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">전체</option>
            {ENTRY_KIND_FILTERS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
          </select>
        </Field>
      </div>
      <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
        {rows.length}건{selected && ` · 기간 증감 ${periodTotal > 0 ? '+' : ''}${formatQty(periodTotal, selected.unit)}`}
      </div>

      {savedNote && <div role="status" style={{ fontSize: '0.86rem', color: '#047857', fontWeight: 600 }}>✓ {savedNote}</div>}
      {target && (
        <CorrectionPanel
          key={target.id}
          target={target}
          material={materialById.get(target.materialId)}
          lot={lotById.get(target.lotId)}
          entries={entries}
          myId={myId}
          onSave={onSave}
          onClose={(note) => { setCorrecting(null); setSavedNote(note); }}
        />
      )}

      <div style={tableWrapStyle}>
        <table style={tableStyle}>
          <thead>
            <tr>
              <th style={thStyle}>일자</th>
              <th style={thStyle}>원료</th>
              <th style={thStyle}>구분</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>수량</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>잔량</th>
              <th style={thStyle}>로트</th>
              <th style={thStyle}>소비기한</th>
              <th style={thStyle}>확인자·작성자</th>
              <th style={thStyle}>사유</th>
              {canAdjust && <th style={thStyle} aria-label="정정"></th>}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={canAdjust ? 10 : 9} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-secondary)' }}>이 조건의 기록이 없습니다.</td></tr>
            )}
            {rows.map(e => {
              const m = materialById.get(e.materialId);
              const lot = lotById.get(e.lotId);
              const unit = m?.unit || 'g';
              const inspector = lot?.inspectedBy && e.kind !== 'opening' ? resolveWorkerName(lot.inspectedBy, '', profilesById) : null;
              const writer = resolveWorkerName(e.createdBy, '', profilesById);
              const isCorrected = corrected.has(e.id);
              const original = e.correctsId ? entryById.get(e.correctsId) : null;
              const blocker = canAdjust ? correctionBlocker(e, entries) : 'no';
              const rowStyle = isCorrected
                ? { color: 'var(--text-secondary)', textDecoration: 'line-through' }
                : (correcting === e.id ? { background: 'rgba(245, 158, 11, 0.08)' } : undefined);
              return (
                <tr key={e.id} style={rowStyle}>
                  <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{e.entryDate}</td>
                  <td style={tdStyle}>{m?.name || e.materialId}</td>
                  <td style={tdStyle}>
                    <Badge tone={isTransferEntry(e) ? 'warn' : KIND_TONE[e.kind]}>{entryKindLabel(e)}</Badge>
                    {e.pending && <> <Badge tone="warn">전송 대기</Badge></>}
                    {isCorrected && <> <Badge tone="danger">정정됨</Badge></>}
                  </td>
                  <td style={numStyle}>{signedQty(e.quantity, unit)}</td>
                  <td style={numStyle}>{formatQty(running.get(e.id) ?? 0, unit)}</td>
                  <td style={tdStyle}>{lot?.lotNo || '—'}</td>
                  <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{lot?.expiryDate || '—'}</td>
                  <td style={tdStyle}>{inspector && inspector !== writer ? `${inspector} / ${writer}` : writer}</td>
                  <td style={tdStyle}>
                    {e.reason || '—'}
                    {original && <div style={{ ...hintStyle, whiteSpace: 'nowrap' }}>취소한 기록: {original.entryDate} {entryKindLabel(original)} {signedQty(original.quantity, unit)}</div>}
                  </td>
                  {canAdjust && (
                    <td style={tdStyle}>
                      {!blocker && (
                        <button type="button" className="btn-secondary" style={{ padding: '2px 8px', fontSize: '0.76rem', whiteSpace: 'nowrap' }} onClick={() => { setCorrecting(e.id); setSavedNote(''); }}>
                          정정
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
