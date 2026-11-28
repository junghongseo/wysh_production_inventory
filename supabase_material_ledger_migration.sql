-- 원료 수불부 1단계 (docs/material-ledger-design.md)
-- 1. 권한: menu.ledger(원료 수불부), ledger.adjust(수불부 정정·조정, 상위 menu.ledger)
--    src/utils/permissions.js 의 FEATURE_PERMISSIONS 와 같은 규칙을 유지한다.
-- 2. material_costs 새 칸: 수불부 관리 제외, 사용 중지, 안전 재고량, 임박 알림 일수, 원료코드
-- 3. material_lots(로트), material_lot_prices(입고 단가, 원가 권한자만), material_ledger(수불 기록)
--    로트·단가·수불 기록은 모두 추가만 허용한다. 잘못된 기록은 정정 기록으로만 바로잡는다.
-- 4. material_catalog(): 단가를 뺀 원료 목록 (수불부 권한자도 읽을 수 있음)
-- 5. 수불 기록이 있는 원료의 단위 계열(g·ml·개) 변경과 삭제를 막는다.
-- 수량은 모두 기본 단위(g, ml, 개)로 저장한다.

BEGIN;

-- 1. 권한 -------------------------------------------------------------------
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
    WHEN 'ledger.adjust'    THEN 'menu.ledger'
    ELSE NULL
  END;
$$;

-- 2. material_costs 새 칸 ----------------------------------------------------
ALTER TABLE public.material_costs
  ADD COLUMN IF NOT EXISTS ledger_excluded boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_inactive boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS safety_stock numeric CHECK (safety_stock IS NULL OR safety_stock >= 0),
  ADD COLUMN IF NOT EXISTS expiry_alert_days integer NOT NULL DEFAULT 7 CHECK (expiry_alert_days >= 0),
  ADD COLUMN IF NOT EXISTS material_code text;

COMMENT ON COLUMN public.material_costs.ledger_excluded IS '수불부 관리 제외 (다른 브랜드와 함께 쓰는 공용 소모품 등). 원가 계산에는 계속 쓰인다.';
COMMENT ON COLUMN public.material_costs.is_inactive IS '사용 중지. 수불 기록이 있는 원료는 삭제 대신 이것으로 숨긴다.';
COMMENT ON COLUMN public.material_costs.safety_stock IS '안전 재고량 (기본 단위 g·ml·개). 비어 있으면 알림 없음.';
COMMENT ON COLUMN public.material_costs.expiry_alert_days IS '유통기한 임박 알림: 만료 며칠 전부터 알릴지.';
COMMENT ON COLUMN public.material_costs.material_code IS '원료코드. 내부 로트번호(원료코드-입고일-순번)에 쓴다.';

CREATE UNIQUE INDEX IF NOT EXISTS material_costs_material_code_key
  ON public.material_costs (material_code) WHERE material_code IS NOT NULL;

-- 단위 계열: g·kg → mass, ml·L → volume, 그 밖(개·장 등) → count
-- src/utils/materialLedger.js 의 unitFamily 와 같은 규칙.
CREATE OR REPLACE FUNCTION public.material_unit_family(u text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE lower(coalesce(u, ''))
    WHEN 'g'  THEN 'mass'
    WHEN 'kg' THEN 'mass'
    WHEN 'ml' THEN 'volume'
    WHEN 'l'  THEN 'volume'
    ELSE 'count'
  END;
$$;

-- 3. 로트 ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.material_lots (
  id text PRIMARY KEY,                       -- 클라이언트에서 만든 id (재전송해도 안전)
  material_id text NOT NULL REFERENCES public.material_costs(id) ON DELETE RESTRICT,
  lot_no text NOT NULL,
  lot_no_internal boolean NOT NULL DEFAULT false,   -- 공급사 로트번호가 없어 내부 번호를 붙였는지
  received_date date NOT NULL,
  expiry_date date NOT NULL,
  manufactured_date date,
  supplier text,
  received_qty numeric NOT NULL CHECK (received_qty > 0),   -- 기본 단위
  is_opening boolean NOT NULL DEFAULT false,        -- 기초 재고 로트
  inspection_appearance boolean,                    -- 외관 적합 (기초 재고는 비움)
  inspection_temperature boolean,                   -- 온도 적합
  inspection_labeling boolean,                      -- 표시사항 적합
  inspection_note text,
  inspected_by uuid REFERENCES public.profiles(id),
  status text NOT NULL DEFAULT 'accepted' CHECK (status IN ('accepted', 'rejected')),
  reject_reason text,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (lot_no <> ''),
  CHECK (status <> 'rejected' OR (coalesce(reject_reason, '') <> '' AND NOT is_opening)),
  CHECK (NOT is_opening OR status = 'accepted')
);

CREATE INDEX IF NOT EXISTS material_lots_material_idx ON public.material_lots (material_id, expiry_date);
CREATE INDEX IF NOT EXISTS material_lots_received_idx ON public.material_lots (received_date);

-- 입고 단가: 원가 권한자만. 추가만 하고 가장 최근 값이 그 로트의 단가다.
CREATE TABLE IF NOT EXISTS public.material_lot_prices (
  id text PRIMARY KEY,
  lot_id text NOT NULL REFERENCES public.material_lots(id) ON DELETE RESTRICT,
  price_vat_inclusive numeric NOT NULL CHECK (price_vat_inclusive >= 0),  -- 포장 단위 1개 가격 (단가표와 같은 기준)
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS material_lot_prices_lot_idx ON public.material_lot_prices (lot_id, created_at DESC);

-- 수불 기록: 한 줄에 한 건. 잔량은 합산으로 계산한다.
CREATE TABLE IF NOT EXISTS public.material_ledger (
  id text PRIMARY KEY,
  material_id text NOT NULL REFERENCES public.material_costs(id) ON DELETE RESTRICT,
  lot_id text NOT NULL REFERENCES public.material_lots(id) ON DELETE RESTRICT,
  entry_date date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('opening', 'receipt', 'use', 'adjust', 'correction', 'reject')),
  quantity numeric NOT NULL,                 -- 부호 있는 기본 단위 수량 (+ 들어옴, - 나감)
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'fermentation', 'bottling', 'semi', 'shipping')),
  source_id text,
  plan_id text,
  reason text,
  corrects_id text REFERENCES public.material_ledger(id) ON DELETE RESTRICT,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (kind NOT IN ('opening', 'receipt') OR quantity > 0),
  CHECK (kind <> 'use' OR quantity < 0),
  CHECK (kind <> 'reject' OR quantity = 0),
  CHECK (kind <> 'adjust' OR (quantity <> 0 AND coalesce(reason, '') <> '')),
  CHECK ((kind = 'correction') = (corrects_id IS NOT NULL)),
  CHECK (kind <> 'correction' OR coalesce(reason, '') <> '')
);

