-- supabase_material_ledger_migration.sql 되돌리기.
-- 주의: 수불부 기록(로트·단가·수불 기록)과 material_costs 의 수불부 설정 칸이 모두 지워진다.
-- 실제 기록이 쌓인 뒤에는 쓰지 않는다.

BEGIN;

DROP FUNCTION IF EXISTS public.material_catalog();

DROP TABLE IF EXISTS public.material_ledger;
DROP TABLE IF EXISTS public.material_lot_prices;
DROP TABLE IF EXISTS public.material_lots;

DROP FUNCTION IF EXISTS public.check_material_ledger_entry();
DROP FUNCTION IF EXISTS public.check_material_lot();

DROP TRIGGER IF EXISTS guard_material_unit_family ON public.material_costs;
DROP FUNCTION IF EXISTS public.guard_material_unit_family();
DROP FUNCTION IF EXISTS public.material_unit_family(text);

DROP INDEX IF EXISTS public.material_costs_material_code_key;
ALTER TABLE public.material_costs
  DROP COLUMN IF EXISTS ledger_excluded,
  DROP COLUMN IF EXISTS is_inactive,
  DROP COLUMN IF EXISTS safety_stock,
  DROP COLUMN IF EXISTS expiry_alert_days,
  DROP COLUMN IF EXISTS material_code;

-- 권한 정의를 이전으로 (profiles.permissions 에 남은 menu.ledger·ledger.adjust 는 남아도 쓰는 곳이 없다)
CREATE OR REPLACE FUNCTION public.permission_parent(p text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE p
    WHEN 'calendar.recipe'  THEN 'menu.calendar'
    WHEN 'calendar.plans'   THEN 'menu.calendar'
    WHEN 'calendar.notes'   THEN 'menu.calendar'
    WHEN 'inventory.verify' THEN 'menu.inventory'
    WHEN 'reports.confirm'  THEN 'menu.reports'
    WHEN 'recipes.cost'     THEN 'menu.recipes'
    ELSE NULL
  END;
$$;

COMMIT;
