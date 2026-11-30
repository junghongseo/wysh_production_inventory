// 버전 레시피 편집: 베이스 제품 + 원재료 비율 (docs/rnd-design.md 3장).
// 원재료는 단가표(원가 권한) 또는 material_catalog()(단가 없음)에서 고른다.
import React, { useMemo, useState } from 'react';
import { ErrorList, hintStyle } from '../ledger/ledgerUi';
import { isBaseLine, recipeRatioSum, duplicateMaterialIds } from '../../utils/rnd';

const inputStyle = { minWidth: 0 };

export default function RecipeEditor({ version, baseProducts, materials, onSave, onCancel }) {
  const [baseProductId, setBaseProductId] = useState(version.baseProductId || '');
  const [lines, setLines] = useState(() => (version.ingredients || []).map((l, i) => ({ ...l, ratio: String(l.ratio ?? ''), _k: i })));
  const [errors, setErrors] = useState([]);
  const [nextKey, setNextKey] = useState(() => (version.ingredients || []).length);

  const baseLine = lines.find(isBaseLine) || null;
  const otherLines = lines.filter(l => !isBaseLine(l));
  const activeMaterials = useMemo(
    () => materials.filter(m => !m.isInactive).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko')),
    [materials]
  );
  const materialById = useMemo(() => new Map(materials.map(m => [m.id, m])), [materials]);
  const ratioSum = recipeRatioSum(lines);

  const changeBase = (id) => {
    setBaseProductId(id);
    const product = baseProducts.find(p => p.id === id) || null;
    // 베이스 줄은 맨 앞 한 줄. 베이스를 바꿔도 비율은 그대로 둔다 (utils/rnd.js setRecipeBase 와 같은 규칙)
    setLines(prev => {
      const prevBase = prev.find(isBaseLine);
      const rest = prev.filter(l => !isBaseLine(l));
      if (!product) return rest;
      return [{ productId: product.id, name: product.name, ratio: prevBase ? prevBase.ratio : '', _k: 'base' }, ...rest];
    });
  };

  const updateLine = (key, patch) => setLines(prev => prev.map(l => (l._k === key ? { ...l, ...patch } : l)));
  const removeLine = (key) => setLines(prev => prev.filter(l => l._k !== key));
  const addLine = () => {
    setLines(prev => [...prev, { materialId: '', name: '', ratio: '', _k: `n${nextKey}` }]);
    setNextKey(k => k + 1);
  };
  const pickMaterial = (key, materialId) => {
    const m = materialById.get(materialId);
    updateLine(key, { materialId, name: m ? m.name : '' });
  };

  const submit = () => {
    const errs = [];
    if (baseLine && !(parseFloat(baseLine.ratio) > 0)) errs.push('베이스 제품 비율을 입력하세요.');
    otherLines.forEach((l, i) => {
      if (l.materialId === '') errs.push(`${i + 1}번째 원재료를 고르세요.`);
      const r = parseFloat(l.ratio);
      if (!(r > 0)) errs.push(`${l.name || `${i + 1}번째 원재료`}의 비율을 0보다 크게 입력하세요.`);
    });
    const dup = duplicateMaterialIds(lines);
    if (dup.length > 0) errs.push(`같은 원재료가 두 번 들어 있습니다: ${dup.map(id => materialById.get(id)?.name || id).join(', ')}`);
    if (errs.length > 0) { setErrors(errs); return; }
    const ingredients = lines.map(({ _k, ...l }) => ({ ...l, ratio: parseFloat(l.ratio) || 0 }));
    onSave({ baseProductId: baseProductId || null, ingredients });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <ErrorList errors={errors} />
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 96px 40px', gap: '6px', alignItems: 'center' }}>
        <select className="form-control" style={inputStyle} value={baseProductId} onChange={(e) => changeBase(e.target.value)} aria-label="베이스 제품">
          <option value="">베이스 제품 없음</option>
          {baseProducts.map(p => <option key={p.id} value={p.id}>베이스: {p.name}</option>)}
        </select>
        {baseLine ? (
          <input type="number" inputMode="decimal" min="0" step="any" className="form-control" style={inputStyle} value={baseLine.ratio}
            onChange={(e) => updateLine(baseLine._k, { ratio: e.target.value })} aria-label="베이스 비율(%)" placeholder="%" />
        ) : <span />}
        <span />

        {otherLines.map((l) => {
          // 이름만 있는 새 원재료 줄(2단계 AI 제안). 1단계 화면에서는 만들지 않고 보여 주기·비율·빼기만 한다
          const isNameOnly = l.materialId === undefined;
          const linked = l.materialId ? materialById.get(l.materialId) : null;
          return (
            <React.Fragment key={l._k}>
              {isNameOnly ? (
                <div style={{ fontSize: '0.86rem' }}>{l.name} <span style={hintStyle}>새 원재료(단가 없음)</span></div>
              ) : (
                <select className="form-control" style={inputStyle} value={l.materialId} onChange={(e) => pickMaterial(l._k, e.target.value)} aria-label="원재료">
                  <option value="">원재료 고르기</option>
                  {/* 사용 중지된 원재료나 목록에 없는 연결도 지금 값은 남겨 보인다 */}
                  {l.materialId && (!linked || linked.isInactive) && <option value={l.materialId}>{l.name}{linked ? ' (사용 중지)' : ' (목록에 없음)'}</option>}
                  {activeMaterials.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              )}
              <input type="number" inputMode="decimal" min="0" step="any" className="form-control" style={inputStyle} value={l.ratio}
                onChange={(e) => updateLine(l._k, { ratio: e.target.value })} aria-label={`${l.name || '원재료'} 비율(%)`} placeholder="%" />
              <button type="button" className="btn-secondary" style={{ padding: '6px 0' }} onClick={() => removeLine(l._k)} aria-label={`${l.name || '원재료'} 빼기`} title="빼기">×</button>
            </React.Fragment>
          );
        })}
      </div>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" className="btn-secondary" onClick={addLine}>+ 원재료 추가</button>
        <span style={{ ...hintStyle, marginTop: 0, color: Math.abs(ratioSum - 100) > 0.001 ? '#b45309' : 'var(--text-secondary)' }}>
          비율 합계 {ratioSum.toLocaleString('ko-KR', { maximumFractionDigits: 3 })}%{Math.abs(ratioSum - 100) > 0.001 ? ' (100%가 아닙니다)' : ''}
        </span>
        <span style={{ marginLeft: 'auto', display: 'flex', gap: '8px' }}>
          <button type="button" className="btn-secondary" onClick={onCancel}>취소</button>
          <button type="button" className="btn-primary" onClick={submit}>레시피 저장</button>
        </span>
      </div>
    </div>
  );
}
