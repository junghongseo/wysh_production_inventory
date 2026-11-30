// 원료 사용 확정 (설계 문서 4장): 계산값을 제안하고 작업자가 실제 사용량으로 고쳐 확정한다.
// 로트는 소비기한 빠른 순으로 자동 배정하고 바꿀 수 있다. 장부보다 많이 써도 막지 않고 경고(실사 필요)한다.
// 로트가 없는 원료는 기록하지 못하고 "미확정"으로 남는다. 건너뛰면 확정하지 않은 채로 닫힌다.
// 수불부 데이터는 이 화면을 열 때 서버에서 읽는다(전체 동기화에 넣지 않음).
import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../AuthContext';
import { useWysh } from '../../WyshContext';
import { getTodayStr } from '../../utils/date';
import {
  mergeCatalogSettings, ledgerStartDate, usableLots, allocateLots, overdrawnLots, validateUsage, buildUsage,
  usageStatus, formatQty, baseUnitLabel, roundQty, USAGE_LINE_STATUS, USAGE_SOURCE_LABELS
} from '../../utils/materialLedger';
import useLedgerData, { newLedgerId } from './useLedgerData';
import { Field, ErrorList, SaveReview, Badge, chipStyle, hintStyle, tableWrapStyle, tableStyle, thStyle, tdStyle, numStyle } from './ledgerUi';

// 출처별 안내 문구
// - notComputable: 계획 종류가 맞지 않거나 계획의 제품·배합을 찾지 못해 계산할 수 없을 때
// - empty: 계산은 됐지만 수불부로 관리하는 원료가 하나도 없을 때
// - later: 건너뛴 뒤 나중에 확정하는 곳
const SOURCE_TEXT = {
  fermentation: {
    notComputable: '이 계획은 발효 원료 사용량을 계산할 수 없습니다 (반제품 계획이거나 계획의 제품·배합을 찾지 못함). 생산계획을 확인하세요.',
    empty: '이 계획의 레시피에서 수불부로 관리하는 원료를 찾지 못했습니다.',
    later: '리포트는 저장되었습니다. 다시 불러오거나, 건너뛰고 나중에 리포트 이력의 "원료 사용" 버튼으로 확정하세요.'
  },
  bottling: {
    notComputable: '이 리포트로 병입 부자재 사용량을 계산할 수 없습니다 (반제품 계획이거나 병입 제품을 찾지 못함). 생산계획과 리포트를 확인하세요.',
    empty: '병입 수량과 제품 부자재 구성에서 수불부로 관리하는 부자재를 찾지 못했습니다.',
    later: '리포트는 저장되었습니다. 다시 불러오거나, 건너뛰고 나중에 리포트 이력의 "원료 사용" 버튼으로 확정하세요.'
  },
  semi: {
    notComputable: '이 계획은 반제품 원료 사용량을 계산할 수 없습니다 (반제품을 찾지 못함). 생산계획을 확인하세요.',
    empty: '이 반제품의 레시피에서 수불부로 관리하는 원료를 찾지 못했습니다.',
    later: '다시 불러오거나, 건너뛰고 나중에 캘린더 반제품 계획의 "생산 완료 · 원료 사용 확정" 버튼으로 확정하세요.'
  },
  shipping: {
    notComputable: '이 출고표로 포장재 사용량을 계산할 수 없습니다. 출고표를 확인하세요.',
    empty: '출고 포장 규칙에서 수불부로 관리하는 박스·부자재를 찾지 못했습니다. 원료 수불부 탭 "출고 포장 규칙"에서 박스를 등록하세요.',
    later: '출고표는 저장되었습니다. 건너뛰고 나중에 원료 수불부 탭의 "사용량 미확정" 목록에서 확정하세요.'
  }
};
const NOT_STARTED_MESSAGE = '생산 시작일 전인 반제품 계획은 아직 확정할 수 없습니다.';

const STATUS_OPTIONS = [
  { value: USAGE_LINE_STATUS.used, label: '썼음' },
  { value: USAGE_LINE_STATUS.notUsed, label: '안 씀' }
];

