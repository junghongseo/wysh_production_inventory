// 원료 사용 제안값 Edge Function (원료 수불부 2단계, 설계 문서 7장)
// 배합 보기 권한이 없는 수불부 권한자도 사용량을 확정할 수 있게, 서버가 배합으로 원료별 합계만 계산해 돌려준다.
//
// 요청: POST { source: 'fermentation', planId, reportId }
// 응답: { lines: [{ materialId, name, unit, suggested }], skipped: { unlinked, excluded, countUnit } }
//       비율·레시피 메모·부자재 구성·단가는 응답에 넣지 않는다.
//
// 권한과 읽는 범위
// - 호출자 토큰으로 has_permission('menu.ledger') 를 확인한다.
// - 계획·리포트·제품·원료 목록(material_catalog)은 호출자 토큰으로 읽는다(그 사람이 볼 수 있는 것만).
// - 서비스 키로는 product_recipes 의 product_id, ingredients 만 읽는다.
// - 계획 내용은 클라이언트에서 받지 않는다(꾸민 계획으로 비율을 알아내지 못하게). 요청은 DB 에 있는 계획과
//   그 계획의 발효 리포트로만 한다. 리포트 권한이 있으면 어느 계획에든 리포트를 쓸 수 있으므로, 이 검사는
//   "있는 계획만"으로 좁힐 뿐 실제로 생산한 계획만으로 막지는 못한다(설계 문서 7장).
//
// 계산 코드는 앱(src/utils)과 같은 코드를 번들한 usageSuggestion.bundle.js 를 쓴다(npm run build:functions).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import { suggestUsageFromRows, SERVER_SUGGEST_SOURCES } from "./usageSuggestion.bundle.js";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// 출처별 리포트 종류 (병입은 PR F 에서 추가)
const REPORT_TYPE_OF: Record<string, string> = { fermentation: 'fermentation' };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') return json({ error: 'POST 만 지원합니다.' }, 405);

  try {
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
    const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
    const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const authHeader = req.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '');
    if (!token) return json({ error: '로그인이 필요합니다.' }, 401);

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    // 호출자 권한으로 읽는 클라이언트 (RLS 가 그대로 적용된다)
    const asCaller = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: userData, error: userErr } = await admin.auth.getUser(token);
    if (userErr || !userData?.user) return json({ error: '로그인이 필요합니다.' }, 401);

    const { data: allowed, error: permErr } = await asCaller.rpc('has_permission', { p: 'menu.ledger' });
    if (permErr) return json({ error: `권한 확인 실패: ${permErr.message}` }, 500);
    if (allowed !== true) return json({ error: '원료 수불부 권한이 필요합니다.', code: 'forbidden' }, 403);

    const body = await req.json().catch(() => ({}));
    const source = String(body?.source || '');
    const planId = String(body?.planId || '');
    const reportId = String(body?.reportId || '');
    if (!SERVER_SUGGEST_SOURCES.includes(source)) return json({ error: `지원하지 않는 출처입니다: ${source}` }, 400);
    if (!planId || !reportId) return json({ error: 'planId 와 reportId 가 필요합니다.' }, 400);

    // 그 계획의 리포트가 실제로 있어야 계산한다 (방금 제출한 리포트가 아직 저장 중이면 404 → 앱이 잠시 뒤 다시 묻는다)
    const { data: report, error: reportErr } = await asCaller
      .from('reports').select('id, plan_id, type').eq('id', reportId).maybeSingle();
    if (reportErr) return json({ error: `리포트를 읽지 못했습니다: ${reportErr.message}` }, 500);
    if (!report) return json({ error: '리포트가 아직 서버에 없습니다.', code: 'report_not_found' }, 404);
    if (report.plan_id !== planId || report.type !== REPORT_TYPE_OF[source]) {
      return json({ error: '리포트와 생산계획이 맞지 않습니다.', code: 'report_mismatch' }, 400);
    }

    const [planRes, productsRes, catalogRes, recipesRes] = await Promise.all([
      asCaller.from('plans').select('*').eq('id', planId).maybeSingle(),
      asCaller.from('products').select('*'),
      asCaller.rpc('material_catalog'),
      admin.from('product_recipes').select('product_id, ingredients'),
    ]);
    const firstErr = planRes.error || productsRes.error || catalogRes.error || recipesRes.error;
    if (firstErr) return json({ error: `데이터를 읽지 못했습니다: ${firstErr.message}` }, 500);
    if (!planRes.data) return json({ error: '생산계획을 찾지 못했습니다.', code: 'plan_not_found' }, 404);

    const result = suggestUsageFromRows({
      source,
      planRow: planRes.data,
      productRows: productsRes.data || [],
      recipeRows: recipesRes.data || [],
      catalogRows: catalogRes.data || [],
    });
    // 반제품 계획이거나 계획의 제품·배합을 찾지 못함 — "관리 원료 없음"과 구분해 알린다
    if (!result) return json({ error: '이 계획은 발효 원료 사용량을 계산할 수 없습니다.', code: 'not_computable' }, 422);
    return json(result);
  } catch (e) {
    return json({ error: `제안값 계산 실패: ${(e as Error)?.message || e}` }, 500);
  }
});
