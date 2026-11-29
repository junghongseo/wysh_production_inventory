// 기록 조회: 기간·원료·구분별 수불 기록. 잔량은 그 기록 뒤의 원료 잔량(전체 기록 누계)이다.
import React, { useMemo, useState } from 'react';
import { getTodayStr } from '../../utils/date';
import { entriesInPeriod, runningBalances, formatQty, LEDGER_KIND_LABELS, roundQty, baseUnitLabel } from '../../utils/materialLedger';
import { resolveWorkerName } from '../../utils/permissions';
import { Badge, MaterialSelect, Field, cardStyle, gridStyle, tableWrapStyle, tableStyle, thStyle, tdStyle, numStyle } from './ledgerUi';

const KIND_TONE = { opening: 'muted', receipt: 'ok', use: 'muted', adjust: 'warn', correction: 'warn', reject: 'danger' };

const monthStart = (today) => `${today.slice(0, 8)}01`;

export default function EntryList({ catalog, materials, lots, entries, profilesById }) {
  const today = getTodayStr();
  const [from, setFrom] = useState(monthStart(today));
  const [to, setTo] = useState(today);
  const [materialId, setMaterialId] = useState('');
  const [kind, setKind] = useState('');

  const materialById = useMemo(() => new Map(catalog.map(m => [m.id, m])), [catalog]);
  const lotById = useMemo(() => new Map(lots.map(l => [l.id, l])), [lots]);
  const running = useMemo(() => runningBalances(entries), [entries]);
  const rows = useMemo(
    () => entriesInPeriod(entries, { from, to, materialId }).filter(e => !kind || e.kind === kind),
    [entries, from, to, materialId, kind]
  );

  const selected = materialId ? materialById.get(materialId) : null;
  const periodTotal = selected ? roundQty(rows.reduce((s, e) => s + e.quantity, 0)) : null;

  return (
    <div className="glass-card" style={cardStyle}>
      <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>기록 조회</h3>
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
            {Object.entries(LEDGER_KIND_LABELS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </Field>
      </div>
      <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
        {rows.length}건{selected && ` · 기간 증감 ${periodTotal > 0 ? '+' : ''}${formatQty(periodTotal, selected.unit)}`}
      </div>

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
              <th style={thStyle}>유통기한</th>
              <th style={thStyle}>확인자·작성자</th>
              <th style={thStyle}>사유</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={9} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-secondary)' }}>이 조건의 기록이 없습니다.</td></tr>
            )}
            {rows.map(e => {
              const m = materialById.get(e.materialId);
              const lot = lotById.get(e.lotId);
              const unit = m?.unit || 'g';
              const inspector = lot?.inspectedBy && e.kind !== 'opening' ? resolveWorkerName(lot.inspectedBy, '', profilesById) : null;
              const writer = resolveWorkerName(e.createdBy, '', profilesById);
              return (
                <tr key={e.id}>
                  <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{e.entryDate}</td>
                  <td style={tdStyle}>{m?.name || e.materialId}</td>
                  <td style={tdStyle}>
                    <Badge tone={KIND_TONE[e.kind]}>{LEDGER_KIND_LABELS[e.kind] || e.kind}</Badge>
                    {e.pending && <> <Badge tone="warn">전송 대기</Badge></>}
                  </td>
                  <td style={numStyle}>{e.quantity > 0 ? '+' : ''}{roundQty(e.quantity).toLocaleString('ko-KR', { maximumFractionDigits: 3 })} {baseUnitLabel(unit)}</td>
                  <td style={numStyle}>{formatQty(running.get(e.id) ?? 0, unit)}</td>
                  <td style={tdStyle}>{lot?.lotNo || '—'}</td>
                  <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{lot?.expiryDate || '—'}</td>
                  <td style={tdStyle}>{inspector && inspector !== writer ? `${inspector} / ${writer}` : writer}</td>
                  <td style={tdStyle}>{e.reason || '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
