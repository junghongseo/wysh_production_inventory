-- 원료 수불부 3단계(출고 포장재) PR H: 박스 규칙표, 주문 상품명 연결표
-- docs/material-ledger-design.md 5장 "출고 포장 규칙", 8장 3단계 PR 나누기.
-- 운영 적용 전 사용자 승인 필요. 2단계 마이그레이션(supabase_material_ledger_phase2_migration.sql) 뒤에 적용한다.
--
-- 1. shipping_pack_rules: 박스 1종 = 1행. 박스 원료(단가표 id), 요거트 최대 개수, 함께 쓰는 부자재 [{ material_id, qty }].
--    설정 표라 고칠 수 있다(수불 기록과 달리 추가만이 아님). 지우지 않고 is_active = false 로 사용 중지한다.
--    읽기: 수불부·주문 권한, 쓰기: 수불부 권한.
--    박스 원료에 외래 키를 두지 않는다: 단가표 항목을 지워도 규칙 때문에 막히지 않게 하고,
--    앱 계산(utils/shippingPackaging.js usableBoxes)이 단가표에 없는 박스를 빼고 알려 준다.
-- 2. order_item_mappings: 주문서 상품명(정리된 이름) → 앱 제품(없어도 됨), 요거트 몇 개로 칠지.
--    읽기: 수불부·주문 권한, 쓰기: 주문 권한(출고표를 저장할 때 물어본다, PR I).

BEGIN;

CREATE TABLE IF NOT EXISTS public.shipping_pack_rules (
  id text PRIMARY KEY,
  material_id text NOT NULL,
  capacity integer NOT NULL CHECK (capacity BETWEEN 1 AND 999),
  extras jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(extras) = 'array'),
  is_active boolean NOT NULL DEFAULT true,
  updated_by uuid DEFAULT auth.uid() REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 사용 중인 규칙끼리는 박스와 최대 개수가 겹치지 않는다 (앱 validateBoxRule 과 같은 규칙)
CREATE UNIQUE INDEX IF NOT EXISTS shipping_pack_rules_active_material_idx
  ON public.shipping_pack_rules (material_id) WHERE is_active;
CREATE UNIQUE INDEX IF NOT EXISTS shipping_pack_rules_active_capacity_idx
  ON public.shipping_pack_rules (capacity) WHERE is_active;

ALTER TABLE public.shipping_pack_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shipping_pack_rules FROM anon;
REVOKE DELETE, TRUNCATE ON public.shipping_pack_rules FROM authenticated;

DROP POLICY IF EXISTS shipping_pack_rules_select ON public.shipping_pack_rules;
DROP POLICY IF EXISTS shipping_pack_rules_insert ON public.shipping_pack_rules;
DROP POLICY IF EXISTS shipping_pack_rules_update ON public.shipping_pack_rules;
CREATE POLICY shipping_pack_rules_select ON public.shipping_pack_rules FOR SELECT TO authenticated
  USING ((select public.has_permission('menu.ledger')) OR (select public.has_permission('menu.orders')));
CREATE POLICY shipping_pack_rules_insert ON public.shipping_pack_rules FOR INSERT TO authenticated
  WITH CHECK ((select public.has_permission('menu.ledger')));
CREATE POLICY shipping_pack_rules_update ON public.shipping_pack_rules FOR UPDATE TO authenticated
  USING ((select public.has_permission('menu.ledger')))
  WITH CHECK ((select public.has_permission('menu.ledger')));

CREATE TABLE IF NOT EXISTS public.order_item_mappings (
  order_name text PRIMARY KEY CHECK (length(btrim(order_name)) > 0),
  product_id text,
  yogurts_per_unit numeric NOT NULL DEFAULT 1 CHECK (yogurts_per_unit >= 0),
  updated_by uuid DEFAULT auth.uid() REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.order_item_mappings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_item_mappings FROM anon;
REVOKE DELETE, TRUNCATE ON public.order_item_mappings FROM authenticated;

DROP POLICY IF EXISTS order_item_mappings_select ON public.order_item_mappings;
DROP POLICY IF EXISTS order_item_mappings_insert ON public.order_item_mappings;
DROP POLICY IF EXISTS order_item_mappings_update ON public.order_item_mappings;
CREATE POLICY order_item_mappings_select ON public.order_item_mappings FOR SELECT TO authenticated
  USING ((select public.has_permission('menu.ledger')) OR (select public.has_permission('menu.orders')));
CREATE POLICY order_item_mappings_insert ON public.order_item_mappings FOR INSERT TO authenticated
  WITH CHECK ((select public.has_permission('menu.orders')));
CREATE POLICY order_item_mappings_update ON public.order_item_mappings FOR UPDATE TO authenticated
  USING ((select public.has_permission('menu.orders')))
  WITH CHECK ((select public.has_permission('menu.orders')));

COMMIT;

-- 되돌리기:
-- BEGIN;
-- DROP TABLE IF EXISTS public.order_item_mappings;
-- DROP TABLE IF EXISTS public.shipping_pack_rules;
-- COMMIT;
