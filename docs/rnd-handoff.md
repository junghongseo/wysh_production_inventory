# 제품 개발(R&D) 인계 (2026-12-01 기준)

다른 계정·다른 컴퓨터의 Claude 세션에서 제품 개발 기능을 이어서 만들기 위한 메모입니다.
이전 세션의 로컬 메모리에만 있던 작업 규칙도 여기로 옮겼습니다. 설계 자체는 [rnd-design.md](rnd-design.md)가 기준입니다.

## 지금 상태

- **설계 완료**: `docs/rnd-design.md` (PR #44). 열린 질문 없음. 1단계 PR 나누기(R1~R4)는 8장.
- **R1 (DB·권한)**: PR #45 머지, 운영 Supabase 적용 완료.
- **R2 (개발 탭: 프로젝트·버전)**: PR #46 머지 완료(브랜치 `claude/rnd-r2-tab-f799d9`).
  - `npm test`·`npm run build` 통과, 2026-12-01 3002번에서 `test.worker`로 화면 확인 완료(확인용 프로젝트는 지움).
  - `test.worker` 권한에 `menu.rnd`를 2026-12-01에 더했다(`recipes.cost`는 원래 있음).
  - R2에서 정한 것: 버전 레시피 줄 형식은 베이스 줄 `{productId, name, ratio}`(맨 앞 한 줄) · 원재료 줄 `{materialId, name, ratio}` · 이름만 있는 새 원재료 `{name, ratio}`(2단계용).
    버전 복사 때 메모도 복사. 1개 원가 중량은 같은 베이스의 플레이버 제품에서 가장 흔한 중량(화면에서 바꿀 수 있음).
    버전 저장 때 시식 상태는 보내지 않는다(R3에서 바뀐 값을 덮어쓰지 않게). 코드: `src/utils/rnd.js`, `src/components/RndView.jsx`, `src/components/rnd/`.
- **R3 (시식 요청·피드백)**: PR #49 머지 완료(브랜치 `feat/rnd-r3-tasting`). DB 스키마 변경 없음(R1 규칙 그대로 사용).
  - `npm test`·`npm run build` 통과, 2026-12-01 3002번에서 `test.worker`로 화면 확인 완료(모바일 폭).
    시식 요청 → 상단 배지 → 피드백 남기기·고치기 → 권한 없는 시식자 화면(`menu.rnd`를 잠시 뺐다가 다시 넣음) → 시식 마감.
    확인용 프로젝트·피드백은 SQL로 지웠다(피드백이 있으면 앱에서 못 지움).
  - R3에서 정한 것: 점수 뜻은 단맛·산미·향 "1 약함–5 강함", 질감 "1 묽음–5 되직함", 전체 만족도 "1 불만족–5 만족".
    모두 남겨도 열린 요청이 있으면 흐린 "시식 N건 남김" 배지를 남겨 본인 피드백을 고칠 수 있게 했다.
    배지 수는 `src/components/rnd/tastingStore.js`(RPC). 주기 동기화 끝에 `WyshContext`가 다시 세게 한다.
  - "먼저 보지 않기"는 계정이 하나라 화면에서는 못 보고, SQL 점검(되돌리기)으로만 확인했다.
- **R4 (배합표 등록)**: PR #51 머지 완료(브랜치 `feat/rnd-r4-register`). DB 스키마 변경 없음(R1의 `registered_product_id` 사용).
  - `npm test`·`npm run build` 통과, 2026-12-01 3002번에서 `test.worker`로 화면 확인 완료(모바일 폭 포함).
    막힘 안내(원재료 없음·합계 95%) → 등록 → 운영 DB에서 제품·레시피·프로젝트 연결·완료 확인 → 새로고침 뒤 "배합표 제품" 표시·등록 버튼 사라짐
    → 배합표 탭에서 제품 원가가 예상 원가와 같음 → 배합표에서 제품 삭제(연결이 DB에서 자동으로 비고 등록 버튼이 다시 보임) → 프로젝트 삭제. 확인용 데이터는 남기지 않았다.
  - R4에서 정한 것: 등록을 막는 조건은 이미 등록, 마지막 버전 아님, 원재료 없음, 베이스 없음, 단가표 미연결·단가표에서 사라진 원재료,
    같은 원재료 두 번, 비율 합계 100% 아님(배합표 저장 규칙과 같음). 입력은 제품명(기본 프로젝트 이름)·1개 중량·색상.
    출고·소비 기한과 공정 기본값은 같은 베이스의 플레이버 제품 → 베이스 제품 → 기본값 순. 부자재는 비워 두고 배합표에서 정한다.
    버전 메모는 "제품 개발 "이름" vN에서 등록" 한 줄을 앞에 붙여 레시피 메모로 옮긴다.
  - 저장 순서: `addProduct`(product 대기열) → `rndRegister`(프로젝트에 제품 연결 + 완료). 연결은 일반 프로젝트 저장과 따로 보내며,
    서버에서 `registered_product_id`가 비어 있을 때만 바꾼다(다른 기기의 먼저 한 등록을 덮어쓰지 않음. 이 경우 이쪽 제품은 배합표에 남아 직접 지워야 함).
    코드: `src/utils/rnd.js`(registrationBlockers·buildRegisteredProduct·validateRegistration), `src/components/rnd/RegisterPanel.jsx`.
- **1단계 완료** (2026-12-01, R1~R4 모두 머지). **다음 단계**: 2단계(AI 추천)는 새 세션에서 PR 나누기를 설계 문서 8장에 적어 승인받고 시작한다.
- **2단계 PR 나누기(R5~R8)**: 2026-12-01 승인(설계 문서 8장, PR #53).
  R8 전에 사용자가 비교용 실제 프로젝트 2~3개를 만든다. Supabase 무료 플랜이라 Edge Function은 150초가 상한이다(R6 시간 제한 대응 참고).
- **R5 (초안 기록 DB, 화면 없음)**: 2026-12-01 운영 DB 적용(apply_migration `rnd_drafts`) · PR #54 머지 완료. 브랜치 `claude/rnd-r5-drafts-db-815a14`, 마이그레이션 `supabase_rnd_drafts_migration.sql`.
  `rnd_drafts` 표와 `rnd_versions.draft_id`. 2026-12-01 운영 DB에서 SQL 점검(되돌리기) 23개 항목 통과:
  권한 없는 사람·anon 읽기 0건/거부, 앱에서 쓰기·고치기·지우기 거부, 작성 중 둘째 거부, 상태 순서, 프로젝트 삭제 시 초안·버전 함께 지워짐, `draft_id` 바꾸기 거부.
  R5에서 정한 것은 설계 문서 8장 "PR R5"의 "R5 구현 때 정한 것". 다음은 R6(초안 Edge Function `rnd-draft`).
- 2단계(AI 추천)는 1단계가 끝난 뒤. Sonnet 5.5 기본, 실제 프로젝트 2~3개로 Opus 5.5와 비교해 사용자가 모델을 고른다.

## 새 계정에서 준비할 것

1. 저장소 접근: GitHub `junghongseo/wysh_production_inventory`를 클론하거나 pull 하고 `main`에서 시작한다.
2. `.env` (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY): 커밋되지 않으므로 사용자가 직접 복사해 넣는다.
3. `npm install` 후 `npm test`, `npm run build`가 통과하는지 확인한다.
4. Supabase MCP(DB 확인·마이그레이션·Edge Function 배포용)가 같은 Supabase 프로젝트에 연결돼 있는지 확인한다.
   Edge Function의 Claude API 키는 Supabase 쪽 비밀값으로 이미 설정돼 있다(AI 매니저가 사용 중). 새 계정에서 따로 넣을 필요는 없다.
5. 화면 확인용 개발 서버 설정은 `.claude/launch.json`에 있다(`wyshboard-dev` 3000번, `wyshboard-dev-3002` 3002번).
6. PR 상태를 앱에서 보려면 GitHub CLI(`gh`)를 설치하고 `gh auth login`으로 로그인한다.
   `winget`이 없는 컴퓨터는 https://github.com/cli/cli/releases 의 `gh_<버전>_windows_amd64.msi`로 설치한다.
   설치 전에 열어 둔 터미널은 `gh`를 못 찾으므로 새로 열거나 `& "C:\Program Files\GitHub CLI\gh.exe"`로 실행한다.

## 작업 규칙 (사용자와 정한 것)

- **운영 DB 변경, Edge Function 배포, PR 병합은 매번 사용자 확인 후.** 개발 서버도 운영 Supabase에 연결돼 있다(별도 개발 DB 없음).
- **설계 → 승인 → 구현.** 단계마다 PR 나누기를 설계 문서에 적어 승인받고, 단계는 새 세션에서 시작한다.
- **테스트 계정**: 새 계정을 만들지 않는다. 활성 상태로 둔 `test.worker`(표시 이름 "테스트 팀원")의 권한을 시나리오에 맞게 바꿔 쓰고, 무엇을 바꿨는지 알린다.
  로그인은 사용자가 직접 한다(비밀번호를 Claude가 입력하지 않는다).
- **worktree 화면 확인은 늘 3002번 포트** (`--port 3002 --strictPort`). 로그인 세션이 주소+포트별로 저장돼서, 포트가 바뀌면 사용자가 다시 로그인해야 한다.
  3002번에 다른 worktree 서버가 떠 있으면 그걸 끄고 지금 worktree에서 다시 띄운다. 3000/3001번은 다른 세션이 쓰므로 건드리지 않는다.
- 응답과 UI 문구는 한국어. 커밋은 conventional 스타일. 나머지는 `CLAUDE.md`.

## 알아 둘 점 (이전 작업에서 얻은 것)

- **SQL 사전 점검**: Supabase MCP의 `execute_sql`은 스크립트 전체를 한 트랜잭션으로 실행한다.
  끝에 `RAISE EXCEPTION`을 넣으면 모두 되돌려지고 결과는 오류 메시지로 받는다. 운영에 마이그레이션을 적용하기 전에 이렇게 점검했다.
- **화면에서 저장 막고 확인하기**: supabase-js는 만들어질 때 `fetch`를 붙잡아 두므로, 개발 페이지에서
  `window.fetch`가 아니라 `(await import('/src/supabaseClient.js')).supabase.rest.fetch`를 바꿔야 한다.
- **Edge Function 시간 제한**: AI 매니저에서 100초가 넘는 요청이 546 오류로 끊긴 적이 있다. 2단계 AI 초안에서 주의(설계 문서 6장).
- **`material-usage-suggest` 함수**는 앱 계산 코드를 esbuild 묶음으로 싣는다(`npm run build:functions`).
  `src/utils/usageSuggestion.js`나 그것이 가져오는 파일을 바꾸면 함수도 다시 배포해야 한다.
- **로그인 반복 문제**: 로그인 직후 다시 로그인 화면으로 돌아가면 edge 로그에서 `PGRST303 JWT issued at future`부터 확인한다(2026-11-26 사례, 프로젝트 재시작으로 해결).
- AI 매니저는 2026-11-30에 Gemini에서 Claude Haiku 5.5로 바뀌었다(PR #42, #43). `docs/phase2-handoff.md`의 "Gemini 4" 표기는 그 이전 기록이다.

## 다른 진행 중인 일 (제품 개발과 별개)

- **원료 수불부**: 3단계 모두 병합(설계 `docs/material-ledger-design.md`). 운영에는 아직 기초 재고가 없어서,
  실제 데이터로 하는 확인(확정 표, 로트 배분, 재저장 정정)은 사용자가 전체 원료의 기초 재고를 한날에 입력한 뒤에 한다.
- **백업 테이블 `backup_products_recipe_20261128`**: 사용자가 12월 중·하순쯤 지우기로 함. 지우기 전에 사용자에게 확인한다.

## 새 세션 시작 문장 (예시)

> `docs/rnd-handoff.md`와 `docs/rnd-design.md`(5장, 8장 "PR R4")를 읽고 제품 개발 PR R4(배합표 등록)를 시작하자.
