// 출고표 재저장 정정 (설계 문서 5장, 8장 3단계 PR J).
// 포장재를 확정한 날의 출고표를 다시 저장해 제안값이 바뀌면, 이전 확정과 새 제안값의 차이를 보여 주고
// 바뀐 포장재만 이전 사용 기록을 정확히 취소(정정)한 뒤 새 수량으로 다시 기록한다. 사유는 "출고표 재저장".
// 정정 기록은 "수불부 정정·조정" 권한자만 남길 수 있어(RLS), 권한이 없으면 차이와 안내만 보여 준다.
import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../AuthContext';
import { useWysh } from '../../WyshContext';
import { mergeCatalogSettings, usageStatus, formatQty, baseUnitLabel, USAGE_LINE_STATUS } from '../../utils/materialLedger';
import { shippingResaveChanges, validateResave, buildResaveCorrection, RESAVE_REASON } from '../../utils/shippingPackaging';
import useLedgerData, { newLedgerId } from './useLedgerData';
import { ErrorList, SaveReview, Badge, hintStyle, tableWrapStyle, tableStyle, thStyle, tdStyle, numStyle } from './ledgerUi';

const previewId = (() => { let n = 0; return () => `preview-${++n}`; })();

/**
 * props
 * - plan: shippingUsagePlan(chart), chartDate
 * - suggest(catalog): suggestShippingUsage 결과
 * - suggestPending: 박스 규칙·연결표를 아직 읽는 중
 * - mode: 'resave'(저장한 화면이 바뀐 포장재를 이미 찾음) | 'auto'(수불부를 아직 못 읽어 여기서 정함)
 * - renderConfirm(): 확정 기록이 없거나 일부 미확정이고 바뀐 포장재가 없을 때 보여 줄 확정 화면
 */
