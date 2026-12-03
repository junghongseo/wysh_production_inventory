# Wyshboard

위시(WYSH) 생산·재고 관리 PWA. React 18 + Vite 5 (JSX, TypeScript 없음) + Supabase.
UI 텍스트와 사용자 응대는 한국어로 한다.

## 명령어
- `npm run dev` — 개발 서버 (http://localhost:3000)
- `npm run build` — 프로덕션 빌드 (`dist/`)
- `npm test` — 테스트 전체 실행 (`node --test`: 저장소의 모든 `*.test.js`, 프레임워크 없음). 한 파일만: `node src/utils/파일.test.js`

계산·파싱 로직을 수정하면 위 테스트를 돌리고, 새 동작에는 같은 파일에 테스트 케이스를 추가한다.

## 구조
- `src/App.jsx` — 탭 라우팅(캘린더/재고/배합표/보고서/주문), 모달, PWA 배지
- `src/WyshContext.jsx` — 전역 상태 단일 소스. localStorage 즉시 저장 → Supabase push. Realtime 구독(이벤트는 잠시 모아 1회 동기화) + 주기 동기화(Realtime 연결 시 30초, 끊김·저장 대기 시 10초, 화면 숨김 시 쉼). 동기화는 `utils/syncScheduler.js` 로 한 번에 하나만 실행
- `src/services/outbox.js` — 저장 대기열. 업무 데이터 저장·삭제는 여기를 거쳐 순서대로 전송되고, 네트워크 실패 시 남겨 두었다가 다시 보낸다. 동기화는 대기 중인 항목을 서버 값 위에 덮어 보여 준다 (`utils/outboxQueue.js`)
- `src/services/supabaseService.js` — Supabase CRUD, `storageService.js` — localStorage
- `src/utils/` — 순수 함수 (recipeCalculator, orderParser, stockUtils). UI와 분리 유지
- `src/components/` — 화면별 뷰, `modals/`, `reports/`, `recipes/` 등
- `supabase/functions/ai-manager/` — Claude 기반 AI 매니저 Edge Function (Deno, 비용 때문에 Haiku 5.5 고정). 키는 Secret `ANTHROPIC_API_KEY`
- `*.sql` (루트) — Supabase 마이그레이션. 스키마 변경 시 새 SQL 파일로 추가
- 테마: `src/index.css`, `src/theme-wysh-bw.css` (기본 테마 `wysh-bw`)

## 데이터 규칙 (필수)
- **더미/샘플 데이터 주입 금지**: 하드코딩된 샘플 제품, 계획, 재고 로그, 보고서 등을 코드나 초기화 로직에 넣지 않는다.
- **초기 기본값은 비워둔다**: `DEFAULT_PLANS`, `DEFAULT_INVENTORY`, `DEFAULT_REPORTS`, `DEFAULT_MATERIAL_COSTS` 등은 빈 배열 `[]` 또는 실제 사용자 데이터만 둔다.
- **삭제는 영구적이어야 한다**: 사용자가 삭제한 항목은 로컬 상태, localStorage, Supabase 모두에서 지워진 채로 유지되어야 한다. 시작·새로고침·동기화 때 되살아나면 안 된다.
- 동기화 로직을 수정할 때는 다른 기기의 변경이나 로컬 전용 필드(예: 레시피 메모)가 덮어써지지 않는지 확인한다.

## 진행 중인 작업
- 전체 현황·남은 일·순서 약속: `docs/project-status.md` (새 컴퓨터에서 맨 먼저 읽는다)
- 제품 개발(R&D) 기능: 설계 `docs/rnd-design.md`, 인계·작업 규칙 `docs/rnd-handoff.md` (새 계정·새 컴퓨터에서 시작할 때 먼저 읽는다)
- 라벨 표시 기준 기능: 인계 `docs/label-handoff.md` (설계 질문 진행 중, 근거 자료 `식품등의 표시기준/`)

## 동시 작업 (여러 세션)
여러 세션이 동시에 개발한다. 작업 현황판은 메인 체크아웃(`git worktree list` 첫 줄)의 `.claude/active-work.md` 한 파일이다(git에 올리지 않음, worktree 안의 같은 경로가 아니라 메인 체크아웃의 파일을 읽고 고친다).
- 코드·문서를 고치는 작업은 시작 전에 현황판을 읽는다. 할 일이 다른 작업의 공용 파일·운영 DB 변경·순서 약속과 겹치면 시작하지 말고 사용자에게 먼저 알린다.
- 시작할 때 "진행 중인 작업"에 한 줄(작업, 세션 제목, 브랜치·worktree, 점유할 공용 파일, 운영 DB 변경, 상태)을 추가하고, 공용 파일을 새로 고치게 되면 그 칸을 고친다. PR이 머지되면 그 줄을 지우고 끝난 순서 약속도 정리한다.
- 코드 작업은 반드시 worktree에서 한다. 메인 체크아웃에서 직접 고치지 않는다(대화·조사만 하는 세션은 예외).
- 공용 파일은 현황판 "공용 파일" 목록을 따른다. 다른 작업이 점유 중이면 사용자 확인 없이 고치지 않는다.
- 운영 DB 마이그레이션은 한 번에 하나만 적용한다. 적용 전 현황판의 "운영 DB 마이그레이션"에 적고, 적용이 끝나면 지운다.
- 화면 확인 포트(3002)를 쓰기 시작하면 현황판에 적는다.

## 기타
- `.env`(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)는 커밋하지 않는다.
- 로그인은 Supabase Auth 개인 계정(아이디 → `아이디@wysh.local`). 권한은 `profiles.permissions`, 규칙은 `src/utils/permissions.js`와 SQL `has_permission()`이 같아야 한다. 화면에서는 `useAuth().can('권한키')`로 검사한다.
- 계정 생성·비밀번호 초기화·비활성화는 `supabase/functions/admin-users` Edge Function(관리자만)으로 한다.
- `sample data/`의 엑셀 파일은 주문 파서 확인용 실제 주문 데이터 샘플이다.
- 커밋 메시지는 conventional 스타일 (`feat:`, `fix(scope):` 등).
