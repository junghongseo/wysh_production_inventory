# Wyshboard 전체 진행 현황 (인계용)

마지막 정리: 2026-12-03 (데스크톱 → 노트북 이어서 작업용)

다른 컴퓨터·다른 계정에서 이어서 시작할 때 **이 문서를 맨 먼저** 읽는다. 기능별 세부 내용은 각 링크 문서가 기준이다.
코드 기준점: `origin/main` = `d877f98` (PR #56, 2026-12-01). 그 뒤로 main에 들어간 코드는 없다.

## 1. 한눈에 보기

| 기능 | 상태 | 다음 할 일 | 기준 문서 |
|---|---|---|---|
| 개인 계정·권한 (1단계, 2-A, 2-B DB 잠금) | **완료** (PR #1~#13, 운영 적용) | 백업 테이블 정리(12월 중·하순, 사용자 확인 후) | `docs/phase2-handoff.md` |
| 모바일 화면 개선 1~3단계 | **완료** (PR #9, #14, #15) | 없음 | `docs/mobile-ux-plan.md` |
| 동기화 안정화 (저장 대기열·배치 동기화) | **완료** (PR #16, #17, #21) | 없음 | `CLAUDE.md` 구조 절 |
| AI 매니저 | **완료** — Claude Haiku 5.5 고정 (PR #42, #43) | 없음 | `supabase/functions/ai-manager/` |
| 원료 수불부 (1~3단계 + 반출) | **코드 완료** (PR #24~#41, 운영 적용) | **사용자가 전체 원료 기초 재고를 한날 입력** → 실제 데이터 확인 | `docs/material-ledger-design.md` |
| 근무 기록 (연차 등) | **완료** (PR #47, #48, 운영 적용) | 화면에서 남의 기록에 수정·삭제 버튼이 안 보이는지 확인(코드·테스트로만 확인함) | `docs/work-records-design.md` |
| 제품 개발(R&D) 1단계 R1~R4 | **완료** (PR #45~#52) | — | `docs/rnd-design.md`, `docs/rnd-handoff.md` |
| 제품 개발(R&D) 2단계 AI 추천 R5~R8 | **R5 완료**(PR #54, 운영 적용) | **R6: 초안 Edge Function `rnd-draft`** | 같은 문서 8장 |
| 라벨 표시 기준 | **설계 질문 중** (Q1~Q23 확정) | Q24~Q28 답변 → 설계 문서 → L2/L1 | `docs/label-handoff.md` |

## 2. 진행 중인 두 갈래와 순서 약속

지금 남은 개발은 **R&D 2단계**와 **라벨 기능** 두 갈래다. 공용 파일·운영 DB가 겹치지 않게 아래 순서를 지킨다(사용자가 2026-12-01 정함).

```
R&D:   R5 ✅ ── R6 (Edge Function) ── R7 (초안 요청·기록 화면) ── R8 (Sonnet/Opus 비교)
라벨:  설계 문서·L2(새 파일만) ── 지금 가능
       L1 (원료 표시 정보 SQL·recipes.label 권한) ── R5 운영 적용 후 → 지금 가능
       L3 (라벨 화면) ─────────────────────────── R7 머지 후
```

- **R6**: Edge Function `rnd-draft`. Supabase 무료 플랜이라 **Edge Function 150초 상한** → 먼저 시간을 재 보고, 넘으면 두 번 호출로 나눈다. 유료 전환은 사용자에게 다시 묻는다. 배포는 사용자 확인 후.
- **R8 전**: 사용자가 비교용 실제 R&D 프로젝트 2~3개를 만든다(운영에 아직 0개). R8에서 Sonnet 5.5(기본) vs Opus 5.5 초안을 나란히 보고 사용자가 모델을 고른다.
- **L1 과 R6/R7의 운영 DB 변경은 한 번에 하나씩.** L1 SQL을 적용하기 전에 R&D 쪽에 적용 대기 중인 마이그레이션이 없는지 확인.
- **L3**은 `supabaseService.js` 등 공용 파일이 R7과 겹쳐서 R7 머지 뒤에.

## 3. 사용자가 해야 할 일 (앱 개발과 별개)

- [ ] 원료 수불부 **기초 재고 입력**(전체 원료를 같은 날에). 이게 있어야 사용 확정 표·로트 배분·출고표 재저장 정정을 실제 데이터로 확인할 수 있다. 지금 운영에는 로트·기록·박스 규칙·주문명 연결이 모두 0건
- [ ] R8 전에 R&D 실제 프로젝트 2~3개 만들기
- [ ] 라벨 설계 질문 Q24~Q28 답하기 (`docs/label-handoff.md` 4장)
- [ ] 백업 테이블 `backup_products_recipe_20261128` 삭제 결정(12월 중·하순 예정. 트리거 경로는 2026-11-29 확인 완료)
- [ ] PR #39 (`docs/material-ledger-design` 브랜치, 배너 티커 수정) 오래 열려 있음 → 머지할지 닫을지
- [ ] Supabase 대시보드 "유출 비밀번호 보호" 켜기(대시보드 토글, 선택)
- [ ] 데스크톱 `.claude/worktrees/`에 머지 끝난 worktree가 15개쯤 남아 있음 → 정리해도 되는지

## 4. 기능별 메모

### 원료 수불부
- HACCP 기록이라 **수정이 아니라 정정 기록만 추가**(append-only). 원료 마스터는 기존 `material_costs`
- 수불부 전용 사용자는 단가 없는 목록 `material_catalog()`를 쓰고, 로트 단가 `material_lot_prices`는 `recipes.cost` 권한만
- 아이스팩처럼 다른 브랜드와 공용인 원료는 "수불부 관리 제외" 플래그. 반출(다른 브랜드가 가져감)은 `use` + `source='transfer'`
- Edge Function `material-usage-suggest`는 앱 계산 코드를 esbuild로 묶어 싣는다(`npm run build:functions`). `src/utils/usageSuggestion.js`나 그것이 가져오는 파일을 바꾸면 **함수 재배포 필요**. `materialLedger.js`의 최상위 값은 계산식 없이 리터럴로 둔다(묶음에 새어 들어가 재배포를 부름)

### 근무 기록
- 모든 활성 팀원이 본인 기록을 쓰고, 관리자만 남의 것을 대신 입력. 승인·잔여일수 계산 없음(표시용)
- 새 파일 위주(`workRecordsService.js`, `utils/workRecords.js`, `components/workRecords/`), 전용 훅으로 `WyshContext` 밖에 있음

### R&D
- 1단계: 프로젝트·버전·시식 피드백·배합표 등록. 시식 요청하면 버전 잠김, 1인 1피드백, 본인이 남기기 전엔 남의 피드백 안 보임(RLS)
- `menu.rnd` 없는 시식자는 프로젝트 이름·버전·콘셉트만 본다(레시피·메모는 DB에서도 막음)
- `test.worker`에 `menu.rnd`, `recipes.cost` 있음
- 세부 결정과 각 PR에서 정한 것: `docs/rnd-handoff.md`

### 라벨 표시 기준
- 레시피로 원재료명·주표시면 함량·원산지·알레르기 문구 초안을 만들고 근거 조항을 붙이는 기능. 위시는 **그릭요거트(발효유류, 축산물)만** 만든다
- 근거 PDF 3개는 `식품등의 표시기준/` 폴더. 현행 고시 제2025-27호만 근거
- 전체 내용: `docs/label-handoff.md`

## 5. 노트북에서 시작하기

1. 저장소: GitHub `junghongseo/wysh_production_inventory` 클론 또는 pull
2. `.env` (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)는 git에 없음 → 데스크톱에서 직접 복사
3. `npm install` → `npm test`, `npm run build` 통과 확인
4. Supabase MCP가 같은 프로젝트에 연결됐는지 확인(DB 확인·마이그레이션·Edge Function 배포). Claude API 키는 Supabase Secret에 이미 있음
5. `gh` 설치 후 `gh auth login` (winget이 없으면 GitHub CLI 릴리스의 msi)
6. 화면 확인 설정은 `.claude/launch.json` (`wyshboard-dev` 3000, `wyshboard-dev-3002` 3002)

새 세션 시작 문장 예:
- R&D: "`docs/project-status.md`, `docs/rnd-handoff.md`, `docs/rnd-design.md` 8장 'PR R6'을 읽고 R6을 시작하자."
- 라벨: "`docs/project-status.md`와 `docs/label-handoff.md`를 읽고 라벨 설계 질문 Q24~Q28부터 이어서 하자."

## 6. 작업 규칙 (사용자와 정한 것)

- **운영 DB 변경, Edge Function 배포, PR 머지는 매번 사용자 확인 후.** 개발 서버도 운영 Supabase에 붙어 있다(개발 DB 없음)
- **설계 → 승인 → 구현.** 기능마다 grilling 질문으로 설계 문서를 확정하고, 단계(PR)는 새 세션에서 시작
- 운영 마이그레이션 전에 **강제 되돌림 사전 점검**: Supabase MCP `execute_sql`은 스크립트를 한 트랜잭션으로 돌리므로 끝에 `RAISE EXCEPTION`을 넣어 결과만 보고 되돌린다
- **테스트 계정**은 새로 만들지 않고 활성 상태의 `test.worker`(“테스트 팀원”) 권한을 바꿔 쓴다. 무엇을 바꿨는지 알린다. 로그인은 사용자가 직접(비밀번호를 Claude가 입력하지 않음)
- **worktree 화면 확인은 늘 3002번**(`--port 3002 --strictPort`). 로그인이 주소+포트별로 저장된다. 3000/3001은 건드리지 않는다
- 코드 작업은 worktree에서. 커밋은 conventional 스타일. UI 문구·응답은 한국어
- 데이터 규칙(더미 데이터 금지, 삭제는 영구적 등)은 `CLAUDE.md`

### 여러 세션 동시 작업 시 주의

- 작업 현황판 `.claude/active-work.md`는 **git에 없고 데스크톱 메인 체크아웃에만 있다.** 노트북에서는 안 보인다
- 데스크톱과 노트북에서 동시에 작업한다면, 공용 파일(`supabaseService.js`, `outbox.js`, `outboxQueue.js`, `WyshContext.jsx`, `App.jsx`, `permissions.js`/`has_permission()`)을 고치거나 운영 DB를 바꾸기 전에 GitHub 열린 PR로 겹침을 확인하고 사용자에게 먼저 알린다
- 가능하면 한쪽 컴퓨터에서만 작업하고, 옮길 때 이 문서를 갱신한다

## 7. 알아 둘 점

- **화면에서 저장 막고 확인하기**: supabase-js는 생성 시 `fetch`를 붙잡으므로 개발 페이지에서 `(await import('/src/supabaseClient.js')).supabase.rest.fetch`를 바꾼다
- **로그인 반복**: 로그인 직후 로그인 화면으로 돌아가면 edge 로그에서 `PGRST303 JWT issued at future`부터 확인(2026-11-26, 프로젝트 재시작으로 해결)
- **Edge Function 시간**: AI 매니저에서 100초 넘는 요청이 546으로 끊긴 적 있음. 무료 플랜 상한 150초
- `material_costs`는 RLS상 `recipes.cost`가 있어야 읽고 쓸 수 있다(행 단위라 단가 칸만 숨길 수 없음). 라벨 L1이 별도 표를 쓰는 이유
- `docs/phase2-handoff.md`의 "Gemini 4"는 옛 기록. 지금 AI 매니저는 Claude Haiku 5.5
- 루트의 `docs/레시피_원가_자동계산_매뉴얼.pdf`(데스크톱에만, git 미추적)는 원가 계산 매뉴얼로, 진행 중인 작업과는 관계없다
