# 근무 기록(연차 등) 설계

확정일: 2026-12-01. 질의응답(Q1~Q16)으로 정한 내용이다.

## 1. 배경

- 팀원들이 연차·반차·대체휴무를 캘린더 **일정 메모**(`calendar_notes`)에 적어 왔다.
- 일정 메모는 **날짜당 1개**(키 `date_str`)라서 "보람 연차/12월 2차 드랍 주문"처럼 업무 일정과 섞이고, 기간은 "12/14~12/16"처럼 글로 적힌다.
- 메모 작성은 `calendar.notes` 권한자만 할 수 있다(2026-12-01 기준 활성 10명 중 6명). 나머지는 본인 연차를 직접 넣을 수 없다.

→ 사람에게 붙는 **근무 기록**을 따로 만들고, 모든 팀원이 쓸 수 있게 한다.

## 2. 확정 사항

| # | 항목 | 결정 |
|---|------|------|
| Q1 | 기록의 주인 | 기록마다 대상자 계정(`member_id`)이 있다. 하루에 여러 건이 들어갈 수 있다. |
| Q2 | 권한 | 새 권한 키는 없다. 활성 팀원이면 누구나 읽고 쓴다. 수정·삭제는 본인과 관리자만 한다. |
| Q3 | 종류 | 연차 / 오전 반차 / 오후 반차 / 대체휴무 / 기타. 사유·메모 칸을 따로 둔다. 기타는 메모에 내용을 적는다(막근, 외부 행사 근무 등). 종류마다 색이 다르다. |
| Q4 | 기간 | 시작일~종료일 범위를 한 건으로 저장한다. 반차는 하루만 고를 수 있다(시작일 = 종료일). |
| Q5 | 범위 밖 | 승인 절차와 연차 잔여일수 계산은 하지 않는다. 표시용 기능이다. |
| Q6 | 기존 메모 | 자동으로 옮기지 않는다. 일정 메모는 그대로 둔다. |
| Q7 | 달력 표시 | 생산 일정 아래에 테두리형 칩을 놓는다(예: "보람 연차", 종류별 색). 한 칸에 최대 2개를 보여 주고 나머지는 `+N`으로 줄인다. 메모(📌 채운 배지)와 생산 일정(채운 막대)과는 모양으로 구분한다. |
| Q8 | 입력 위치 | 날짜 상세 영역에 "근무 기록 추가" 버튼(모든 팀원)과 그날의 기록 목록을 둔다. 본인 기록에는 수정·삭제 버튼이 붙는다. 모바일 일정 목록에도 표시한다. |
| Q9 | 대신 입력 | 일반 팀원은 본인 것만 등록한다. 관리자만 대상자를 고를 수 있다. 계정이 없는 사람은 계정을 먼저 만든다. |
| Q10 | 주말 | 범위 안의 모든 날에 표시한다. 주말을 자동으로 빼지 않는다. |
| Q11 | 켜기/끄기 | 캘린더에 "근무 기록 보기" 켜기/끄기 버튼을 둔다. 기본값은 켜짐이고 기기별로 localStorage에 기억한다. |
| Q12 | AI 매니저 | 1차 구현에서는 넘기지 않는다. |
| Q13 | 퇴사자 | 기록을 남긴다. 비활성 계정도 표시 이름으로 보여 준다. |
| Q14 | 겹침 | 같은 사람의 기록이 같은 날짜에 겹쳐도 허용한다(검사하지 않음). |
| Q15 | 지난 기록 | 기간 제한 없이 본인과 관리자가 수정·삭제할 수 있다. |
| Q16 | 진행 | 이 문서를 기준으로 PR 두 개로 나눈다(5장). |

## 3. 데이터

새 마이그레이션 `supabase_work_records_migration.sql`:

```sql
CREATE TABLE public.work_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES public.profiles(id) DEFAULT auth.uid(),
  kind text NOT NULL CHECK (kind IN ('annual','half_am','half_pm','substitute','other')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  note text NOT NULL DEFAULT '',
  created_by uuid NOT NULL REFERENCES public.profiles(id) DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  CHECK (kind NOT IN ('half_am','half_pm') OR start_date = end_date)
);
CREATE INDEX work_records_range_idx ON public.work_records (start_date, end_date);
```

