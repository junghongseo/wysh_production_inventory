-- 근무 기록(연차·반차·대체휴무 등) — docs/work-records-design.md
-- 1. work_records 표 (사람별, 기간 한 건)
-- 2. 수정 때 작성자·작성 시각을 지키고 수정 시각을 갱신하는 트리거
-- 3. RLS: 활성 팀원 누구나 읽기·쓰기, 수정·삭제는 본인 기록(member_id)이나 관리자
-- 4. Realtime 발행
-- 다시 실행해도 안전하다.

-- 1. 표 --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.work_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES public.profiles(id) DEFAULT auth.uid(),
  kind text NOT NULL CHECK (kind IN ('annual', 'half_am', 'half_pm', 'substitute', 'other')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  note text NOT NULL DEFAULT '',
  created_by uuid NOT NULL REFERENCES public.profiles(id) DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT work_records_range_check CHECK (end_date >= start_date),
  CONSTRAINT work_records_half_day_check CHECK (kind NOT IN ('half_am', 'half_pm') OR start_date = end_date),
  CONSTRAINT work_records_note_length_check CHECK (char_length(note) <= 500)
);

COMMENT ON TABLE public.work_records IS '근무 기록 (docs/work-records-design.md). 사람별 연차·반차·대체휴무 등, 표시용(승인·잔여일수 없음).';

CREATE INDEX IF NOT EXISTS work_records_range_idx ON public.work_records (start_date, end_date);
CREATE INDEX IF NOT EXISTS work_records_member_idx ON public.work_records (member_id);

-- 2. 수정 트리거 -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.work_records_touch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.created_by := OLD.created_by;
  NEW.created_at := OLD.created_at;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.work_records_touch() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS work_records_touch ON public.work_records;
CREATE TRIGGER work_records_touch BEFORE UPDATE ON public.work_records
  FOR EACH ROW EXECUTE FUNCTION public.work_records_touch();

-- 3. RLS ---------------------------------------------------------------------
ALTER TABLE public.work_records ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.work_records FROM anon;
REVOKE TRUNCATE ON public.work_records FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.work_records TO authenticated;

DROP POLICY IF EXISTS work_records_select ON public.work_records;
DROP POLICY IF EXISTS work_records_insert ON public.work_records;
DROP POLICY IF EXISTS work_records_update ON public.work_records;
DROP POLICY IF EXISTS work_records_delete ON public.work_records;

CREATE POLICY work_records_select ON public.work_records FOR SELECT TO authenticated
  USING ((select public.is_active_member()));

-- 등록: 작성자는 본인. 대상자는 본인이거나, 관리자면 아무나.
CREATE POLICY work_records_insert ON public.work_records FOR INSERT TO authenticated
  WITH CHECK (
    (select public.is_active_member())
    AND created_by = (select auth.uid())
    AND (member_id = (select auth.uid()) OR (select public.is_admin()))
  );

-- 수정: 본인 기록이거나 관리자. 다른 사람에게 넘기는 것도 관리자만.
CREATE POLICY work_records_update ON public.work_records FOR UPDATE TO authenticated
  USING (
    (select public.is_active_member())
    AND (member_id = (select auth.uid()) OR (select public.is_admin()))
  )
  WITH CHECK (
    (select public.is_active_member())
    AND (member_id = (select auth.uid()) OR (select public.is_admin()))
  );

CREATE POLICY work_records_delete ON public.work_records FOR DELETE TO authenticated
  USING (
    (select public.is_active_member())
    AND (member_id = (select auth.uid()) OR (select public.is_admin()))
  );

-- 4. Realtime ----------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'work_records'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.work_records;
  END IF;
END;
$$;