CREATE INDEX IF NOT EXISTS material_ledger_material_idx ON public.material_ledger (material_id, entry_date);
CREATE INDEX IF NOT EXISTS material_ledger_lot_idx ON public.material_ledger (lot_id);
CREATE INDEX IF NOT EXISTS material_ledger_date_idx ON public.material_ledger (entry_date);
CREATE INDEX IF NOT EXISTS material_ledger_plan_idx ON public.material_ledger (plan_id) WHERE plan_id IS NOT NULL;
-- 한 기록은 한 번만 정정(취소)할 수 있다.
CREATE UNIQUE INDEX IF NOT EXISTS material_ledger_corrects_key ON public.material_ledger (corrects_id) WHERE corrects_id IS NOT NULL;

-- 트리거 함수는 SECURITY DEFINER: 호출자가 RLS 로 못 읽는 표(단가표·로트)도 검사해야 한다.
-- 수불 기록 검사: 로트·원료 일치, 관리 제외 원료 차단, 정정은 원래 기록을 정확히 취소
CREATE OR REPLACE FUNCTION public.check_material_ledger_entry()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  lot public.material_lots%ROWTYPE;
  target public.material_ledger%ROWTYPE;
BEGIN
  SELECT * INTO lot FROM public.material_lots WHERE id = NEW.lot_id;
  IF lot.material_id <> NEW.material_id THEN
    RAISE EXCEPTION '로트와 원료가 맞지 않습니다';
  END IF;

  IF NEW.kind = 'correction' THEN
    SELECT * INTO target FROM public.material_ledger WHERE id = NEW.corrects_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION '정정할 기록이 없습니다';
    END IF;
    IF target.kind = 'correction' THEN
      RAISE EXCEPTION '정정 기록은 다시 정정할 수 없습니다. 새 기록으로 바로잡으세요';
    END IF;
    IF target.lot_id <> NEW.lot_id OR NEW.quantity <> -target.quantity THEN
      RAISE EXCEPTION '정정 기록은 원래 기록과 같은 로트에서 수량을 정확히 취소해야 합니다';
    END IF;
    RETURN NEW;   -- 관리 제외로 바뀐 원료라도 기존 기록 정정은 허용
  END IF;

  IF EXISTS (SELECT 1 FROM public.material_costs WHERE id = NEW.material_id AND ledger_excluded) THEN
    RAISE EXCEPTION '수불부 관리 제외 원료입니다';
  END IF;

  IF (NEW.kind = 'reject') <> (lot.status = 'rejected') THEN
    RAISE EXCEPTION '부적합 로트에는 부적합 기록만 남길 수 있습니다';
  END IF;
  IF NEW.kind = 'opening' AND NOT lot.is_opening THEN
    RAISE EXCEPTION '기초 재고 기록은 기초 재고 로트에만 남길 수 있습니다';
  END IF;
  IF NEW.kind = 'receipt' AND lot.is_opening THEN
    RAISE EXCEPTION '기초 재고 로트에는 입고 기록을 남길 수 없습니다';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS check_material_ledger_entry ON public.material_ledger;
