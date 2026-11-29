-- 원료 수불부 1단계 PR D (docs/material-ledger-design.md 6장)
-- 1. 실사 조정: 차이가 없는 실사도 기록으로 남긴다(수량 0 + 사유). 월 1회 실사 알림이 마지막 실사일을 알아야 하기 때문.
--    이전 규칙: 실사 조정은 수량이 0이 아니어야 함 → 이제 사유만 필수.
-- 2. material_ledger_usage(): 수불 기록(로트)이 있는 원료 id 목록.
--    단가표 화면(원가 권한자)이 삭제·단위 계열 변경을 미리 막는 데 쓴다. 로트 표는 수불부 권한자만 읽을 수 있어 함수로 연다.
--    실제 차단은 이미 DB 가 한다(외래 키 ON DELETE RESTRICT, guard_material_unit_family 트리거).

BEGIN;

ALTER TABLE public.material_ledger DROP CONSTRAINT IF EXISTS material_ledger_check3;
ALTER TABLE public.material_ledger DROP CONSTRAINT IF EXISTS material_ledger_adjust_reason_check;
ALTER TABLE public.material_ledger
  ADD CONSTRAINT material_ledger_adjust_reason_check
  CHECK (kind <> 'adjust' OR coalesce(reason, '') <> '');

CREATE OR REPLACE FUNCTION public.material_ledger_usage()
RETURNS TABLE (material_id text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT DISTINCT l.material_id
  FROM public.material_lots l
  WHERE public.has_permission('menu.ledger') OR public.has_permission('recipes.cost');
$$;

REVOKE ALL ON FUNCTION public.material_ledger_usage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.material_ledger_usage() TO authenticated;

COMMIT;

-- 되돌리기 (수량 0 실사 기록이 없을 때만):
-- BEGIN;
-- DROP FUNCTION IF EXISTS public.material_ledger_usage();
-- ALTER TABLE public.material_ledger DROP CONSTRAINT IF EXISTS material_ledger_adjust_reason_check;
-- ALTER TABLE public.material_ledger ADD CONSTRAINT material_ledger_check3
--   CHECK (kind <> 'adjust' OR (quantity <> 0 AND coalesce(reason, '') <> ''));
-- COMMIT;
