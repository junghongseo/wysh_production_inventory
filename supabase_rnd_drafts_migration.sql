-- 제품 개발(R&D) 2단계 PR R5: AI 초안 기록 (docs/rnd-design.md 6장, 8장 "PR R5")
-- 1. rnd_drafts(AI 레시피 초안 기록). 결과 레시피는 버전과 같은 형식(base_product_id + ingredients).
-- 2. rnd_versions.draft_id: "이 안으로 새 버전 만들기"로 만든 버전이 어느 초안에서 왔는지. 만들 때만 넣고 바꾸지 않는다.
-- 3. DB 규칙
--    - 초안 읽기는 menu.rnd 만. 앱(authenticated)은 쓰거나 지우지 못하고, 쓰기는 Edge Function(서비스 키, RLS 우회)만 한다.
--    - 초안은 기록이라 따로 지우지 않고 프로젝트를 지울 때만 함께 지워진다.
--    - 상태는 작성 중(pending) → 완료(done)·실패(failed) 로만 바뀌고, 끝난 초안은 고칠 수 없다.
--      서비스 키도 트리거는 거치므로 이 순서는 함수 쪽 실수까지 막는다.
--    - 한 프로젝트에 작성 중 초안은 하나만(중복 과금 방지). "작성 중"으로 오래 남은 초안은
--      다음 요청 때 함수(R6)가 실패로 정리하고, 화면(R7)은 일정 시간 뒤 실패로 보이게 한다. DB 쪽 예약 작업은 두지 않는다.

BEGIN;

-- 1. 초안 기록 ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rnd_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.rnd_projects(id) ON DELETE CASCADE,
  requested_by uuid NOT NULL REFERENCES public.profiles(id),
  instruction text NOT NULL DEFAULT '',
  base_version_id uuid REFERENCES public.rnd_versions(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'failed')),
  model text NOT NULL CHECK (btrim(model) <> ''),
  effort text NOT NULL CHECK (effort IN ('low', 'medium', 'high', 'xhigh', 'max')),
  cost_shared boolean NOT NULL DEFAULT false,
  base_product_id text,
  ingredients jsonb CHECK (ingredients IS NULL OR jsonb_typeof(ingredients) = 'array'),
  explanation text NOT NULL DEFAULT '',
  sources jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(sources) = 'array'),
  error text,
  usage jsonb CHECK (usage IS NULL OR jsonb_typeof(usage) = 'object'),
  duration_ms integer CHECK (duration_ms IS NULL OR duration_ms >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  CHECK ((status = 'pending') = (finished_at IS NULL)),
  CHECK (status <> 'done' OR ingredients IS NOT NULL),
  CHECK (status <> 'failed' OR btrim(coalesce(error, '')) <> '')
);

COMMENT ON TABLE public.rnd_drafts IS 'AI 레시피 초안 기록 (docs/rnd-design.md 6장). 쓰기는 Edge Function(서비스 키)만.';
COMMENT ON COLUMN public.rnd_drafts.requested_by IS '초안을 요청한 사람';
COMMENT ON COLUMN public.rnd_drafts.instruction IS '추가 지시 (예: 산미를 더 줄이고 원가 1,500원 이하)';
COMMENT ON COLUMN public.rnd_drafts.base_version_id IS '기준 버전(선택). 버전이 지워지면 비운다.';
COMMENT ON COLUMN public.rnd_drafts.status IS 'pending 작성 중 · done 완료 · failed 실패';
COMMENT ON COLUMN public.rnd_drafts.model IS '사용 모델 id (예: claude-sonnet-5-5)';
COMMENT ON COLUMN public.rnd_drafts.effort IS '사고 깊이 output_config.effort';
COMMENT ON COLUMN public.rnd_drafts.cost_shared IS '단가·목표 원가를 AI에게 넘겼는지 (요청한 사람의 recipes.cost 권한, 서버에서 확인)';
COMMENT ON COLUMN public.rnd_drafts.ingredients IS
  '결과 레시피. rnd_versions.ingredients 와 같은 줄 형식: 베이스 {productId, name, ratio} · 원재료 {materialId, name, ratio} · 단가표에 없는 원재료 {name, ratio}. 완료 전에는 NULL.';
COMMENT ON COLUMN public.rnd_drafts.sources IS '출처 링크 [{title, url}]';
COMMENT ON COLUMN public.rnd_drafts.error IS '실패 사유';
COMMENT ON COLUMN public.rnd_drafts.usage IS 'Claude 응답 usage (토큰·웹 검색 횟수). 비용·effort 판단용';
COMMENT ON COLUMN public.rnd_drafts.duration_ms IS '걸린 시간(ms)';

CREATE INDEX IF NOT EXISTS rnd_drafts_project_idx ON public.rnd_drafts (project_id, created_at);
-- 한 프로젝트에 작성 중 초안은 하나만
CREATE UNIQUE INDEX IF NOT EXISTS rnd_drafts_one_pending_idx ON public.rnd_drafts (project_id) WHERE status = 'pending';