export default function ShippingResaveModal({ plan, chartDate, suggest, suggestPending, mode = 'resave', renderConfirm, onClose, title }) {
  const { can, user } = useAuth();
  const { materialCosts } = useWysh();
  const canSeePrices = can('recipes.cost');
  const canCorrect = can('ledger.adjust');
  const { catalog: serverCatalog, lots, entries, confirmations, loading, error, save, reload } = useLedgerData({ canSeePrices: false });
  const catalog = useMemo(
    () => mergeCatalogSettings(serverCatalog, canSeePrices ? materialCosts : []),
    [serverCatalog, canSeePrices, materialCosts]
  );
  const ready = !loading && !error && catalog.length > 0 && !suggestPending;
  const status = useMemo(() => usageStatus(plan.id, 'shipping', confirmations), [plan.id, confirmations]);
  const suggestion = useMemo(() => (ready ? suggest(catalog) : null), [ready, suggest, catalog]);

  // 바뀐 포장재는 화면을 연 때 한 번 정한다 (정정을 저장한 뒤 다시 계산되어 줄이 사라지지 않게)
  const [changes, setChanges] = useState(null);
  useEffect(() => {
    if (changes || !suggestion) return;
    setChanges(shippingResaveChanges(status, suggestion, { planId: plan.id, entries, catalog }));
  }, [changes, suggestion, status, plan.id, entries, catalog]);

  const [qty, setQty] = useState({});
  const [errors, setErrors] = useState([]);
  const [review, setReview] = useState(null);
  const [savedNote, setSavedNote] = useState('');

  const lines = changes?.lines || [];
  const date = changes?.usageDate || chartDate;
  const form = useMemo(() => ({
    date,
    lines: lines.map(l => ({ ...l, qty: qty[l.materialId] ?? String(l.newSuggested) }))
  }), [date, lines, qty]);
  // 배정 미리 보기 (저장할 때는 새 id 로 다시 만든다)
  const preview = useMemo(() => {
    if (!changes || lines.length === 0) return new Map();
    const valid = form.lines.every(l => l.qty !== '' && Number.isFinite(Number(l.qty)) && Number(l.qty) >= 0);
    if (!valid) return new Map();
    const built = buildResaveCorrection(form, { planId: plan.id, sourceId: chartDate, entries, lots, newId: previewId });
    return new Map(built.results.map(r => [r.materialId, r]));
  }, [changes, lines.length, form, plan.id, chartDate, entries, lots]);

  // 바뀐 포장재가 없음: 확정 기록이 없거나 일부 미확정이면 확정 화면, 다 확정했으면 아무것도 묻지 않고 닫는다
  const noChanges = !!changes && lines.length === 0 && !savedNote;
  const fallToConfirm = noChanges && status.state !== 'done' && !!renderConfirm;
  useEffect(() => {
    if (noChanges && !fallToConfirm) onClose();
  }, [noChanges, fallToConfirm, onClose]);
  if (fallToConfirm) return renderConfirm();
  if (noChanges) return null;
  // 수불부를 아직 못 읽어 여기서 정하는 경우에는 정할 때까지 아무것도 띄우지 않는다
  if (mode === 'auto' && !changes && !error) return null;

  const lotNo = (lotId) => lots.find(x => x.id === lotId)?.lotNo || lotId;
  const describe = (l, r) => {
    if (!r) return '-';
    if (r.status === USAGE_LINE_STATUS.notUsed) return '안 씀 (이전 기록 취소만)';
    if (r.status === USAGE_LINE_STATUS.noLot) return '로트 없음 — 미확정으로 남김';
    return r.allocations.map(a => `${lotNo(a.lotId)} ${formatQty(a.qty, l.unit)}`).join(', ');
  };

  const handleCheck = () => {
    const errs = validateResave(form, { canCorrect });
    setErrors(errs);
    if (errs.length > 0) return;
    const built = buildResaveCorrection(form, { planId: plan.id, sourceId: chartDate, entries, lots, newId: newLedgerId, userId: user?.id || null });
    setReview(built);
  };

  const handleConfirm = () => {
    save([
      ...review.entries.map(e => ({ kind: 'ledgerEntry', payload: e })),
      { kind: 'ledgerUsageConfirmation', payload: review.confirmation }
    ]);
    const cancelled = review.entries.filter(e => e.kind === 'correction').length;
    const added = review.entries.filter(e => e.kind === 'use').length;
    const noLot = review.confirmation.lines.filter(l => l.status === USAGE_LINE_STATUS.noLot).length;
    setSavedNote(`정정 기록 ${cancelled}건, 새 사용 기록 ${added}건을 저장했습니다 (사유: ${RESAVE_REASON}).${noLot > 0 ? ` 로트가 없는 포장재 ${noLot}개는 미확정으로 남았습니다.` : ''}`);
    setReview(null);
  };

  const reviewLines = review ? form.lines.map(l => {
    const r = review.results.find(x => x.materialId === l.materialId);
    const prev = r.cancelled > 0 ? `이전 기록 ${formatQty(r.cancelled, l.unit)} 취소` : '취소할 이전 기록 없음';
    const next = r.status === USAGE_LINE_STATUS.used ? `새로 ${formatQty(Number(l.qty), l.unit)} 기록 (${describe(l, r)})` : describe(l, r);
    return `${l.name}: ${prev} → ${next}${r.overdraw > 0 ? ` ⚠ 장부보다 ${formatQty(r.overdraw, l.unit)} 많음 — 실사 필요` : ''}`;
  }) : [];

  const body = () => {
    if (error) {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <ErrorList errors={[`수불부를 불러오지 못했습니다: ${error}`]} />
          <div><button type="button" className="btn-secondary" onClick={reload}>다시 불러오기</button></div>
        </div>
      );
    }
    if (!changes) return <div style={hintStyle}>이전 확정과 새 출고표를 비교하는 중…</div>;
    if (savedNote) return <div role="status" style={{ ...hintStyle, color: '#047857', fontSize: '0.9rem' }}>{savedNote}</div>;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ fontSize: '0.86rem' }}>
          이 날짜는 포장재 사용량을 이미 확정했습니다. 다시 저장한 출고표로 계산한 제안값이 바뀐 포장재만 보입니다 (사용 일자 {date}).
        </div>
        <div style={tableWrapStyle}>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={thStyle}>포장재</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>이전 제안</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>지금 기록</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>새 제안</th>
                <th style={thStyle}>새 수량</th>
                <th style={thStyle}>로트</th>
              </tr>
            </thead>
            <tbody>
              {form.lines.map(l => {
                const r = preview.get(l.materialId);
                return (
                  <tr key={l.materialId}>
                    <td style={tdStyle}><strong>{l.name}</strong>{l.blocker && <div><Badge tone="warn">전송 대기 중</Badge></div>}</td>
                    <td style={numStyle}>{formatQty(l.prevSuggested, l.unit)}</td>
                    <td style={numStyle}>{formatQty(l.recorded, l.unit)}</td>
                    <td style={numStyle}><strong>{formatQty(l.newSuggested, l.unit)}</strong></td>
                    <td style={tdStyle}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <input type="number" inputMode="decimal" min="0" step="any" className="form-control" aria-label={`${l.name} 새 수량`}
                          value={l.qty} disabled={!canCorrect} style={{ width: '96px' }}
                          onChange={(e) => { setQty(prev => ({ ...prev, [l.materialId]: e.target.value })); setReview(null); setErrors([]); }} />
                        <span style={hintStyle}>{baseUnitLabel(l.unit)}</span>
                      </span>
                    </td>
                    <td style={tdStyle}>
                      <span style={{ fontSize: '0.82rem' }}>{describe(l, r)}</span>
                      {r?.overdraw > 0 && <div><Badge tone="danger">장부보다 {formatQty(r.overdraw, l.unit)} 많음 · 실사 필요</Badge></div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div style={hintStyle}>
          바뀐 포장재마다 이전 사용 기록을 정확히 취소하는 정정 기록과 새 수량의 사용 기록을 남깁니다 (사유: {RESAVE_REASON}). 새 수량이 0이면 취소만 합니다.
          로트는 소비기한 빠른 순으로 다시 배정합니다. 로트를 직접 고르려면 저장한 뒤 원료 수불부 탭 "기록 조회·정정"에서 바로잡으세요.
        </div>
        {!canCorrect && (
          <ErrorList errors={['정정 기록은 "수불부 정정·조정" 권한자만 남길 수 있습니다. 권한자에게 원료 수불부 탭 "기록 조회·정정"에서 이 날짜의 출고표 기록을 바로잡아 달라고 알려 주세요.']} />
        )}
        <ErrorList errors={errors} />
        {canCorrect && (review ? (
          <SaveReview title={`출고표 재저장 정정 (${date})`} lines={reviewLines} onConfirm={handleConfirm} onCancel={() => setReview(null)} confirmLabel="정정 저장" />
        ) : (
          <div><button type="button" className="btn-primary" onClick={handleCheck}>확인하기</button></div>
        ))}
      </div>
    );
  };

  const finished = !!savedNote || !!error || !canCorrect;
  return (
    <div className="modal-overlay open" style={{ zIndex: 9000 }}>
      <div className="modal-content" role="dialog" aria-label={title} style={{ width: '820px', padding: '20px 22px', gap: '14px', overflowY: 'auto' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>{title}</h3>
          <div style={hintStyle}>{plan.name} · 출고표를 다시 저장해 포장재 제안값이 바뀌었습니다.</div>
        </div>
        {body()}
        <div style={{ display: 'flex', gap: '8px', borderTop: '1px solid var(--border-color)', paddingTop: '12px' }}>
          <button type="button" className="btn-secondary" onClick={onClose}>{finished ? '닫기' : '그대로 두기 (정정하지 않음)'}</button>
        </div>
      </div>
    </div>
  );
}
