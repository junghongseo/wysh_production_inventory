// 시제품 버전 한 장: 레시피(잠금 표시), 메모, 예상 원가, 복사·삭제 (docs/rnd-design.md 3장, PR R2)
// + 시식 요청·마감과 피드백 전체·항목별 평균 (4장, PR R3).
import React, { useMemo, useState } from 'react';
import { Badge, hintStyle, tableWrapStyle, tableStyle, thStyle, tdStyle, numStyle } from '../ledger/ledgerUi';
import { formatWon } from '../recipes/costFormat';
import RecipeEditor from './RecipeEditor';
import FeedbackSummary from './FeedbackSummary';
import {
  isVersionLocked, canDeleteVersion, isBaseLine, recipeRatioSum, estimateVersionCost, TASTING_STATUS_LABEL,
  canOpenTasting, canCloseTasting
} from '../../utils/rnd';

const fmtDateTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const TASTING_TONE = { none: 'muted', open: 'warn', closed: 'ok' };

export default function VersionCard({
  version, feedback = [], pending, isLatest, products, baseProducts, materials, costMaterials, canSeeCost, targetCost,
  unitWeight, onSave, onDelete, onCopy, onSetTasting, nameOf, myId
}) {
  const feedbackCount = feedback.length;
  const [editingRecipe, setEditingRecipe] = useState(false);
  const [memoDraft, setMemoDraft] = useState(null);
  const locked = isVersionLocked(version, feedbackCount);
  const deletable = canDeleteVersion(feedbackCount);
  const materialById = useMemo(() => new Map(materials.map(m => [m.id, m])), [materials]);
  const base = version.baseProductId ? products.find(p => p.id === version.baseProductId) : null;
  const lines = version.ingredients || [];
  const ratioSum = recipeRatioSum(lines);

  const cost = useMemo(
    () => (canSeeCost ? estimateVersionCost(version, products, costMaterials, unitWeight) : null),
    [canSeeCost, version, products, costMaterials, unitWeight]
  );

  const saveRecipe = ({ baseProductId, ingredients }) => {
    onSave({ ...version, baseProductId, ingredients });
    setEditingRecipe(false);
  };

  const saveMemo = () => {
    onSave({ ...version, memo: memoDraft });
    setMemoDraft(null);
  };

  const lineName = (l) => {
    if (isBaseLine(l)) return base?.name || l.name;
    if (l.materialId) return materialById.get(l.materialId)?.name || l.name;
    return l.name;
  };

  return (
    <div className="glass-card" style={{ padding: '16px', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: '1.05rem' }}>v{version.versionNo}</strong>
        {isLatest && <Badge tone="ok">최신</Badge>}
        <Badge tone={TASTING_TONE[version.tastingStatus] || 'muted'}>{TASTING_STATUS_LABEL[version.tastingStatus] || version.tastingStatus}</Badge>
        {feedbackCount > 0 && <Badge>피드백 {feedbackCount}건</Badge>}
        {locked && <Badge tone="danger" title="시식 요청을 보냈거나 피드백이 있는 버전은 레시피를 고칠 수 없습니다">🔒 레시피 잠김</Badge>}
        {pending && <Badge tone="warn">전송 대기</Badge>}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {canOpenTasting(version) && (
            <button type="button" className="btn-primary" onClick={() => onSetTasting(version, 'open')}>시식 요청</button>
          )}
          {canCloseTasting(version) && (
            <button type="button" className="btn-secondary" onClick={() => onSetTasting(version, 'closed')}>시식 마감</button>
          )}
          <button type="button" className="btn-secondary" onClick={() => onCopy(version)}>이 버전 복사해서 새 버전</button>
          {deletable && (
            <button type="button" className="btn-secondary" style={{ color: '#b91c1c' }} onClick={() => onDelete(version)}>삭제</button>
          )}
        </span>
      </div>

      <section>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
          <strong style={{ fontSize: '0.9rem' }}>레시피</strong>
          {!locked && !editingRecipe && (
            <button type="button" className="btn-secondary" style={{ padding: '4px 10px', fontSize: '0.8rem' }} onClick={() => setEditingRecipe(true)}>레시피 편집</button>
          )}
        </div>
        {locked && <div style={{ ...hintStyle, marginTop: 0, marginBottom: '6px' }}>잠긴 버전입니다. 레시피를 바꾸려면 이 버전을 복사해 새 버전을 만드세요. 메모는 고칠 수 있습니다.</div>}
        {editingRecipe && !locked ? (
          <RecipeEditor
            version={version}
            baseProducts={baseProducts}
            materials={materials}
            onSave={saveRecipe}
            onCancel={() => setEditingRecipe(false)}
          />
        ) : lines.length === 0 ? (
          <div style={hintStyle}>아직 레시피가 없습니다.{!locked && ' "레시피 편집"으로 베이스 제품과 원재료를 넣으세요.'}</div>
        ) : (
          <div style={tableWrapStyle}>
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={thStyle}>원재료</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>비율(%)</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={i}>
                    <td style={tdStyle}>
                      {isBaseLine(l) && <Badge>베이스</Badge>} {lineName(l)}
                      {!isBaseLine(l) && !l.materialId && <span style={{ ...hintStyle, marginLeft: '6px' }}>새 원재료(단가 없음)</span>}
                    </td>
                    <td style={numStyle}>{Number(l.ratio).toLocaleString('ko-KR', { maximumFractionDigits: 3 })}</td>
                  </tr>
                ))}
                <tr>
                  <td style={{ ...tdStyle, fontWeight: 700 }}>합계</td>
                  <td style={{ ...numStyle, fontWeight: 700, color: Math.abs(ratioSum - 100) > 0.001 ? '#b45309' : undefined }}>
                    {ratioSum.toLocaleString('ko-KR', { maximumFractionDigits: 3 })}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      {canSeeCost && cost && !cost.empty && (
        <section style={{ fontSize: '0.86rem', display: 'flex', flexWrap: 'wrap', gap: '6px 16px', alignItems: 'baseline' }}>
          <strong style={{ fontSize: '0.9rem' }}>예상 원가</strong>
          <span>100g당 <strong>{formatWon(cost.complete ? cost.per100g : cost.partialPer100g)}원</strong></span>
          {unitWeight > 0 && (
            <span>1개({unitWeight}g) <strong>{formatWon(cost.complete ? cost.unitCost : cost.partialUnitCost)}원</strong></span>
          )}
          {targetCost !== null && targetCost !== undefined && cost.complete && unitWeight > 0 && (
            <Badge tone={cost.unitCost <= targetCost ? 'ok' : 'danger'}>
              목표 {formatWon(targetCost)}원 {cost.unitCost <= targetCost ? '이하' : `초과 +${formatWon(cost.unitCost - targetCost)}원`}
            </Badge>
          )}
          {!cost.complete && (
            <span style={{ ...hintStyle, marginTop: 0, color: '#b45309' }}>
              일부만 계산됨 — 단가 확인 필요: {cost.missing.join(', ')}
            </span>
          )}
          <span style={{ ...hintStyle, marginTop: 0 }}>VAT 제외 원재료비, 부자재 제외</span>
        </section>
      )}

      {(version.tastingStatus !== 'none' || feedbackCount > 0) && (
        <section>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginBottom: '6px', flexWrap: 'wrap' }}>
            <strong style={{ fontSize: '0.9rem' }}>시식 피드백</strong>
            {version.tastingOpenedAt && <span style={{ ...hintStyle, marginTop: 0 }}>요청 {fmtDateTime(version.tastingOpenedAt)}</span>}
            {version.tastingClosedAt && <span style={{ ...hintStyle, marginTop: 0 }}>마감 {fmtDateTime(version.tastingClosedAt)}</span>}
            {version.tastingStatus === 'open' && (
              <span style={{ ...hintStyle, marginTop: 0 }}>팀원 화면 위쪽 "시식 요청" 배지로 피드백을 받는 중입니다.</span>
            )}
          </div>
          <FeedbackSummary feedback={feedback} nameOf={nameOf} myId={myId} />
        </section>
      )}

      <section>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
          <strong style={{ fontSize: '0.9rem' }}>메모</strong>
          {memoDraft === null && (
            <button type="button" className="btn-secondary" style={{ padding: '4px 10px', fontSize: '0.8rem' }} onClick={() => setMemoDraft(version.memo || '')}>메모 편집</button>
          )}
        </div>
        {memoDraft !== null ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <textarea className="form-control" rows={4} value={memoDraft} onChange={(e) => setMemoDraft(e.target.value)} placeholder="공정 조건(발효 시간, 투입 순서 등)" autoFocus />
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
              <button type="button" className="btn-secondary" onClick={() => setMemoDraft(null)}>취소</button>
              <button type="button" className="btn-primary" onClick={saveMemo}>메모 저장</button>
            </div>
          </div>
        ) : (
          <div style={{ whiteSpace: 'pre-wrap', fontSize: '0.88rem', color: version.memo ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
            {version.memo || '메모 없음'}
          </div>
        )}
      </section>
    </div>
  );
}