CREATE TRIGGER check_material_ledger_entry
  BEFORE INSERT ON public.material_ledger
  FOR EACH ROW EXECUTE FUNCTION public.check_material_ledger_entry();

-- 관리 제외 원료에는 새 로트를 만들 수 없다.
CREATE OR REPLACE FUNCTION public.check_material_lot()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.material_costs WHERE id = NEW.material_id AND ledger_excluded) THEN
    RAISE EXCEPTION '수불부 관리 제외 원료입니다';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS check_material_lot ON public.material_lots;
CREATE TRIGGER check_material_lot
  BEFORE INSERT ON public.material_lots
  FOR EACH ROW EXECUTE FUNCTION public.check_material_lot();

-- 5. 수불 기록이 있는 원료: 단위 계열 변경 금지 (삭제는 외래 키가 막는다)
CREATE OR REPLACE FUNCTION public.guard_material_unit_family()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.material_unit_family(NEW.unit) <> public.material_unit_family(OLD.unit)
     AND EXISTS (SELECT 1 FROM public.material_lots WHERE material_id = OLD.id) THEN
    RAISE EXCEPTION '수불 기록이 있는 원료는 단위 계열(g·ml·개)을 바꿀 수 없습니다';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_material_unit_family ON public.material_costs;
CREATE TRIGGER guard_material_unit_family
  BEFORE UPDATE OF unit ON public.material_costs
  FOR EACH ROW EXECUTE FUNCTION public.guard_material_unit_family();

-- RLS: 추가만 허용 ------------------------------------------------------------
ALTER TABLE public.material_lots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.material_lot_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.material_ledger ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.material_lots, public.material_lot_prices, public.material_ledger FROM anon;
REVOKE UPDATE, DELETE, TRUNCATE ON public.material_lots, public.material_lot_prices, public.material_ledger FROM authenticated;

DROP POLICY IF EXISTS material_lots_select ON public.material_lots;
DROP POLICY IF EXISTS material_lots_insert ON public.material_lots;
CREATE POLICY material_lots_select ON public.material_lots FOR SELECT TO authenticated
  USING ((select public.has_permission('menu.ledger')));
-- 기초 재고 로트는 정정·조정 권한자만
CREATE POLICY material_lots_insert ON public.material_lots FOR INSERT TO authenticated
  WITH CHECK (
    created_by = (select auth.uid())
    AND (select public.has_permission('menu.ledger'))
    AND (NOT is_opening OR (select public.has_permission('ledger.adjust')))
  );

DROP POLICY IF EXISTS material_lot_prices_select ON public.material_lot_prices;
DROP POLICY IF EXISTS material_lot_prices_insert ON public.material_lot_prices;
CREATE POLICY material_lot_prices_select ON public.material_lot_prices FOR SELECT TO authenticated
  USING ((select public.has_permission('recipes.cost')));
CREATE POLICY material_lot_prices_insert ON public.material_lot_prices FOR INSERT TO authenticated
  WITH CHECK (created_by = (select auth.uid()) AND (select public.has_permission('recipes.cost')));

DROP POLICY IF EXISTS material_ledger_select ON public.material_ledger;
DROP POLICY IF EXISTS material_ledger_insert ON public.material_ledger;
CREATE POLICY material_ledger_select ON public.material_ledger FOR SELECT TO authenticated
  USING ((select public.has_permission('menu.ledger')));
-- 입고·사용·부적합은 수불부 권한, 기초·실사 조정·정정은 정정·조정 권한
CREATE POLICY material_ledger_insert ON public.material_ledger FOR INSERT TO authenticated
  WITH CHECK (
    created_by = (select auth.uid())
    AND (
      (kind IN ('receipt', 'use', 'reject') AND (select public.has_permission('menu.ledger')))
      OR (select public.has_permission('ledger.adjust'))
    )
  );

-- 4. 단가를 뺀 원료 목록 -------------------------------------------------------
CREATE OR REPLACE FUNCTION public.material_catalog()
RETURNS TABLE (
  id text,
  category text,
  name text,
  manufacturer text,
  supplier text,
  package_qty numeric,
  unit text,
  ledger_excluded boolean,
  is_inactive boolean,
  safety_stock numeric,
  expiry_alert_days integer,
  material_code text
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.id, m.category, m.name, m.manufacturer, m.supplier, m.package_qty, m.unit,
         m.ledger_excluded, m.is_inactive, m.safety_stock, m.expiry_alert_days, m.material_code
  FROM public.material_costs m
  WHERE public.has_permission('menu.ledger') OR public.has_permission('recipes.cost')
  ORDER BY m.category, m.name;
$$;

REVOKE ALL ON FUNCTION public.material_catalog() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.material_catalog() TO authenticated;

COMMIT;
