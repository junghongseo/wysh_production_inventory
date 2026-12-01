// 상단 "시식 요청 N건" 배지 (docs/rnd-design.md 4·7장, PR R3). 로그인한 모든 팀원에게 보인다.
// N = 내가 아직 피드백을 남기지 않은 열린 시식 요청. 모두 남겼어도 열린 요청이 있으면 흐린 배지로 남겨 내 피드백을 고칠 수 있게 한다.
// 개발 권한이 없는 팀원은 이 배지가 시식 양식의 유일한 입구다.
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useTastingRequests } from './tastingStore';
import TastingModal from './TastingModal';

export default function TastingBadge({ enabled }) {
  const { pendingCount, openCount } = useTastingRequests(enabled);
  const [open, setOpen] = useState(false);
  if (!enabled) return null;
  const show = openCount > 0;
  const active = pendingCount > 0;
  return (
    <>
      {show && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); setOpen(true); }}
          title={active ? '아직 피드백을 남기지 않은 시식 요청입니다. 눌러서 남겨 주세요.' : '열린 시식 요청에 모두 피드백을 남겼습니다. 눌러서 고칠 수 있습니다.'}
          style={{
            fontSize: '0.7rem',
            padding: '2px 8px',
            borderRadius: '12px',
            fontWeight: 700,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            verticalAlign: 'middle',
            border: active ? '1px solid #db2777' : '1px solid var(--border-color)',
            color: active ? '#ffffff' : 'var(--text-secondary)',
            backgroundColor: active ? '#db2777' : 'transparent'
          }}
        >
          {active ? `시식 요청 ${pendingCount}건` : `시식 ${openCount}건 남김`}
        </button>
      )}
      {/* 배지는 머리말(누르면 첫 화면으로 가는 영역) 안에 있으므로, 양식은 body 로 띄우고 클릭이 위로 올라가지 않게 막는다 */}
      {open && createPortal(
        <div onClick={(e) => e.stopPropagation()}>
          <TastingModal isOpen onClose={() => setOpen(false)} />
        </div>,
        document.body
      )}
    </>
  );
}
