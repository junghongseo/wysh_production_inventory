// 제품 개발 탭 (docs/rnd-design.md, 1단계 PR R2·R3): 프로젝트 목록·만들기·편집·상태 변경, 버전 만들기·복사·레시피·메모·예상 원가·삭제,
// 시식 요청·마감과 피드백 보기, 마지막 버전의 배합표 등록(R4). 데이터는 탭을 열 때 읽는다(rnd/useRndData).
import React, { useMemo, useState } from 'react';
import { useAuth } from '../AuthContext';
import { useWysh } from '../WyshContext';
import useRndData, { newRndId } from './rnd/useRndData';
import ProjectForm from './rnd/ProjectForm';
import VersionCard from './rnd/VersionCard';
import RegisterPanel from './rnd/RegisterPanel';
import { Badge, ChipGroup, hintStyle } from './ledger/ledgerUi';
import { formatWon } from './recipes/costFormat';
import {
  RND_STATUSES, RND_STATUS_LABEL, filterProjects, countProjectsByStatus, projectVersions,
  newFirstVersion, copyVersion, canDeleteProject, defaultUnitWeight, registeredProduct, buildRegisteredProduct
} from '../utils/rnd';

// 아래쪽 여백: 오른쪽 아래 AI 매니저 버튼이 마지막 버튼(만들기·저장)을 가리지 않게
const rootStyle = { display: 'flex', flexDirection: 'column', gap: '16px', paddingBottom: '80px' };
const STATUS_TONE = { active: 'ok', on_hold: 'warn', done: 'muted', dropped: 'danger' };

