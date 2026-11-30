-- 원료 수불부: 반출 (다른 브랜드 등으로 가져간 양)
-- 탈지분유·이눌린처럼 다른 브랜드(예: 머드스콘)와 함께 쓰는 원료를 소분실에서 가져갈 때 남기는 기록.
-- 새 구분(kind)을 만들지 않고 사용(use) 기록에 출처 'transfer' 를 단다.
--   → 입력 권한(수불부 권한으로 use 가능), 정정 규칙, 잔량 계산을 그대로 쓴다.
-- 반출처·메모는 사유(reason)에 "반출처 · 메모" 로 적고, 반출은 사유가 꼭 있어야 한다.

BEGIN;

ALTER TABLE public.material_ledger DROP CONSTRAINT IF EXISTS material_ledger_source_check;
ALTER TABLE public.material_ledger
  ADD CONSTRAINT material_ledger_source_check
  CHECK (source IN ('manual', 'fermentation', 'bottling', 'semi', 'shipping', 'transfer'));

-- 반출은 사용 기록(또는 그 정정)에만, 반출처(사유)와 함께
ALTER TABLE public.material_ledger DROP CONSTRAINT IF EXISTS material_ledger_transfer_check;
ALTER TABLE public.material_ledger
  ADD CONSTRAINT material_ledger_transfer_check
  CHECK (source <> 'transfer' OR (kind IN ('use', 'correction') AND coalesce(reason, '') <> ''));

COMMIT;

-- 되돌리기 (반출 기록이 없을 때만):
-- BEGIN;
-- ALTER TABLE public.material_ledger DROP CONSTRAINT IF EXISTS material_ledger_transfer_check;
-- ALTER TABLE public.material_ledger DROP CONSTRAINT IF EXISTS material_ledger_source_check;
-- ALTER TABLE public.material_ledger ADD CONSTRAINT material_ledger_source_check
--   CHECK (source IN ('manual', 'fermentation', 'bottling', 'semi', 'shipping'));
-- COMMIT;