const initialLine = (l) => ({ status: USAGE_LINE_STATUS.used, qty: String(l.suggested ?? ''), manual: null });

/**
 * props
 * - plan: 생산계획, source: 'fermentation' | 'bottling' | 'semi', sourceId: 리포트 id (반제품은 null)
 * - defaultDate: 사용 일자 기본값 (없으면 계획의 생산 시작일). 병입은 병입일.
 * - suggest(catalog): { lines: [{ materialId, name, unit, suggested }], skipped: { unlinked, excluded, countUnit, otherUnit?, unconfigured? } } | null
 *   배합 데이터가 있는 사람은 앱에서 계산한다.
 * - fetchSuggestion(): Promise<{ data?, error?, code? }> — suggest 가 없을 때 서버(Edge Function)에서 같은 모양의 제안값을 받는다.
 *   배합 보기 권한이 없는 수불부 권한자용 (설계 문서 7장). 실패해도 리포트 제출은 이미 끝났고, 건너뛰고 나중에 확정할 수 있다.
 * - title: 화면 제목 (예: "발효 리포트 · 원료 사용 확정"), planLabel: 계획 이름
 * - suggestPending: suggest 에 필요한 자료(예: 출고 포장 규칙)를 아직 읽는 중이면 true — 제안을 계산하지 않고 기다린다
 */
export default function UsageConfirmModal({ isOpen, onClose, plan, planLabel, source, sourceId = null, defaultDate, suggest, fetchSuggestion, title, suggestPending = false }) {
  if (!isOpen || !plan) return null;
  return <UsageConfirmBody onClose={onClose} plan={plan} planLabel={planLabel} source={source} sourceId={sourceId} defaultDate={defaultDate} suggest={suggest} fetchSuggestion={fetchSuggestion} title={title} suggestPending={suggestPending} />;
}

