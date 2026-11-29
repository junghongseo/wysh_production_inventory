// 월간 수불부: 원료별 한 달 기록(일자, 구분, 수량, 잔량, 로트, 소비기한, 확인자). 인쇄와 엑셀 내려받기.
// 잔량은 전월 이월을 포함한 원료 누계다.
import React, { useMemo, useState } from 'react';
import { getTodayStr } from '../../utils/date';
import { monthlyLedger, monthlyLedgerSheetRows, monthlyRowNote, MONTHLY_LEDGER_HEADER, formatQty, baseUnitLabel, roundQty } from '../../utils/materialLedger';
import { resolveWorkerName } from '../../utils/permissions';
import { Badge, Field, MaterialSelect, cardStyle, gridStyle, hintStyle, tableWrapStyle, tableStyle, thStyle, tdStyle, numStyle } from './ledgerUi';

const fmt = (n) => roundQty(n).toLocaleString('ko-KR', { maximumFractionDigits: 3 });
const signed = (n) => `${n > 0 ? '+' : ''}${fmt(n)}`;
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// 엑셀 시트 이름: 31자, 특수문자 불가
const sheetName = (name, used) => {
  const base = String(name || '원료').replace(/[\\/?*[\]:]/g, ' ').slice(0, 28) || '원료';
  let n = base;
  for (let i = 2; used.has(n); i++) n = `${base.slice(0, 25)}(${i})`;
  used.add(n);
  return n;
};

const reportHtml = (r) => {
  const unit = baseUnitLabel(r.material.unit);
  const rows = r.rows.map(x => `<tr${x.corrected ? ' class="corrected"' : ''}><td>${esc(x.date)}</td><td>${esc(x.kindLabel)}</td><td class="n">${esc(signed(x.quantity))}</td><td class="n">${esc(fmt(x.balance))}</td><td>${esc(x.lotNo)}</td><td>${esc(x.expiryDate)}</td><td>${esc(x.checker)}</td><td>${esc(monthlyRowNote(x))}</td></tr>`).join('');
  return `<section>
    <h2>${esc(r.material.name)} 월간 수불부 <small>${esc(r.month)} · 단위 ${esc(unit)}</small></h2>
    <table>
      <thead><tr>${MONTHLY_LEDGER_HEADER.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>
        <tr class="sum"><td>${esc(r.from)}</td><td>전월 이월</td><td></td><td class="n">${esc(fmt(r.carried))}</td><td colspan="4"></td></tr>
        ${rows || '<tr><td colspan="8" class="empty">이 달 기록 없음</td></tr>'}
        <tr class="sum"><td>${esc(r.to)}</td><td>월 합계</td><td></td><td class="n">${esc(fmt(r.closing))}</td><td colspan="4">들어옴 ${esc(fmt(r.totalIn))} · 나감 ${esc(fmt(r.totalOut))}</td></tr>
      </tbody>
    </table>
  </section>`;
};

