// 시식 피드백 양식 (docs/rnd-design.md 4장, PR R3). 상단 "시식 요청" 배지를 누르면 열린다. 로그인한 모든 팀원이 쓴다.
// - 보이는 것: 프로젝트 이름·버전·목표 맛·컨셉 (레시피·메모는 RPC 가 돌려주지 않는다)
// - 점수 5개(1~5) + 코멘트. 버전·사람당 하나, 시식 요청이 열려 있는 동안 본인이 고칠 수 있다
// - 먼저 보지 않기: 내 피드백을 남긴 뒤에야 DB 가 다른 사람의 피드백을 돌려준다
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../AuthContext';
import { fetchRndFeedback } from '../../services/supabaseService';
import { enqueueSave, getOutbox, subscribeOutbox } from '../../services/outbox';
import { useTastingRequests, refreshTastingRequests } from './tastingStore';
import FeedbackSummary from './FeedbackSummary';
import { Badge, hintStyle, chipStyle } from '../ledger/ledgerUi';
import { FEEDBACK_ITEMS, validateFeedback, rowToFeedback, applyPendingFeedback } from '../../utils/rnd';

const feedbackQueue = () => getOutbox().filter(e => e.kind === 'rndFeedback');
const emptyDraft = () => ({ ...Object.fromEntries(FEEDBACK_ITEMS.map(it => [it.key, 0])), comment: '' });