function UsageConfirmBody({ onClose, plan, planLabel, source, sourceId, defaultDate, suggest, fetchSuggestion, title, suggestPending }) {
  const { can, user } = useAuth();
  const { materialCosts } = useWysh();
  const canSeePrices = can('recipes.cost');
  const myId = user?.id || null;
  const today = getTodayStr();

  const { catalog: serverCatalog, lots, entries, confirmations, loading, error, save, reload } = useLedgerData({ canSeePrices: false });
  const catalog = useMemo(
    () => mergeCatalogSettings(serverCatalog, canSeePrices ? materialCosts : []),
    [serverCatalog, canSeePrices, materialCosts]
  );
  const catalogById = useMemo(() => new Map(catalog.map(m => [m.id, m])), [catalog]);
  const startDate = useMemo(() => ledgerStartDate(entries), [entries]);
  const status = useMemo(() => usageStatus(plan.id, source, confirmations), [plan.id, source, confirmations]);
  // 서버 제안값은 실제로 확정할 줄이 있을 때만 묻는다 (수불부를 다 읽었고, 시작일이 있고, 아직 다 확정되지 않음).
  // 쓰지 않을 원료별 합계를 받아 오지 않게 하려는 것. 한 번 묻기 시작하면 확정 뒤 상태가 바뀌어도 다시 묻지 않는다.
  const remoteNeeded = !suggest && !!fetchSuggestion && !loading && !error && !!startDate && status.state !== 'done';
  const [remoteWanted, setRemoteWanted] = useState(false);
  useEffect(() => { if (remoteNeeded) setRemoteWanted(true); }, [remoteNeeded]);
  const remote = useRemoteSuggestion(remoteWanted ? fetchSuggestion : null);
  const suggestion = useMemo(() => {
    if (suggest) return catalog.length > 0 && !suggestPending ? suggest(catalog) : null;
    return remote.result;
  }, [catalog, suggest, suggestPending, remote.result]);

  // 확정할 줄: 처음이면 제안 전체, 일부 미확정이면 로트가 없어 남은 줄만
  const targetLines = useMemo(() => {
    if (!suggestion) return [];
    if (status.state === 'none') return suggestion.lines;
    return status.pendingMaterialIds.map(id => {
      const fromSuggest = suggestion.lines.find(l => l.materialId === id);
      if (fromSuggest) return fromSuggest;
      const m = catalogById.get(id);
      const prev = status.lineByMaterial.get(id);
      return { materialId: id, name: m?.name || id, unit: m?.unit || 'g', suggested: prev?.suggested ?? 0 };
    });
  }, [suggestion, status, catalogById]);

  const [date, setDate] = useState(() => {
    const d = defaultDate || plan.startDate || today;
    return d > today ? today : d;
  });
  const [lineState, setLineState] = useState({});
  const [errors, setErrors] = useState([]);
  const [review, setReview] = useState(null);
  const [savedNote, setSavedNote] = useState('');
  const [openLotsFor, setOpenLotsFor] = useState(null);

  // 제안이 처음 계산되면 줄 입력을 채운다 (이미 고친 줄은 그대로)
  useEffect(() => {
    setLineState(prev => {
      const next = { ...prev };
      targetLines.forEach(l => { if (!next[l.materialId]) next[l.materialId] = initialLine(l); });
      return next;
    });
  }, [targetLines]);

  const touch = () => { setReview(null); setErrors([]); };
  const updateLine = (materialId, patch) => {
    setLineState(prev => ({ ...prev, [materialId]: { ...(prev[materialId] || {}), ...patch } }));
    touch();
  };

  // 줄마다 그날 쓸 수 있는 로트, 배정, 초과
  const rows = useMemo(() => targetLines.map(l => {
    const st = lineState[l.materialId] || initialLine(l);
    const usable = usableLots(l.materialId, lots, entries, date);
    const noLot = usable.length === 0;
    let allocations = [];
    let overdraw = 0;
    if (!noLot && st.status === USAGE_LINE_STATUS.used) {
      if (st.manual) {
        allocations = usable
          .filter(u => st.manual[u.id] !== undefined && st.manual[u.id] !== '')
          .map(u => ({ lotId: u.id, qty: st.manual[u.id] }));
      } else {
        const auto = allocateLots(Number(st.qty) || 0, usable);
        allocations = auto.allocations;
      }
      overdraw = overdrawnLots(allocations.map(a => ({ ...a, qty: Number(a.qty) || 0 })), usable).reduce((s, x) => s + x.over, 0);
    }
    const effectiveStatus = noLot ? USAGE_LINE_STATUS.noLot : st.status;
    const total = roundQty(allocations.reduce((s, a) => s + (Number(a.qty) || 0), 0));
    return { line: l, st, usable, noLot, allocations, overdraw: roundQty(overdraw), effectiveStatus, total };
  }), [targetLines, lineState, lots, entries, date]);

  const lotNo = (lotId) => lots.find(x => x.id === lotId)?.lotNo || lotId;

  const handleCheck = () => {
    const form = {
      date,
      lines: rows.map(r => ({
        materialId: r.line.materialId, name: r.line.name, suggested: r.line.suggested,
        status: r.effectiveStatus, allocations: r.allocations
      }))
    };
    const errs = validateUsage(form, { startDate, today });
    setErrors(errs);
    if (errs.length > 0) return;
    setReview({ form, built: buildUsage(form, { planId: plan.id, source, sourceId, newId: newLedgerId, userId: myId }) });
  };

  const handleConfirm = () => {
    const { built } = review;
    save([
      ...built.entries.map(e => ({ kind: 'ledgerEntry', payload: e })),
      { kind: 'ledgerUsageConfirmation', payload: built.confirmation }
    ]);
    const noLotCount = built.confirmation.lines.filter(l => l.status === USAGE_LINE_STATUS.noLot).length;
    setSavedNote(`${date} 사용 기록 ${built.entries.length}건을 저장했습니다.${noLotCount > 0 ? ` 로트가 없는 원료 ${noLotCount}개는 미확정으로 남았습니다.` : ''}`);
    setReview(null);
  };

  // 수불부로 관리하는 원료가 없는 생산: 줄이 없는 확정 기록을 남겨 미확정으로 계속 남지 않게 한다 (설계 문서 8장 PR G)
  const handleConfirmEmpty = () => {
    const form = { date, lines: [] };
    const errs = validateUsage(form, { startDate, today, allowEmpty: true });
    setErrors(errs);
    if (errs.length > 0) return;
    const built = buildUsage(form, { planId: plan.id, source, sourceId, newId: newLedgerId, userId: myId });
    save([{ kind: 'ledgerUsageConfirmation', payload: built.confirmation }]);
    setSavedNote('수불부로 관리하는 원료가 없는 생산으로 확정했습니다.');
  };

  const reviewLines = review ?rows.map(r => {
    const unit = r.line.unit;
    if (r.effectiveStatus === USAGE_LINE_STATUS.noLot) return `${r.line.name}: 로트 없음 — 기록하지 않고 미확정으로 남김`;
    if (r.effectiveStatus === USAGE_LINE_STATUS.notUsed) return `${r.line.name}: 안 씀`;
    const parts = r.allocations.filter(a => Number(a.qty) > 0).map(a => `${lotNo(a.lotId)} ${formatQty(Number(a.qty), unit)}`).join(', ');
    return `${r.line.name}: ${formatQty(r.total, unit)} (${parts})${r.overdraw > 0 ? ` ⚠ 장부보다 ${formatQty(r.overdraw, unit)} 많음 — 실사 필요` : ''}`;
  }) : [];

  const sourceLabel = USAGE_SOURCE_LABELS[source] || source;
  const text = SOURCE_TEXT[source] || SOURCE_TEXT.fermentation;
  const skippedRaw = suggestion?.skipped || {};
  const skipped = {
    unlinked: skippedRaw.unlinked || [], countUnit: skippedRaw.countUnit || [],
    otherUnit: skippedRaw.otherUnit || [], unconfigured: skippedRaw.unconfigured || [],
    // 출고표 (3단계)
    unmapped: skippedRaw.unmapped || [], unparsed: skippedRaw.unparsed || [], invalidRules: skippedRaw.invalidRules || [],
    noBoxOrders: Number(skippedRaw.noBoxOrders) > 0 ? [skippedRaw.noBoxOrders] : []
  };
  const hasSkipped = Object.values(skipped).some(list => list.length > 0);
  const dateHint = source === 'bottling' ? '기본값은 병입일입니다.' : source === 'shipping' ? '기본값은 출고표 날짜입니다.' : '기본값은 생산 시작일입니다.';

  const body = () => {
    if (loading && serverCatalog.length === 0) return <div style={hintStyle}>수불부를 불러오는 중…</div>;
    if (error) {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <ErrorList errors={[`수불부를 불러오지 못했습니다: ${error}`]} />
          <div><button type="button" className="btn-secondary" onClick={reload}>다시 불러오기</button></div>
        </div>
      );
    }
    if (savedNote) return <div role="status" style={{ ...hintStyle, color: '#047857', fontSize: '0.9rem' }}>{savedNote}</div>;
    if (status.state === 'done') {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div><Badge tone="ok">사용량 확정됨</Badge></div>
          {status.lineByMaterial.size === 0 && <div style={{ fontSize: '0.86rem' }}>수불부로 관리하는 원료가 없는 생산으로 확정했습니다.</div>}
          <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '0.86rem', lineHeight: 1.6 }}>
            {[...status.lineByMaterial.values()].map(l => {
              const m = catalogById.get(l.materialId);
              const label = l.status === USAGE_LINE_STATUS.notUsed ? '안 씀' : formatQty(l.quantity, m?.unit || 'g');
              return <li key={l.materialId}>{m?.name || l.materialId}: {label} ({l.usageDate})</li>;
            })}
          </ul>
          <div style={hintStyle}>확정된 사용량을 바꾸려면 원료 수불부 탭의 "기록 조회·정정"에서 정정 기록으로 바로잡으세요.</div>
        </div>
      );
    }
    if (!startDate) {
      return <div style={hintStyle}>아직 수불부 시작일(기초 재고)이 없어 사용량을 기록할 수 없습니다. 이번에는 건너뛰고, 기초 재고를 입력한 뒤 다시 확정하세요.</div>;
    }
    if (suggest && suggestPending) return <div style={hintStyle}>제안값 계산에 필요한 자료를 불러오는 중…</div>;
    if (!suggest && (!remoteWanted || remote.loading)) return <div style={hintStyle}>원료 사용 제안값을 서버에서 계산하는 중…</div>;
    if (!suggest && remote.error) {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <ErrorList errors={[
            remote.code === 'not_computable' ? text.notComputable
              : remote.code === 'not_started' ? NOT_STARTED_MESSAGE
                : `원료 사용 제안값을 받지 못했습니다: ${remote.error}`
          ]} />
          <div style={hintStyle}>{text.later}</div>
          <div><button type="button" className="btn-secondary" onClick={remote.retry}>다시 불러오기</button></div>
        </div>
      );
    }
    if (suggest && catalog.length > 0 && !suggestion) {
      return <div style={hintStyle}>{text.notComputable}</div>;
    }
    if (targetLines.length === 0) {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={hintStyle}>{text.empty}</div>
          {hasSkipped && <SkippedNotes skipped={skipped} />}
          {suggestion && status.state === 'none' && (
            <>
              <div style={hintStyle}>기록할 원료가 없으면 "관리 원료 없음"으로 확정해 미확정 목록에서 뺄 수 있습니다. 레시피 연결을 고친 뒤라면 건너뛰고 다시 여세요.</div>
              <ErrorList errors={errors} />
              <div><button type="button" className="btn-secondary" onClick={handleConfirmEmpty}>관리 원료 없음으로 확정</button></div>
            </>
          )}
        </div>
      );
    }
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {status.state === 'partial' && (
          <div style={hintStyle}><Badge tone="warn">일부 미확정</Badge> 지난번에 로트가 없어 남은 원료만 보입니다.</div>
        )}
        <Field label="사용 일자" required hint={`${dateHint} 수불부 시작일(${startDate}) 이전으로는 넣을 수 없습니다.`} style={{ maxWidth: '220px' }}>
          <input type="date" className="form-control" value={date} max={today} min={startDate} onChange={(e) => { setDate(e.target.value); touch(); }} />
        </Field>
        <div style={tableWrapStyle}>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={thStyle}>원료</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>제안값</th>
                <th style={thStyle}>실제 사용</th>
                <th style={thStyle}>로트</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => {
                const { line, st } = r;
                const unit = baseUnitLabel(line.unit);
                const lotsOpen = openLotsFor === line.materialId;
                return (
                  <React.Fragment key={line.materialId}>
                    <tr>
                      <td style={tdStyle}><strong>{line.name}</strong></td>
                      <td style={numStyle}>{formatQty(line.suggested, line.unit)}</td>
                      <td style={tdStyle}>
                        {r.noLot ? (
                          <Badge tone="danger">로트 없음</Badge>
                        ) : (
                          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                            {STATUS_OPTIONS.map(o => (
                              <button key={o.value} type="button" aria-pressed={st.status === o.value} style={chipStyle(st.status === o.value)}
                                onClick={() => updateLine(line.materialId, { status: o.value })}>{o.label}</button>
                            ))}
                            {st.status === USAGE_LINE_STATUS.used && !st.manual && (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                <input type="number" inputMode="decimal" min="0" step="any" className="form-control" aria-label={`${line.name} 실제 사용량`}
                                  value={st.qty} onChange={(e) => updateLine(line.materialId, { qty: e.target.value })} style={{ width: '110px' }} />
                                <span style={hintStyle}>{unit}</span>
                              </span>
                            )}
                            {st.status === USAGE_LINE_STATUS.used && st.manual && <span>{formatQty(r.total, line.unit)} <span style={hintStyle}>(로트별 합계)</span></span>}
                          </div>
                        )}
                      </td>
                      <td style={tdStyle}>
                        {r.noLot && <div style={{ ...hintStyle, marginTop: 0 }}>기초 재고나 입고를 먼저 등록하세요. 이 원료는 미확정으로 남습니다.</div>}
                        {!r.noLot && st.status === USAGE_LINE_STATUS.used && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            <span style={{ fontSize: '0.82rem' }}>
                              {r.allocations.filter(a => Number(a.qty) > 0).map(a => `${lotNo(a.lotId)} ${formatQty(Number(a.qty), line.unit)}`).join(', ') || '-'}
                            </span>
                            {r.overdraw > 0 && <Badge tone="danger">장부보다 {formatQty(r.overdraw, line.unit)} 많음 · 실사 필요</Badge>}
                            <div>
                              <button type="button" className="btn-secondary" style={{ padding: '2px 10px', fontSize: '0.78rem' }}
                                onClick={() => {
                                  if (!st.manual) {
                                    const manual = {};
                                    r.allocations.forEach(a => { manual[a.lotId] = String(a.qty); });
                                    updateLine(line.materialId, { manual });
                                  }
                                  setOpenLotsFor(lotsOpen ? null : line.materialId);
                                }}>
                                {lotsOpen ? '로트 접기' : '로트 바꾸기'}
                              </button>
                              {st.manual && (
                                <button type="button" className="btn-secondary" style={{ padding: '2px 10px', fontSize: '0.78rem', marginLeft: '6px' }}
                                  onClick={() => { updateLine(line.materialId, { manual: null, qty: String(r.total) }); setOpenLotsFor(null); }}>
                                  자동 배정으로
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </td>
                    </tr>
                    {lotsOpen && st.manual && !r.noLot && st.status === USAGE_LINE_STATUS.used && (
                      <tr>
                        <td colSpan={4} style={{ ...tdStyle, background: 'var(--bg-tertiary)' }}>
                          <table style={tableStyle}>
                            <thead>
                              <tr>
                                <th style={thStyle}>로트</th>
                                <th style={thStyle}>소비기한</th>
                                <th style={{ ...thStyle, textAlign: 'right' }}>장부 잔량</th>
                                <th style={thStyle}>사용량</th>
                              </tr>
                            </thead>
                            <tbody>
                              {r.usable.map(u => (
                                <tr key={u.id}>
                                  <td style={tdStyle}>{u.lotNo}</td>
                                  <td style={tdStyle}>{u.expiryDate || '—'}</td>
                                  <td style={numStyle}>{formatQty(u.available, line.unit)}</td>
                                  <td style={tdStyle}>
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                      <input type="number" inputMode="decimal" min="0" step="any" className="form-control" aria-label={`${u.lotNo} 사용량`}
                                        value={st.manual[u.id] ?? ''} style={{ width: '110px' }}
                                        onChange={(e) => {
                                          const value = e.target.value;
                                          setLineState(prev => {
                                            const cur = prev[line.materialId];
                                            const manual = { ...(cur.manual || {}) };
                                            if (value === '') delete manual[u.id];
                                            else manual[u.id] = value;
                                            return { ...prev, [line.materialId]: { ...cur, manual } };
                                          });
                                          touch();
                                        }} />
                                      <span style={hintStyle}>{unit}</span>
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {hasSkipped && <SkippedNotes skipped={skipped} />}
        <ErrorList errors={errors} />
        {review ? (
          <SaveReview title={`${sourceLabel} 원료 사용 확정`} lines={reviewLines} onConfirm={handleConfirm} onCancel={() => setReview(null)} confirmLabel="사용량 확정" />
        ) : (
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" className="btn-primary" onClick={handleCheck}>확인하기</button>
          </div>
        )}
      </div>
    );
  };

  const finished = !!savedNote || status.state === 'done' || !startDate || !!error;
  return (
    <div className="modal-overlay open" style={{ zIndex: 9000 }}>
      <div className="modal-content" role="dialog" aria-label={title} style={{ width: '760px', padding: '20px 22px', gap: '14px', overflowY: 'auto' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>{title}</h3>
          <div style={hintStyle}>
            {planLabel || plan.name || '생산 계획'} · 계산값을 실제 사용량으로 고쳐 확정하세요. 확정하지 않으면 "미확정"으로 남고 나중에 확정할 수 있습니다.
          </div>
        </div>
        {body()}
        <div style={{ display: 'flex', gap: '8px', borderTop: '1px solid var(--border-color)', paddingTop: '12px' }}>
          <button type="button" className="btn-secondary" onClick={onClose}>{finished ? '닫기' : '건너뛰기 (미확정으로 두기)'}</button>
        </div>
      </div>
    </div>
  );
}

/** 제안에서 뺀 원료·제품 안내 (관리 제외 원료는 일부러 빼는 것이라 알리지 않는다) */
function SkippedNotes({ skipped }) {
  return (
    <div style={hintStyle}>
      {skipped.unlinked.length > 0 && <div>단가표에 연결되지 않아 제안에서 뺀 원료: {skipped.unlinked.join(', ')} (제품 및 레시피 설정에서 연결하세요)</div>}
      {skipped.countUnit.length > 0 && <div>개 단위라 레시피(g)로 계산할 수 없어 뺀 원료: {skipped.countUnit.join(', ')}</div>}
      {skipped.otherUnit.length > 0 && <div>개 단위가 아니라 병입 수량으로 계산할 수 없어 뺀 부자재: {skipped.otherUnit.join(', ')}</div>}
      {skipped.unconfigured.length > 0 && <div>부자재 구성이 없어 계산하지 못한 제품: {skipped.unconfigured.join(', ')} (제품 및 레시피 설정의 부자재 구성에서 정하세요)</div>}
      {skipped.unmapped.length > 0 && <div>앱 제품과 연결하지 않아 수량 그대로 센 주문 상품명: {skipped.unmapped.join(', ')}</div>}
      {skipped.unparsed.length > 0 && <div>구성을 읽지 못해 계산에서 뺀 출고표 줄: {skipped.unparsed.join(' / ')}</div>}
      {skipped.noBoxOrders.length > 0 && <div>쓸 박스 규칙이 없어 계산하지 못한 주문: {skipped.noBoxOrders[0]}건 (원료 수불부 탭 "출고 포장 규칙"에서 박스를 등록하세요)</div>}
      {skipped.invalidRules.length > 0 && <div>단가표에 없거나 관리 제외·개 단위가 아니어서 계산에서 뺀 박스: {skipped.invalidRules.join(', ')}</div>}
    </div>
  );
}

// 방금 제출한 리포트는 저장 대기열을 거쳐 서버에 올라가므로, 서버가 "리포트 없음"이라고 하면 잠시 뒤 다시 묻는다.
const REMOTE_RETRY_DELAYS_MS = [0, 1500, 3000, 5000];

/** 서버에서 제안값 받기. fetchSuggestion 이 없으면 아무것도 하지 않는다. */
function useRemoteSuggestion(fetchSuggestion) {
  const [state, setState] = useState({ loading: !!fetchSuggestion, result: null, error: '', code: '' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!fetchSuggestion) return undefined;
    let cancelled = false;
    (async () => {
      setState({ loading: true, result: null, error: '', code: '' });
      let last = null;
      for (const delay of REMOTE_RETRY_DELAYS_MS) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        if (cancelled) return;
        last = await fetchSuggestion();
        if (cancelled) return;
        if (last?.data || last?.code !== 'report_not_found') break;
      }
      if (last?.data) setState({ loading: false, result: last.data, error: '', code: '' });
      else setState({ loading: false, result: null, error: last?.error || '알 수 없는 오류', code: last?.code || '' });
    })();
    return () => { cancelled = true; };
  }, [fetchSuggestion, attempt]);
  return { ...state, retry: () => setAttempt(a => a + 1) };
}
