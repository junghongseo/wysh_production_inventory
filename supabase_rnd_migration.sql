-- 제품 개발(R&D) 1단계 PR R1 (docs/rnd-design.md 8장)
-- 1. 권한 menu.rnd(제품 개발): 상위 권한이 없는 메뉴 권한이라 permission_parent()·has_permission() 은 바꿀 필요가 없다.
--    src/utils/permissions.js 의 MENU_PERMISSIONS 와 같은 키를 쓴다.
-- 2. rnd_projects(프로젝트), rnd_versions(시제품 버전), rnd_feedback(시식 피드백, 버전·작성자당 하나)
-- 3. DB 규칙
--    - 프로젝트·버전은 menu.rnd 만 읽고 쓴다. 시식자는 rnd_tasting_requests() 로 이름·버전·목표 맛만 본다(레시피·메모 없음).
--    - 잠금: 시식 요청을 연 적이 있거나 피드백이 있는 버전은 레시피(베이스 제품·원재료)를 고칠 수 없다. 메모는 고칠 수 있다.
--    - 시식 상태는 없음 → 열림 → 닫힘 으로만 바뀐다. 새 버전이 생기면 같은 프로젝트의 열린 요청은 닫힌다.
--    - 삭제: 피드백이 있는 버전·프로젝트는 지울 수 없다(상태를 "중단"으로 정리).
--    - 피드백: 로그인한 누구나 본인 이름으로, 시식 요청이 열린 버전에만 남기고 고친다. 지우기는 없다.
--    - 먼저 보지 않기: 다른 사람의 피드백은 그 버전에 본인 피드백을 남긴 뒤(또는 menu.rnd)에만 보인다.
-- 4. material_catalog(): 개발 권한자도 원재료 목록(단가 없음)을 읽게 한다.

BEGIN;

-- 2. 표 ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rnd_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (btrim(name) <> ''),
  concept text NOT NULL DEFAULT '',
  developer_id uuid REFERENCES public.profiles(id) DEFAULT auth.uid(),
  start_date date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Seoul')::date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'on_hold', 'done', 'dropped')),
  base_product_id text,
  target_cost numeric CHECK (target_cost IS NULL OR target_cost >= 0),
  registered_product_id text REFERENCES public.products(id) ON DELETE SET NULL,
  created_by uuid NOT NULL REFERENCES public.profiles(id) DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.rnd_projects IS '제품 개발 프로젝트 (docs/rnd-design.md 2장)';
COMMENT ON COLUMN public.rnd_projects.status IS 'active 진행 · on_hold 보류 · done 완료 · dropped 중단';
COMMENT ON COLUMN public.rnd_projects.target_cost IS '목표 원가(선택). 화면에서 recipes.cost 권한자에게만 보인다.';
COMMENT ON COLUMN public.rnd_projects.registered_product_id IS '배합표에 등록한 제품 (R4)';

CREATE TABLE IF NOT EXISTS public.rnd_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.rnd_projects(id) ON DELETE CASCADE,
  version_no integer NOT NULL CHECK (version_no > 0),
  base_product_id text,
  ingredients jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(ingredients) = 'array'),
  memo text NOT NULL DEFAULT '',
  tasting_status text NOT NULL DEFAULT 'none' CHECK (tasting_status IN ('none', 'open', 'closed')),
  tasting_opened_at timestamptz,
  tasting_closed_at timestamptz,
  created_by uuid NOT NULL REFERENCES public.profiles(id) DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, version_no)
);

COMMENT ON TABLE public.rnd_versions IS '시제품 버전 (docs/rnd-design.md 3장). 레시피 형식은 플레이버 제품과 같다.';
COMMENT ON COLUMN public.rnd_versions.ingredients IS
  '배합표 ingredients 와 같은 줄 형식 [{ materialId, name, ratio }]. 단가표에 없는 새 원재료(2단계 AI)는 materialId 없이 name 만 둔다.';
COMMENT ON COLUMN public.rnd_versions.tasting_status IS 'none 요청 전 · open 시식 중 · closed 마감';

