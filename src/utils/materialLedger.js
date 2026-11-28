// 원료 수불부 순수 함수. docs/material-ledger-design.md 참고.
// 수량은 기본 단위(g, ml, 개)로 저장한다.

// 단위 계열. SQL public.material_unit_family() 와 같은 규칙.
export const unitFamily = (unit) => {
  switch (String(unit || '').toLowerCase()) {
    case 'g':
    case 'kg':
      return 'mass';
    case 'ml':
    case 'l':
      return 'volume';
    default:
      return 'count';
  }
};

// 단가표 단위 1에 들어 있는 기본 단위 수 (kg → 1000 g, L → 1000 ml)
export const baseUnitFactor = (unit) => {
  const u = String(unit || '').toLowerCase();
  return u === 'kg' || u === 'l' ? 1000 : 1;
};

// 기본 단위 이름 (화면 표시용)
export const baseUnitLabel = (unit) => {
  const family = unitFamily(unit);
  if (family === 'mass') return 'g';
  if (family === 'volume') return 'ml';
  return unit || '개';
};

// 포장 단위 수량 → 기본 단위 수량. material: { packageQty, unit } (예: 25 kg 1포대)
export const packagesToBase = (packages, material) => {
  const n = Number(packages);
  const size = Number(material?.packageQty);
  if (!Number.isFinite(n) || !Number.isFinite(size) || size <= 0) return null;
  return n * size * baseUnitFactor(material.unit);
};
