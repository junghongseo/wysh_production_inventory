-- 원료 수불부 2단계(생산 연동) PR E: 사용량 확정 기록
-- docs/material-ledger-design.md 4장 "사용(출고)", 8장 2단계.
--
-- 1. material_usage_confirmations: 생산계획·출처(발효·병입·반제품·출고표)별 사용 확정 1건.
--    줄마다 원료, 제안값, 확정 수량, 상태(used 썼음 · not_used 안 씀 · no_lot 로트 없어 미확정)를 남긴다.
--    사용량 자체는 material_ledger 의 use 기록이고, 이 표는 "확정했는지"와 "안 쓴 줄·로트 없는 줄"을 구분하려고 둔다.
--    수불 기록처럼 추가만 한다(수정·삭제 없음). 같은 계획을 다시 확정하면(로트가 생긴 뒤 미확정 줄 등) 새 줄을 더한다.
-- 2. material_usage_plan_ids(): 사용량이 확정된 생산계획 id. 계획 삭제를 미리 막는 데 쓰며,
--    계획 삭제 권한자가 수불부 권한이 없어도 볼 수 있게 SECURITY DEFINER 로 id 만 돌려준다.

BEGIN;

CREATE TABLE IF NOT EXISTS public.material_usage_confirmations (
  id text PRIMARY KEY,
  plan_id text NOT NULL,
  source text NOT NULL CHECK (source IN ('fermentation', 'bottling', 'semi', 'shipping')),
  source_id text,
  usage_date date NOT NULL,
  lines jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(lines) = 'array'),
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS material_usage_confirmations_plan_idx
  ON public.material_usage_confirmations (plan_id, source, created_at);

ALTER TABLE public.material_usage_confirmations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.material_usage_confirmations FROM anon;
REVOKE UPDATE, DELETE, TRUNCATE ON public.material_usage_confirmations FROM authenticated;

DROP POLICY IF EXISTS material_usage_confirmations_select ON public.material_usage_confirmations;
DROP POLICY IF EXISTS material_usage_confirmations_insert ON public.material_usage_confirmations;
CREATE POLICY material_usage_confirmations_select ON public.material_usage_confirmations FOR SELECT TO authenticated
  USING ((select public.has_permission('menu.ledger')));
-- 사용량 확정은 수불부 메뉴 권한 (설계 문서 7장)
CREATE POLICY material_usage_confirmations_insert ON public.material_usage_confirmations FOR INSERT TO authenticated
  WITH CHECK (created_by = (select auth.uid()) AND (select public.has_permission('menu.ledger')));

CREATE OR REPLACE FUNCTION public.material_usage_plan_ids()
RETURNS TABLE (plan_id text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT c.plan_id FROM public.material_usage_confirmations c
  UNION
  SELECT l.plan_id FROM public.material_ledger l WHERE l.plan_id IS NOT NULL;
$$;

REVOKE ALL ON FUNCTION public.material_usage_plan_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.material_usage_plan_ids() TO authenticated;

COMMIT;

-- 되돌리기 (확정 기록이 없을 때만):
-- BEGIN;
-- DROP FUNCTION IF EXISTS public.material_usage_plan_ids();
-- DROP TABLE IF EXISTS public.material_usage_confirmations;
-- COMMIT;