-- 2. 버전 ← 초안 --------------------------------------------------------------
-- ON DELETE 는 기본(NO ACTION)으로 둔다. 초안은 프로젝트를 지울 때만 지워지고, 그때 버전도 같은 문장 안에서 지워지므로
-- 문장 끝 검사에 걸리지 않는다. SET NULL 로 두면 버전 행을 고치게 되어 아래 "바꿀 수 없음" 규칙과 부딪힌다.
ALTER TABLE public.rnd_versions ADD COLUMN IF NOT EXISTS draft_id uuid REFERENCES public.rnd_drafts(id);
COMMENT ON COLUMN public.rnd_versions.draft_id IS '이 버전을 만든 AI 초안(선택). 버전을 만들 때만 넣고 바꾸지 않는다.';
-- 한 초안으로는 버전 하나만 (두 번 눌러 같은 버전이 둘 생기지 않게)
CREATE UNIQUE INDEX IF NOT EXISTS rnd_versions_draft_idx ON public.rnd_versions (draft_id) WHERE draft_id IS NOT NULL;

-- 3. 트리거 -------------------------------------------------------------------
-- 초안: 작성 중으로만 만들고, 작성 중 → 완료·실패 로만 바꾼다. 끝난 초안은 고칠 수 없다.
CREATE OR REPLACE FUNCTION public.rnd_guard_draft()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' THEN
      RAISE EXCEPTION '초안은 작성 중 상태로 만들어야 합니다';
    END IF;
    IF NEW.base_version_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.rnd_versions WHERE id = NEW.base_version_id AND project_id = NEW.project_id
    ) THEN
      RAISE EXCEPTION '기준 버전이 이 프로젝트의 버전이 아닙니다';
    END IF;
    NEW.created_at := now();
    NEW.finished_at := NULL;
    RETURN NEW;
  END IF;

  -- UPDATE
  IF NEW.project_id IS DISTINCT FROM OLD.project_id
     OR NEW.requested_by IS DISTINCT FROM OLD.requested_by
     OR NEW.instruction IS DISTINCT FROM OLD.instruction
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR (NEW.base_version_id IS DISTINCT FROM OLD.base_version_id AND NEW.base_version_id IS NOT NULL) THEN
    RAISE EXCEPTION '초안의 프로젝트·요청한 사람·지시·기준 버전·만든 시각은 바꿀 수 없습니다';
  END IF;

  IF OLD.status <> 'pending' THEN
    -- 끝난 초안: 기준 버전이 지워져 비워지는 것만 허용
    IF (to_jsonb(NEW) - 'base_version_id') IS DISTINCT FROM (to_jsonb(OLD) - 'base_version_id') THEN
      RAISE EXCEPTION '끝난 초안은 고칠 수 없습니다';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status <> 'pending' THEN
    NEW.finished_at := now();
  ELSE
    NEW.finished_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS rnd_guard_draft ON public.rnd_drafts;
CREATE TRIGGER rnd_guard_draft BEFORE INSERT OR UPDATE ON public.rnd_drafts
  FOR EACH ROW EXECUTE FUNCTION public.rnd_guard_draft();

-- 버전: R1 규칙 그대로 + draft_id (만들 때만, 같은 프로젝트의 완료된 초안만, 이후 바꿀 수 없음)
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
    IF NEW.draft_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.rnd_drafts WHERE id = NEW.draft_id AND project_id = NEW.project_id AND status = 'done'
    ) THEN
      RAISE EXCEPTION '이 프로젝트의 완료된 AI 초안으로만 버전을 만들 수 있습니다';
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

  IF NEW.draft_id IS DISTINCT FROM OLD.draft_id THEN
    RAISE EXCEPTION '버전을 만든 AI 초안은 바꿀 수 없습니다';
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

-- 4. RLS ----------------------------------------------------------------------
ALTER TABLE public.rnd_drafts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.rnd_drafts FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.rnd_drafts FROM authenticated;

DROP POLICY IF EXISTS rnd_drafts_select ON public.rnd_drafts;
CREATE POLICY rnd_drafts_select ON public.rnd_drafts FOR SELECT TO authenticated
  USING ((select public.has_permission('menu.rnd')));
-- 쓰기 정책은 두지 않는다(서비스 키는 RLS 를 거치지 않는다).

REVOKE ALL ON FUNCTION public.rnd_guard_draft(), public.rnd_guard_version() FROM PUBLIC, anon, authenticated;

COMMIT;

-- 되돌리기 (초안 기록이 모두 지워진다):
-- BEGIN;
-- DROP INDEX IF EXISTS public.rnd_versions_draft_idx;
-- ALTER TABLE public.rnd_versions DROP COLUMN IF EXISTS draft_id;
-- DROP TABLE IF EXISTS public.rnd_drafts;
-- DROP FUNCTION IF EXISTS public.rnd_guard_draft();
-- rnd_guard_version() 은 supabase_rnd_migration.sql 의 정의로 다시 만든다(draft_id 검사만 빠짐).
-- COMMIT;