export default function TastingModal({ isOpen, onClose }) {
  const { user, profilesById } = useAuth();
  const myId = user?.id || null;
  const { loaded, requests } = useTastingRequests(isOpen);
  const [selectedId, setSelectedId] = useState(null);
  const [serverFeedback, setServerFeedback] = useState([]);
  const [queue, setQueue] = useState(feedbackQueue);
  const [draft, setDraft] = useState(null); // null: 아직 양식을 채우지 않음
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const [loadError, setLoadError] = useState(null);

  const versionIds = useMemo(() => requests.map(r => r.versionId).sort().join(','), [requests]);

  const loadFeedback = useCallback(async () => {
    const ids = versionIds ? versionIds.split(',') : [];
    try {
      const rows = await fetchRndFeedback(ids);
      setServerFeedback(rows.map(rowToFeedback));
      setLoadError(null);
    } catch (e) {
      console.error('Tasting feedback fetch failed:', e);
      setLoadError(e?.message || '피드백을 불러오지 못했습니다.');
    }
  }, [versionIds]);

  // 열 때 배지 수와 피드백을 다시 읽는다
  useEffect(() => {
    if (!isOpen) return;
    refreshTastingRequests();
    setSelectedId(null);
    setDraft(null);
    setSaved(false);
    setError(null);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && loaded) loadFeedback();
  }, [isOpen, loaded, loadFeedback]);

  // 내 피드백이 전송되면 다른 사람 것까지 다시 읽는다 (DB 가 이제 보여 준다)
  useEffect(() => {
    if (!isOpen) return undefined;
    let prev = feedbackQueue().length;
    let timer = null;
    const unsubscribe = subscribeOutbox(() => {
      const next = feedbackQueue();
      setQueue(next);
      if (next.length < prev) {
        clearTimeout(timer);
        timer = setTimeout(loadFeedback, 400);
      }
      prev = next.length;
    });
    return () => { unsubscribe(); clearTimeout(timer); };
  }, [isOpen, loadFeedback]);

  const feedback = useMemo(() => applyPendingFeedback(serverFeedback, queue).feedback, [serverFeedback, queue]);

  // 고른 요청이 없거나 닫혔으면: 아직 남기지 않은 첫 요청 → 첫 요청
  const selected = requests.find(r => r.versionId === selectedId)
    || requests.find(r => !r.myFeedback)
    || requests[0]
    || null;
  const versionFeedback = selected ? feedback.filter(f => f.versionId === selected.versionId) : [];
  const mine = versionFeedback.find(f => f.authorId === myId) || null;
  const hasMine = !!mine || !!selected?.myFeedback;
  // 양식: 고치는 중이면 draft, 아니면 내 피드백(있으면) 또는 빈 양식
  const form = draft || (mine ? { ...mine } : emptyDraft());
  const editing = !!draft || !hasMine;

  const pick = (versionId) => {
    setSelectedId(versionId);
    setDraft(null);
    setSaved(false);
    setError(null);
  };

  const setScore = (key, value) => { setDraft({ ...form, [key]: value }); setSaved(false); };

  const save = () => {
    const err = validateFeedback(form);
    if (err) { setError(err); return; }
    if (!selected || !myId) return;
    const payload = { versionId: selected.versionId, projectId: selected.projectId, authorId: myId, comment: form.comment || '' };
    FEEDBACK_ITEMS.forEach(it => { payload[it.key] = Number(form[it.key]); });
    enqueueSave('rndFeedback', 'upsert', selected.versionId, payload);
    setDraft(null);
    setError(null);
    setSaved(true);
  };

  if (!isOpen) return null;

  const nameOf = (id) => profilesById[id]?.display_name || '—';

  return (
    <div className="modal-overlay open" style={{ zIndex: 10000 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-content" style={{ width: '640px', maxWidth: '100%', maxHeight: '90vh', overflowY: 'auto', padding: '24px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div className="modal-header" style={{ padding: '0 0 12px 0', borderBottom: '1px solid var(--border-color)' }}>
          <h3 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0 }}>시식 피드백</h3>
          <button className="btn-icon" onClick={onClose} aria-label="닫기" style={{ margin: '-8px -8px 0 0' }}>
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>

        {!loaded ? (
          <div style={hintStyle}>불러오는 중…</div>
        ) : requests.length === 0 ? (
          <div style={hintStyle}>지금 열려 있는 시식 요청이 없습니다.</div>
        ) : (
          <>
            {requests.length > 1 && (
              <div role="radiogroup" aria-label="시식 요청 고르기" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {requests.map(r => (
                  <button key={r.versionId} type="button" role="radio" aria-checked={selected?.versionId === r.versionId}
                    style={chipStyle(selected?.versionId === r.versionId)} onClick={() => pick(r.versionId)}>
                    {r.projectName} v{r.versionNo}{r.myFeedback ? ' ✓' : ''}
                  </button>
                ))}
              </div>
            )}

            {selected && (
              <>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '1.05rem' }}>{selected.projectName}</strong>
                    <Badge>v{selected.versionNo}</Badge>
                    {hasMine ? <Badge tone="ok">남김</Badge> : <Badge tone="warn">아직 안 남김</Badge>}
                  </div>
                  {selected.concept
                    ? <div style={{ whiteSpace: 'pre-wrap', fontSize: '0.9rem' }}><span style={{ color: 'var(--text-secondary)' }}>목표 맛·컨셉 </span>{selected.concept}</div>
                    : <div style={hintStyle}>목표 맛·컨셉이 적혀 있지 않습니다.</div>}
                </div>

                <section style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <strong style={{ fontSize: '0.95rem' }}>내 피드백</strong>
                    {!editing && (
                      <button type="button" className="btn-secondary" style={{ padding: '4px 10px', fontSize: '0.8rem' }}
                        onClick={() => { setDraft({ ...form }); setSaved(false); }}>고치기</button>
                    )}
                    {saved && !editing && <span style={{ ...hintStyle, marginTop: 0, color: 'var(--color-success, #059669)' }}>저장했습니다.</span>}
                  </div>
                  {FEEDBACK_ITEMS.map(it => (
                    <div key={it.key} style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                      <span style={{ width: '84px', fontSize: '0.88rem', fontWeight: 700 }}>{it.label}</span>
                      <div role="radiogroup" aria-label={it.label} style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                        <span style={{ ...hintStyle, marginTop: 0, width: '40px', textAlign: 'right' }}>{it.low}</span>
                        {[1, 2, 3, 4, 5].map(n => (
                          <button key={n} type="button" role="radio" aria-checked={Number(form[it.key]) === n} disabled={!editing}
                            style={{ ...chipStyle(Number(form[it.key]) === n), padding: '6px 0', width: '36px', cursor: editing ? 'pointer' : 'default', opacity: !editing && Number(form[it.key]) !== n ? 0.5 : 1 }}
                            onClick={() => setScore(it.key, n)}>{n}</button>
                        ))}
                        <span style={{ ...hintStyle, marginTop: 0 }}>{it.high}</span>
                      </div>
                    </div>
                  ))}
                  <textarea className="form-control" rows={3} value={form.comment || ''} disabled={!editing}
                    onChange={(e) => { setDraft({ ...form, comment: e.target.value }); setSaved(false); }}
                    placeholder="코멘트 (예: 산미가 강해 끝맛이 시큼함, 과육이 더 있으면 좋겠음)" aria-label="코멘트" />
                  {error && <div role="alert" style={{ color: 'var(--color-danger, #b91c1c)', fontSize: '0.85rem' }}>{error}</div>}
                  {editing && (
                    <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                      {hasMine && <button type="button" className="btn-secondary" onClick={() => { setDraft(null); setError(null); }}>취소</button>}
                      <button type="button" className="btn-primary" onClick={save}>{hasMine ? '고친 내용 저장' : '피드백 남기기'}</button>
                    </div>
                  )}
                </section>

                <section style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <strong style={{ fontSize: '0.95rem' }}>이 버전의 피드백 (평균은 나를 포함)</strong>
                  {loadError && <div role="alert" style={{ color: 'var(--color-danger, #b91c1c)', fontSize: '0.85rem' }}>{loadError}</div>}
                  {hasMine
                    ? <FeedbackSummary feedback={versionFeedback} nameOf={nameOf} myId={myId} />
                    : <div style={hintStyle}>내 피드백을 남기면 다른 팀원의 점수와 코멘트를 볼 수 있습니다.</div>}
                </section>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
