// 수불부 알림: 실사 필요(잔량 음수 로트), 안전 재고 미만 원료, 유통기한 임박·지난 로트, 월 1회 실사 권장.
import React from 'react';
import { formatQty } from '../../utils/materialLedger';
import { Badge } from './ledgerUi';

const boxStyle = (tone) => ({
  padding: '12px 16px',
  borderRadius: '12px',
  border: `1px solid ${tone === 'danger' ? 'rgba(239, 68, 68, 0.4)' : 'rgba(245, 158, 11, 0.45)'}`,
  background: tone === 'danger' ? 'rgba(239, 68, 68, 0.06)' : 'rgba(245, 158, 11, 0.07)',
  fontSize: '0.86rem',
  display: 'flex',
  flexDirection: 'column',
  gap: '6px'
});

export const expiryBadge = (x) => (x.expired
  ? <Badge tone="danger">유통기한 지남</Badge>
  : <Badge tone="warn">{x.daysLeft === 0 ? '오늘 만료' : `${x.daysLeft}일 남음`}</Badge>);

export default function LedgerAlerts({ alerts, reminder, canAdjust, onOpenStocktake, onOpenMaterial }) {
  const overdrawn = alerts.overdrawn || [];
  const hasStock = alerts.lowStock.length > 0 || alerts.expiring.length > 0 || overdrawn.length > 0;
  if (!hasStock && !reminder?.due) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }} role="region" aria-label="수불부 알림">
      {reminder?.due && (
        <div style={{ ...boxStyle('warn'), flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
          <span>
            <strong>월 1회 실사 권장</strong> · {reminder.lastDate ? `마지막 실사 ${reminder.lastDate}` : `수불부 시작 ${reminder.since} 뒤 실사 기록 없음`} ({reminder.days}일 전)
          </span>
          {canAdjust && onOpenStocktake && (
            <button type="button" className="btn-secondary" onClick={onOpenStocktake} style={{ padding: '4px 10px' }}>실사하기</button>
          )}
        </div>
      )}
      {overdrawn.length > 0 && (
        <div style={boxStyle('danger')}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
            <strong>실사 필요 로트 {overdrawn.length}개</strong>
            <span style={{ color: 'var(--text-secondary)' }}>장부보다 많이 써서 잔량이 0보다 작습니다. 실제 수량을 세어 실사 조정하세요.</span>
            {canAdjust && onOpenStocktake && (
              <button type="button" className="btn-secondary" onClick={onOpenStocktake} style={{ padding: '4px 10px' }}>실사하기</button>
            )}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {overdrawn.map(x => (
              <button key={x.lot.id} type="button" onClick={() => onOpenMaterial?.(x.material.id)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--text-primary)', textAlign: 'left', fontSize: '0.86rem', display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                <Badge tone="danger">실사 필요</Badge>
                <span>{x.material.name} · 로트 {x.lot.lotNo} · 잔량 <span style={{ color: '#b91c1c' }}>{formatQty(x.balance, x.material.unit)}</span></span>
              </button>
            ))}
          </div>
        </div>
      )}
      {alerts.lowStock.length > 0 && (
        <div style={boxStyle('warn')}>
          <strong>안전 재고 미만 {alerts.lowStock.length}개</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px' }}>
            {alerts.lowStock.map(x => (
              <button key={x.material.id} type="button" onClick={() => onOpenMaterial?.(x.material.id)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--text-primary)', textAlign: 'left', fontSize: '0.86rem' }}>
                {x.material.name} <span style={{ color: '#b45309' }}>{formatQty(x.balance, x.material.unit)} / 안전 {formatQty(x.material.safetyStock, x.material.unit)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {alerts.expiring.length > 0 && (
        <div style={boxStyle(alerts.expiring.some(x => x.expired) ? 'danger' : 'warn')}>
          <strong>유통기한 임박 로트 {alerts.expiring.length}개</strong>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {alerts.expiring.map(x => (
              <button key={x.lot.id} type="button" onClick={() => onOpenMaterial?.(x.material.id)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--text-primary)', textAlign: 'left', fontSize: '0.86rem', display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                {expiryBadge(x)}
                <span>{x.material.name} · 로트 {x.lot.lotNo} · 유통기한 {x.lot.expiryDate} · 잔량 {formatQty(x.balance, x.material.unit)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