CREATE TABLE IF NOT EXISTS public.rnd_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES public.rnd_versions(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) DEFAULT auth.uid(),
  sweetness smallint NOT NULL CHECK (sweetness BETWEEN 1 AND 5),
  acidity smallint NOT NULL CHECK (acidity BETWEEN 1 AND 5),
  texture smallint NOT NULL CHECK (texture BETWEEN 1 AND 5),
  aroma smallint NOT NULL CHECK (aroma BETWEEN 1 AND 5),
  overall smallint NOT NULL CHECK (overall BETWEEN 1 AND 5),
  comment text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (version_id, author_id)
);

COMMENT ON TABLE public.rnd_feedback IS '시식 피드백 (docs/rnd-design.md 4장). 버전·작성자당 하나, 이름 공개.';

CREATE INDEX IF NOT EXISTS rnd_versions_project_idx ON public.rnd_versions (project_id);
CREATE INDEX IF NOT EXISTS rnd_versions_open_idx ON public.rnd_versions (tasting_status) WHERE tasting_status = 'open';
CREATE INDEX IF NOT EXISTS rnd_feedback_author_idx ON public.rnd_feedback (author_id);

-- 3. 트리거 -----------------------------------------------------------------
-- 피드백이 있는 버전인지 (RLS 를 거치지 않고 본다)
CREATE OR REPLACE FUNCTION public.rnd_version_has_feedback(v uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.rnd_feedback WHERE version_id = v);
$$;

CREATE OR REPLACE FUNCTION public.rnd_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS rnd_projects_touch ON public.rnd_projects;
CREATE TRIGGER rnd_projects_touch BEFORE UPDATE ON public.rnd_projects
  FOR EACH ROW EXECUTE FUNCTION public.rnd_touch_updated_at();

-- 프로젝트: 만든 사람은 바꿀 수 없다. 피드백이 있으면 지울 수 없다.
CREATE OR REPLACE FUNCTION public.rnd_guard_project()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION '프로젝트를 만든 사람은 바꿀 수 없습니다';
    END IF;
    RETURN NEW;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.rnd_versions v JOIN public.rnd_feedback f ON f.version_id = v.id
    WHERE v.project_id = OLD.id
  ) THEN
    RAISE EXCEPTION '시식 피드백이 있는 프로젝트는 삭제할 수 없습니다. 상태를 "중단"으로 바꿔 주세요';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS rnd_guard_project ON public.rnd_projects;
CREATE TRIGGER rnd_guard_project BEFORE UPDATE OR DELETE ON public.rnd_projects
  FOR EACH ROW EXECUTE FUNCTION public.rnd_guard_project();

-- 버전: 잠금, 시식 상태 순서, 삭제 조건
CREATE OR REPLACE FUNCTION public.rnd_guard_version()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF public.rnd_version_has_feedback(OLD.id) THEN
      RAISE EXCEPTION '시식 피드백이 있는 버전은 삭제할 수 없습니다';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- 새 버전은 시식 요청 전 상태로만 만든다
    IF NEW.tasting_status <> 'none' THEN
      RAISE EXCEPTION '새 버전은 시식 요청 전 상태로 만들어야 합니다';
    END IF;
    NEW.tasting_opened_at := NULL;
    NEW.tasting_closed_at := NULL;
    RETURN NEW;
  END IF;

  -- UPDATE
  IF NEW.project_id IS DISTINCT FROM OLD.project_id
     OR NEW.version_no IS DISTINCT FROM OLD.version_no
     OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION '버전의 프로젝트·번호·만든 사람은 바꿀 수 없습니다';
  END IF;

  IF (NEW.base_product_id IS DISTINCT FROM OLD.base_product_id OR NEW.ingredients IS DISTINCT FROM OLD.ingredients)
     AND (OLD.tasting_status <> 'none' OR public.rnd_version_has_feedback(OLD.id)) THEN
    RAISE EXCEPTION '시식 요청을 보냈거나 피드백이 있는 버전은 레시피를 고칠 수 없습니다. 새 버전을 만들어 주세요';
  END IF;

  IF NEW.tasting_status IS DISTINCT FROM OLD.tasting_status THEN
    IF OLD.tasting_status = 'none' AND NEW.tasting_status = 'open' THEN
      NEW.tasting_opened_at := now();
    ELSIF OLD.tasting_status = 'open' AND NEW.tasting_status = 'closed' THEN
      NEW.tasting_closed_at := now();
    ELSE
      RAISE EXCEPTION '시식 상태는 요청 전 → 시식 중 → 마감 순서로만 바꿀 수 있습니다';
    END IF;
  ELSE
    NEW.tasting_opened_at := OLD.tasting_opened_at;
    NEW.tasting_closed_at := OLD.tasting_closed_at;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS rnd_guard_version ON public.rnd_versions;
