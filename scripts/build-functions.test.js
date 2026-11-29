// Edge Function 번들이 src/utils 원본과 같은지 검사한다 (계산 로직이 둘로 갈라지지 않게).
import { readFileSync, existsSync } from 'node:fs';
import { BUNDLES, buildBundle } from './build-functions.mjs';

let failed = 0;
for (const b of BUNDLES) {
  const path = new URL(`../${b.out}`, import.meta.url);
  const committed = existsSync(path) ? readFileSync(path, 'utf8').replace(/\r\n/g, '\n') : null;
  const fresh = await buildBundle(b);
  if (committed === fresh) {
    console.log(`  ✅ ${b.out} 최신`);
  } else {
    failed++;
    console.error(`  ❌ ${b.out} 가 ${b.entry} 와 다릅니다. npm run build:functions 로 다시 만드세요. (원본을 안 고쳤다면 esbuild 버전이 package.json 고정값과 같은지 확인)`);
  }
}
if (failed > 0) process.exit(1);
