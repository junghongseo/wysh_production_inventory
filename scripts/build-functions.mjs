// Edge Function 에 앱의 순수 계산 코드를 넣는 번들 만들기.
// 계산 로직은 src/utils 한 곳에만 두고, 함수 폴더에는 esbuild 로 묶은 결과(자동 생성 파일)만 둔다.
// Supabase 배포는 함수 폴더 안의 파일만 확실히 묶으므로 src/ 를 직접 import 하지 않는다.
//   npm run build:functions   — 번들 다시 만들기
//   npm test                  — scripts/build-functions.test.js 가 커밋된 번들이 최신인지 검사
import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

export const BUNDLES = [
  {
    entry: 'src/utils/usageSuggestion.js',
    out: 'supabase/functions/material-usage-suggest/usageSuggestion.bundle.js'
  }
];

const HEADER = (entry) =>
  `// 자동 생성 파일 — 고치지 마세요. 원본: ${entry}\n// 다시 만들기: npm run build:functions\n`;

/** 번들 내용(문자열)을 만든다. 줄바꿈은 LF. */
export const buildBundle = async ({ entry }) => {
  const result = await build({
    absWorkingDir: root,
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2020',
    write: false,
    legalComments: 'none',
    charset: 'utf8',
    logLevel: 'silent'
  });
  return HEADER(entry) + result.outputFiles[0].text.replace(/\r\n/g, '\n');
};

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  for (const b of BUNDLES) {
    writeFileSync(new URL(`../${b.out}`, import.meta.url), await buildBundle(b));
    console.log(`built ${b.out}`);
  }
}