CREATE TRIGGER rnd_guard_version BEFORE INSERT OR UPDATE OR DELETE ON public.rnd_versions
  FOR EACH ROW EXECUTE FUNCTION public.rnd_guard_version();

-- 새 버전이 생기면 같은 프로젝트의 열린 시식 요청을 닫는다 (4장)
CREATE OR REPLACE FUNCTION public.rnd_close_previous_tastings()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.rnd_versions
  SET tasting_status = 'closed'
  WHERE project_id = NEW.project_id AND id <> NEW.id AND tasting_status = 'open';
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS rnd_close_previous_tastings ON public.rnd_versions;
CREATE TRIGGER rnd_close_previous_tastings AFTER INSERT ON public.rnd_versions
  FOR EACH ROW EXECUTE FUNCTION public.rnd_close_previous_tastings();

-- 피드백: 시식 요청이 열린 버전에만, 버전·작성자는 바꿀 수 없다
CREATE OR REPLACE FUNCTION public.rnd_guard_feedback()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.version_id IS DISTINCT FROM OLD.version_id OR NEW.author_id IS DISTINCT FROM OLD.author_id) THEN
    RAISE EXCEPTION '피드백의 버전·작성자는 바꿀 수 없습니다';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.rnd_versions WHERE id = NEW.version_id AND tasting_status = 'open') THEN
    RAISE EXCEPTION '시식 요청이 열려 있는 버전에만 피드백을 남기거나 고칠 수 있습니다';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS rnd_guard_feedback ON public.rnd_feedback;
CREATE TRIGGER rnd_guard_feedback BEFORE INSERT OR UPDATE ON public.rnd_feedback
  FOR EACH ROW EXECUTE FUNCTION public.rnd_guard_feedback();

-- RLS -----------------------------------------------------------------------
ALTER TABLE public.rnd_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rnd_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rnd_feedback ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.rnd_projects, public.rnd_versions, public.rnd_feedback FROM anon;
REVOKE TRUNCATE ON public.rnd_projects, public.rnd_versions, public.rnd_feedback FROM authenticated;
REVOKE DELETE ON public.rnd_feedback FROM authenticated;

-- 그 버전에 본인 피드백이 있는지 (rnd_feedback 정책 안에서 같은 표를 다시 읽으면 재귀가 되므로 함수로 본다)
CREATE OR REPLACE FUNCTION public.rnd_has_my_feedback(v uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.rnd_feedback WHERE version_id = v AND author_id = auth.uid());
$$;

DROP POLICY IF EXISTS rnd_projects_select ON public.rnd_projects;
DROP POLICY IF EXISTS rnd_projects_insert ON public.rnd_projects;
DROP POLICY IF EXISTS rnd_projects_update ON public.rnd_projects;
DROP POLICY IF EXISTS rnd_projects_delete ON public.rnd_projects;
CREATE POLICY rnd_projects_select ON public.rnd_projects FOR SELECT TO authenticated
  USING ((select public.has_permission('menu.rnd')));
CREATE POLICY rnd_projects_insert ON public.rnd_projects FOR INSERT TO authenticated
  WITH CHECK (created_by = (select auth.uid()) AND (select public.has_permission('menu.rnd')));
CREATE POLICY rnd_projects_update ON public.rnd_projects FOR UPDATE TO authenticated
  USING ((select public.has_permission('menu.rnd')))
  WITH CHECK ((select public.has_permission('menu.rnd')));
CREATE POLICY rnd_projects_delete ON public.rnd_projects FOR DELETE TO authenticated
  USING ((select public.has_permission('menu.rnd')));

DROP POLICY IF EXISTS rnd_versions_select ON public.rnd_versions;
DROP POLICY IF EXISTS rnd_versions_insert ON public.rnd_versions;
DROP POLICY IF EXISTS rnd_versions_update ON public.rnd_versions;
DROP POLICY IF EXISTS rnd_versions_delete ON public.rnd_versions;
CREATE POLICY rnd_versions_select ON public.rnd_versions FOR SELECT TO authenticated
  USING ((select public.has_permission('menu.rnd')));