RLS (`anon`은 전부 회수하고, `authenticated`는 TRUNCATE를 회수한다):

- select: `is_active_member()`
- insert: `is_active_member() AND created_by = auth.uid() AND (member_id = auth.uid() OR is_admin())`
- update / delete: `is_active_member() AND (member_id = auth.uid() OR is_admin())`. update의 WITH CHECK에도 같은 조건을 걸어 다른 사람에게 넘기지 못하게 한다(관리자 제외).
- Realtime 발행 목록(`supabase_realtime`)에 추가한다.

앱 쪽 (PR 1에서 구현):

- **전용 훅** `src/components/workRecords/useWorkRecords.js`. `WyshContext`의 전체 동기화에는 넣지 않는다(수불부 `useLedgerData`, R&D `useRndData`와 같은 방식).
  - 캘린더에서 읽는다.
  - 자체 Realtime 채널(`wysh_work_records_changes`)을 두고, 화면 복귀·온라인 복귀 때 다시 읽는다.
  - 대기 중인 저장·삭제는 서버 값 위에 덮어 보여 준다(`applyPendingWorkRecords`).
- **서비스**: `src/services/workRecordsService.js`(fetch/push/delete). `supabaseService.js`에서는 `settle`을 내보내기만 한다.
- **outbox**: `outbox.js` PUSHERS에 `workRecord` 한 줄을 추가한다. 키는 기록 id이고 같은 id는 덮어쓴다. `outboxQueue.js`는 바꾸지 않는다.
- **삭제**: 영구적이다. 서버에서 지워지면 다음 조회에 나타나지 않는다.
- **순수 함수**: `src/utils/workRecords.js`(종류, 입력 확인, 날짜별 기록, 권한, 정렬, 칩 문구, 행 변환). 테스트는 `workRecords.test.js`에 둔다.

### 다른 작업과 겹치지 않게

- 같은 시기에 R&D(R3·R4)가 `supabaseService.js` 끝부분, `outbox.js` PUSHERS 끝과 rnd import 줄, `outboxQueue.js`, `App.jsx`를 수정한다.
- 근무 기록은 새 파일 위주로 만들고, 공용 파일은 위의 두 곳(`settle` export, PUSHERS 중간 한 줄)만 건드린다.
- PR 2(화면)는 주로 `CalendarView.jsx`를 수정한다. R&D 계획에는 이 파일을 바꾸는 단계가 없다.

## 4. 화면

- **달력 칸**: 생산 일정 아래에 칩을 놓는다. 이름은 `resolveWorkerName`과 같은 규칙으로 `profiles.display_name`을 쓴다. 3명 이상이면 `+N`으로 줄인다. 켜기/끄기 상태를 따른다.
- **날짜 상세 영역**: "근무 기록" 구역에 그날 목록, "근무 기록 추가" 버튼, 본인 기록의 수정·삭제 버튼을 둔다.
- **입력 모달** `WorkRecordModal`: 종류, 시작일, 종료일(반차는 시작일로 고정), 메모. 관리자에게만 대상자 선택이 보인다.
- **모바일 일정 목록**: 그날의 근무 기록을 같은 칩으로 표시한다.
- **켜기/끄기**: 캘린더 상단 필터 근처에 둔다.

## 5. 작업 단위

1. **PR 1 — 데이터**: 마이그레이션, RLS, `supabaseService`, `storageService`, outbox, `WyshContext` 동기화, `utils/workRecords.js`와 테스트.
2. **PR 2 — 화면**: 달력 칩, 날짜 상세 영역, `WorkRecordModal`, 모바일 일정 목록, 켜기/끄기.

확인 방법: 화면 확인은 늘 쓰는 `test.worker` 계정(`calendar.notes` 없음)으로 본인 등록·수정·삭제를 하고, 다른 사람 기록은 수정할 수 없는지 확인한다. 관리자 계정으로는 대신 입력을 확인한다.