export default function RndView() {
  const { can, user, profiles, profilesById } = useAuth();
  const { products, materialCosts, addProduct } = useWysh();
  const canSeeCost = can('recipes.cost');
  // 배합표 등록은 배합표 편집 권한이 있는 사람만 (5장)
  const canRegister = can('menu.recipes');
  const myId = user?.id || null;

  const {
    projects, versions, pendingIds, feedbackCounts, feedbackByVersion, missing, catalog, loading, error, reload,
    saveProject, deleteProject, saveVersion, deleteVersion, setTasting, registerProduct, pendingCount
  } = useRndData({ useCatalog: !canSeeCost });

  const [statusFilter, setStatusFilter] = useState('active');
  const [selectedId, setSelectedId] = useState(null);
  // 편집 중인 프로젝트: null | 'new' | 프로젝트 id
  const [editing, setEditing] = useState(null);
  const [weightInput, setWeightInput] = useState('');
  // 배합표 등록 창을 연 버전 id
  const [registering, setRegistering] = useState(null);

  const baseProducts = useMemo(
    () => products.filter(p => !p.isFlavor && !p.isSubIngredient && p.category !== 'sub_ingredient'),
    [products]
  );
  // 원재료 고르기: 원가 권한이면 단가표, 아니면 material_catalog() (단가 없음)
  const materials = useMemo(
    () => (canSeeCost ? materialCosts : catalog).filter(m => (m.category || 'raw') === 'raw'),
    [canSeeCost, materialCosts, catalog]
  );

  const counts = useMemo(() => countProjectsByStatus(projects), [projects]);
  const visible = useMemo(() => filterProjects(projects, statusFilter), [projects, statusFilter]);
  const selected = selectedId ? projects.find(p => p.id === selectedId) || null : null;
  const selectedVersions = useMemo(
    () => (selected ? projectVersions(versions, selected.id) : []),
    [selected, versions]
  );
  const latest = selectedVersions[selectedVersions.length - 1] || null;
  const projectBaseId = latest?.baseProductId || selected?.baseProductId || null;
  const autoWeight = useMemo(() => defaultUnitWeight(projectBaseId, products), [projectBaseId, products]);
  const unitWeight = weightInput === '' ? autoWeight : (parseFloat(weightInput) || 0);

  const nameOf = (id) => (id ? profilesById[id]?.display_name || '—' : '—');

  const openProject = (id) => { setSelectedId(id); setEditing(null); setWeightInput(''); setRegistering(null); };

  const handleSaveProject = (project) => {
    if (editing === 'new') {
      const id = newRndId();
      saveProject({ ...project, id });
      setEditing(null);
      setSelectedId(id);
      setStatusFilter(project.status);
      return;
    }
    saveProject(project);
    setEditing(null);
  };

  const changeStatus = (status) => {
    if (!selected || selected.status === status) return;
    const next = { ...selected, status };
    delete next.pending;
    if (!canSeeCost) delete next.targetCost;
    saveProject(next);
  };

  const handleDeleteProject = () => {
    if (!selected) return;
    if (!window.confirm(`"${selected.name}" 프로젝트와 버전 ${selectedVersions.length}개를 영구 삭제합니다. 되돌릴 수 없습니다.\n삭제할까요?`)) return;
    deleteProject(selected.id);
    setSelectedId(null);
  };

  const createFirstVersion = () => {
    saveVersion(newFirstVersion({ id: newRndId(), project: selected, products }));
  };

  const handleCopy = (from) => {
    const next = copyVersion({ id: newRndId(), from, versions });
    const openTasting = selectedVersions.some(v => v.tastingStatus === 'open');
    if (openTasting && !window.confirm(`v${next.versionNo}을 만들면 이 프로젝트의 열린 시식 요청이 마감됩니다.\n계속할까요?`)) return;
    saveVersion(next);
  };

  const handleSetTasting = (version, status) => {
    const msg = status === 'open'
      ? `v${version.versionNo} 시식 요청을 보냅니다.
로그인한 모든 팀원에게 "시식 요청" 배지가 뜨고, 이 버전의 레시피는 더 고칠 수 없습니다(메모는 가능).
보낼까요?`
      : `v${version.versionNo} 시식을 마감합니다.
마감 뒤에는 새 피드백을 받거나 고칠 수 없습니다.
마감할까요?`;
    if (!window.confirm(msg)) return;
    setTasting(version, status);
  };

  // 배합표 등록: 제품 추가(product 대기열) → 프로젝트 연결·완료(rndRegister) 순서. 등록 뒤 버전 레시피는 그대로 남는다
  const handleRegister = ({ name, weight, color }) => {
    if (!selected || !latest) return;
    const added = addProduct(buildRegisteredProduct({ project: selected, version: latest, products, name, weight, color }));
    registerProduct(selected.id, added.id);
    setRegistering(null);
  };

  const handleDeleteVersion = (version) => {
    if (!window.confirm(`v${version.versionNo}을 영구 삭제합니다. 되돌릴 수 없습니다.\n삭제할까요?`)) return;
    deleteVersion(version.id);
  };

  const header = (
    <div className="glass-card" style={{ padding: '18px', borderRadius: '16px', display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
      <div style={{ marginRight: 'auto' }}>
        <h2 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800 }}>제품 개발</h2>
        <div style={{ ...hintStyle, display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <span>플레이버 개발 프로젝트와 시제품 버전 기록</span>
          {pendingCount > 0 && <Badge tone="warn">전송 대기 {pendingCount}건</Badge>}
        </div>
      </div>
      <button type="button" className="btn-secondary" onClick={reload} disabled={loading}>{loading ? '불러오는 중…' : '새로고침'}</button>
      {!missing && <button type="button" className="btn-primary" onClick={() => { setEditing('new'); setSelectedId(null); }}>+ 새 프로젝트</button>}
    </div>
  );

  const errorBox = error && (
    <div role="alert" className="glass-card" style={{ padding: '14px 18px', borderRadius: '12px', color: '#b91c1c' }}>
      개발 기록을 불러오지 못했습니다: {error}
    </div>
  );

  if (missing) {
    return (
      <div style={rootStyle}>
        {header}
        <div className="glass-card" style={{ padding: '18px', borderRadius: '12px' }}>개발 기록 표가 아직 서버에 없습니다. 관리자에게 DB 적용을 요청하세요.</div>
      </div>
    );
  }

  // 새 프로젝트
  if (editing === 'new') {
    return (
      <div style={rootStyle}>
        {header}
        <ProjectForm isNew myId={myId} profiles={profiles} baseProducts={baseProducts} canSeeCost={canSeeCost} onSave={handleSaveProject} onCancel={() => setEditing(null)} />
      </div>
    );
  }

  // 프로젝트 상세
  if (selected) {
    const deletable = canDeleteProject(selected.id, versions, feedbackCounts);
    const base = selected.baseProductId ? products.find(p => p.id === selected.baseProductId) : null;
    const newestFirst = selectedVersions.slice().reverse();
    const linked = registeredProduct(selected, products);
    return (
      <div style={rootStyle}>
        {header}
        {errorBox}
        <div>
          <button type="button" className="btn-secondary" onClick={() => openProject(null)}>← 프로젝트 목록</button>
        </div>

        {editing === selected.id ? (
          <ProjectForm initial={selected} myId={myId} profiles={profiles} baseProducts={baseProducts} canSeeCost={canSeeCost} onSave={handleSaveProject} onCancel={() => setEditing(null)} />
        ) : (
          <div className="glass-card" style={{ padding: '18px', borderRadius: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>{selected.name}</h3>
              <Badge tone={STATUS_TONE[selected.status]}>{RND_STATUS_LABEL[selected.status]}</Badge>
              {pendingIds.has(selected.id) && <Badge tone="warn">전송 대기</Badge>}
              <span style={{ marginLeft: 'auto', display: 'flex', gap: '6px' }}>
                <button type="button" className="btn-secondary" onClick={() => setEditing(selected.id)}>편집</button>
                {deletable && <button type="button" className="btn-secondary" style={{ color: '#b91c1c' }} onClick={handleDeleteProject}>삭제</button>}
              </span>
            </div>
            {selected.concept && <div style={{ whiteSpace: 'pre-wrap', fontSize: '0.9rem' }}>{selected.concept}</div>}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 18px', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              <span>담당 {nameOf(selected.developerId)}</span>
              <span>시작일 {selected.startDate || '—'}</span>
              <span>베이스 {base?.name || '—'}</span>
              {selected.registeredProductId && <span>배합표 제품 <strong style={{ color: 'var(--text-primary)' }}>{linked?.name || '(배합표에서 찾을 수 없음)'}</strong></span>}
              {canSeeCost && <span>목표 원가 {selected.targetCost === null || selected.targetCost === undefined ? '—' : `${formatWon(selected.targetCost)}원/개`}</span>}
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.84rem', fontWeight: 700 }}>상태 변경</span>
              <ChipGroup ariaLabel="프로젝트 상태 변경" options={RND_STATUSES.map(s => ({ value: s.key, label: s.label }))} value={selected.status} onChange={changeStatus} />
            </div>
            {!deletable && <div style={{ ...hintStyle, marginTop: 0 }}>시식 피드백이 있는 프로젝트는 삭제할 수 없습니다. 정리하려면 상태를 "중단"으로 바꾸세요.</div>}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800 }}>버전 {selectedVersions.length}개</h3>
          {canSeeCost && selectedVersions.length > 0 && (
            <label style={{ ...hintStyle, marginTop: 0, display: 'inline-flex', gap: '6px', alignItems: 'center' }}>
              1개 중량
              <input type="number" inputMode="decimal" min="0" step="any" className="form-control" style={{ width: '90px', padding: '4px 8px' }}
                value={weightInput === '' ? (autoWeight || '') : weightInput} onChange={(e) => setWeightInput(e.target.value)} aria-label="예상 원가 1개 중량(g)" />
              g (예상 원가 계산용)
            </label>
          )}
          <span style={{ marginLeft: 'auto', display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {canRegister && latest && !selected.registeredProductId && registering !== latest.id && (
              <button type="button" className="btn-secondary" onClick={() => setRegistering(latest.id)}>v{latest.versionNo} 배합표에 등록</button>
            )}
            {latest
              ? <button type="button" className="btn-primary" onClick={() => handleCopy(latest)}>v{latest.versionNo} 복사해서 새 버전</button>
              : <button type="button" className="btn-primary" onClick={createFirstVersion}>첫 버전 만들기</button>}
          </span>
        </div>
        {registering && latest && registering === latest.id && !selected.registeredProductId && (
          <RegisterPanel
            key={latest.id}
            project={selected}
            version={latest}
            versions={versions}
            products={products}
            materials={materials.length ? materials : null}
            defaultWeight={unitWeight}
            onRegister={handleRegister}
            onCancel={() => setRegistering(null)}
          />
        )}
        {selectedVersions.length === 0 && <div className="glass-card" style={{ padding: '18px', borderRadius: '12px', ...hintStyle }}>아직 버전이 없습니다. 첫 버전은 빈 레시피에서 시작합니다.</div>}
        {newestFirst.map(v => (
          <VersionCard
            key={v.id}
            version={v}
            feedback={feedbackByVersion[v.id] || []}
            pending={pendingIds.has(v.id)}
            isLatest={v === latest}
            products={products}
            baseProducts={baseProducts}
            materials={materials}
            costMaterials={materialCosts}
            canSeeCost={canSeeCost}
            targetCost={selected.targetCost}
            unitWeight={unitWeight}
            onSave={saveVersion}
            onDelete={handleDeleteVersion}
            onCopy={handleCopy}
            onSetTasting={handleSetTasting}
            nameOf={nameOf}
            myId={myId}
          />
        ))}
      </div>
    );
  }

  // 프로젝트 목록
  const filterOptions = [
    ...RND_STATUSES.map(s => ({ value: s.key, label: `${s.label} ${counts[s.key]}` })),
    { value: 'all', label: `전체 ${counts.all}` }
  ];
  return (
    <div style={rootStyle}>
      {header}
      {errorBox}
      <ChipGroup ariaLabel="프로젝트 상태 필터" options={filterOptions} value={statusFilter} onChange={setStatusFilter} />
      {loading && projects.length === 0 ? (
        <div style={hintStyle}>불러오는 중…</div>
      ) : visible.length === 0 ? (
        <div className="glass-card" style={{ padding: '18px', borderRadius: '12px', ...hintStyle }}>
          {projects.length === 0 ? '아직 개발 프로젝트가 없습니다. "+ 새 프로젝트"로 시작하세요.' : '이 상태의 프로젝트가 없습니다.'}
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '12px' }}>
          {visible.map(p => {
            const vs = projectVersions(versions, p.id);
            const last = vs[vs.length - 1];
            const base = p.baseProductId ? products.find(x => x.id === p.baseProductId) : null;
            return (
              <button
                key={p.id}
                type="button"
                className="glass-card"
                onClick={() => openProject(p.id)}
                style={{ textAlign: 'left', padding: '16px', borderRadius: '14px', border: '1px solid var(--border-color)', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: '8px', color: 'var(--text-primary)' }}
              >
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: '1rem' }}>{p.name}</strong>
                  <Badge tone={STATUS_TONE[p.status]}>{RND_STATUS_LABEL[p.status]}</Badge>
                  {pendingIds.has(p.id) && <Badge tone="warn">전송 대기</Badge>}
                  {vs.some(v => v.tastingStatus === 'open') && <Badge tone="warn">시식 중</Badge>}
                </div>
                {p.concept && <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{p.concept}</div>}
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'flex', flexWrap: 'wrap', gap: '2px 12px' }}>
                  <span>{last ? `v${last.versionNo}까지` : '버전 없음'}</span>
                  <span>담당 {nameOf(p.developerId)}</span>
                  <span>{p.startDate}</span>
                  {base && <span>베이스 {base.name}</span>}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