CREATE POLICY rnd_versions_insert ON public.rnd_versions FOR INSERT TO authenticated
  WITH CHECK (created_by = (select auth.uid()) AND (select public.has_permission('menu.rnd')));
CREATE POLICY rnd_versions_update ON public.rnd_versions FOR UPDATE TO authenticated
  USING ((select public.has_permission('menu.rnd')))
  WITH CHECK ((select public.has_permission('menu.rnd')));
CREATE POLICY rnd_versions_delete ON public.rnd_versions FOR DELETE TO authenticated
  USING ((select public.has_permission('menu.rnd')));

DROP POLICY IF EXISTS rnd_feedback_select ON public.rnd_feedback;
DROP POLICY IF EXISTS rnd_feedback_insert ON public.rnd_feedback;
DROP POLICY IF EXISTS rnd_feedback_update ON public.rnd_feedback;
CREATE POLICY rnd_feedback_select ON public.rnd_feedback FOR SELECT TO authenticated
  USING (
    author_id = (select auth.uid())
    OR (select public.has_permission('menu.rnd'))
    OR public.rnd_has_my_feedback(version_id)
  );
CREATE POLICY rnd_feedback_insert ON public.rnd_feedback FOR INSERT TO authenticated
  WITH CHECK (author_id = (select auth.uid()));
CREATE POLICY rnd_feedback_update ON public.rnd_feedback FOR UPDATE TO authenticated
  USING (author_id = (select auth.uid()))
  WITH CHECK (author_id = (select auth.uid()));

-- 시식자용: 열린 시식 요청 (레시피·메모 없음) --------------------------------
CREATE OR REPLACE FUNCTION public.rnd_tasting_requests()
RETURNS TABLE (
  version_id uuid,
  project_id uuid,
  project_name text,
  concept text,
  version_no integer,
  tasting_opened_at timestamptz,
  my_feedback boolean
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT v.id, p.id, p.name, p.concept, v.version_no, v.tasting_opened_at,
         EXISTS (SELECT 1 FROM public.rnd_feedback f WHERE f.version_id = v.id AND f.author_id = auth.uid())
  FROM public.rnd_versions v
  JOIN public.rnd_projects p ON p.id = v.project_id
  JOIN public.profiles me ON me.id = auth.uid() AND me.is_active
  WHERE v.tasting_status = 'open'
  ORDER BY v.tasting_opened_at, p.name, v.version_no;
$$;

REVOKE ALL ON FUNCTION public.rnd_tasting_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rnd_tasting_requests() TO authenticated;
REVOKE ALL ON FUNCTION public.rnd_has_my_feedback(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rnd_has_my_feedback(uuid) TO authenticated;
-- 트리거(SECURITY DEFINER) 안에서만 쓴다. 트리거는 실행 권한 없이도 동작하므로 API(rpc)로는 열지 않는다.
REVOKE ALL ON FUNCTION public.rnd_version_has_feedback(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rnd_guard_project(), public.rnd_guard_version(),
  public.rnd_close_previous_tastings(), public.rnd_guard_feedback() FROM PUBLIC, anon, authenticated;

-- 4. 원재료 목록(단가 없음): 개발 권한자도 읽는다 ------------------------------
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
  WHERE public.has_permission('menu.ledger') OR public.has_permission('recipes.cost') OR public.has_permission('menu.rnd')
  ORDER BY m.category, m.name;
$$;

COMMIT;

-- 되돌리기 (개발 데이터가 모두 지워진다):
-- BEGIN;
-- DROP FUNCTION IF EXISTS public.rnd_tasting_requests();
-- DROP TABLE IF EXISTS public.rnd_feedback, public.rnd_versions, public.rnd_projects;
-- DROP FUNCTION IF EXISTS public.rnd_has_my_feedback(uuid), public.rnd_version_has_feedback(uuid),
--   public.rnd_guard_feedback(), public.rnd_close_previous_tastings(), public.rnd_guard_version(),
--   public.rnd_guard_project(), public.rnd_touch_updated_at();
-- material_catalog() 는 supabase_material_ledger_migration.sql 의 정의로 다시 만든다(menu.rnd 조건만 빠짐).
-- COMMIT;