const printReports = (reports, month) => {
  const win = window.open('', '_blank');
  if (!win) { window.alert('인쇄 창을 열지 못했습니다. 팝업 차단을 풀어 주세요.'); return; }
  win.document.write(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>WYSH 원료 수불부 ${esc(month)}</title>
  <style>
    body { font-family: 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif; margin: 16px; color: #111; }
    h1 { font-size: 16px; margin: 0 0 12px; }
    h2 { font-size: 14px; margin: 18px 0 6px; } h2 small { font-weight: normal; color: #555; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border: 1px solid #999; padding: 4px 6px; text-align: left; }
    th { background: #eee; } .n { text-align: right; white-space: nowrap; }
    .sum td { background: #f7f7f7; font-weight: bold; } .corrected td { color: #777; text-decoration: line-through; }
    .empty { text-align: center; color: #777; }
    .sign { margin-top: 16px; font-size: 12px; text-align: right; }
    section { page-break-inside: avoid; } section + section { page-break-before: always; }
    @media print { body { margin: 0; } }
  </style></head><body>
  <h1>WYSH 원료 수불부 · ${esc(month)}</h1>
  ${reports.map(reportHtml).join('')}
  <div class="sign">출력일 ${esc(getTodayStr())} · 확인자 ________________ (서명)</div>
  <script>window.onload = function () { window.print(); };</script>
  </body></html>`);
  win.document.close();
};

export default function MonthlyLedger({ materials, lots, entries, profilesById }) {
  const [month, setMonth] = useState(getTodayStr().slice(0, 7));
  const [materialId, setMaterialId] = useState('');

  const nameOf = useMemo(() => (id) => (id ? resolveWorkerName(id, '', profilesById) : ''), [profilesById]);
  const material = materials.find(m => m.id === materialId) || null;
  const report = useMemo(() => (material ? monthlyLedger(material, lots, entries, month, nameOf) : null), [material, lots, entries, month, nameOf]);

  // 전체 출력: 그달 기록이 있거나 이월 잔량이 있는 원료
  const allReports = useMemo(() => materials
    .map(m => monthlyLedger(m, lots, entries, month, nameOf))
    .filter(r => r && (r.rows.length > 0 || r.carried !== 0)), [materials, lots, entries, month, nameOf]);

  const targets = material ? (report ? [report] : []) : allReports;

  const downloadExcel = async () => {
    if (targets.length === 0) { window.alert('내려받을 기록이 없습니다.'); return; }
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();
    const used = new Set();
    targets.forEach(r => {
      const ws = XLSX.utils.aoa_to_sheet(monthlyLedgerSheetRows(r));
      ws['!cols'] = [{ wch: 11 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 22 }, { wch: 11 }, { wch: 10 }, { wch: 30 }];
      XLSX.utils.book_append_sheet(wb, ws, sheetName(r.material.name, used));
    });
    const label = material ? `_${String(material.name).replace(/[\\/:*?"<>|]/g, '')}` : '';
    XLSX.writeFile(wb, `WYSH_원료수불부_${month}${label}.xlsx`);
  };

  return (
    <div className="glass-card" style={cardStyle}>
      <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>월간 수불부</h3>
      <div style={gridStyle}>
        <Field label="월">
          <input type="month" className="form-control" value={month} onChange={(e) => setMonth(e.target.value)} />
        </Field>
        <Field label="원료" hint="비우면 그달 기록이나 잔량이 있는 원료 전체를 출력합니다.">
          <MaterialSelect materials={materials} value={materialId} onChange={setMaterialId} />
        </Field>
      </div>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" className="btn-primary" onClick={() => printReports(targets, month)} disabled={targets.length === 0}>인쇄</button>
        <button type="button" className="btn-secondary" onClick={downloadExcel} disabled={targets.length === 0}>엑셀 내려받기</button>
        <span style={hintStyle}>{material ? material.name : `원료 ${targets.length}개`} · 열: {MONTHLY_LEDGER_HEADER.join(', ')}</span>
      </div>

      {!material && (
        <div style={hintStyle}>원료를 고르면 화면에서 바로 볼 수 있습니다. 전체 출력은 원료마다 한 쪽(엑셀은 한 시트)입니다.</div>
      )}

      {report && (
        <div style={tableWrapStyle}>
          <table style={tableStyle}>
            <thead>
              <tr>{MONTHLY_LEDGER_HEADER.map(h => <th key={h} style={['수량', '잔량'].includes(h) ? { ...thStyle, textAlign: 'right' } : thStyle}>{h}</th>)}</tr>
            </thead>
            <tbody>
              <tr style={{ background: 'var(--bg-tertiary)' }}>
                <td style={tdStyle}>{report.from}</td><td style={tdStyle}><strong>전월 이월</strong></td><td style={numStyle}></td>
                <td style={numStyle}><strong>{formatQty(report.carried, material.unit)}</strong></td><td style={tdStyle} colSpan={4}></td>
              </tr>
              {report.rows.length === 0 && (
                <tr><td colSpan={8} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-secondary)' }}>이 달 기록이 없습니다.</td></tr>
              )}
              {report.rows.map(r => (
                <tr key={r.id} style={r.corrected ? { color: 'var(--text-secondary)', textDecoration: 'line-through' } : undefined}>
                  <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{r.date}</td>
                  <td style={tdStyle}>{r.kindLabel}{r.corrected && <> <Badge tone="danger">정정됨</Badge></>}</td>
                  <td style={numStyle}>{signed(r.quantity)}</td>
                  <td style={numStyle}>{formatQty(r.balance, material.unit)}</td>
                  <td style={tdStyle}>{r.lotNo || '—'}</td>
                  <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{r.expiryDate || '—'}</td>
                  <td style={tdStyle}>{r.checker || '—'}</td>
                  <td style={tdStyle}>{r.reason || '—'}</td>
                </tr>
              ))}
              <tr style={{ background: 'var(--bg-tertiary)' }}>
                <td style={tdStyle}>{report.to}</td><td style={tdStyle}><strong>월 합계</strong></td><td style={numStyle}></td>
                <td style={numStyle}><strong>{formatQty(report.closing, material.unit)}</strong></td>
                <td style={tdStyle} colSpan={4}>들어옴 {formatQty(report.totalIn, material.unit)} · 나감 {formatQty(report.totalOut, material.unit)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
