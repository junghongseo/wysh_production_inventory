// 원료 사용 제안값 Edge Function (원료 수불부 2단계, 설계 문서 7장)
// 배합 보기 권한이 없는 수불부 권한자도 사용량을 확정할 수 있게, 서버가 배합으로 원료별 합계만 계산해 돌려준다.
//
// 요청: POST { source: 'fermentation' | 'bottling', planId, reportId } 또는 { source: 'semi', planId }
// 응답: { lines: [{ materialId, name, unit, suggested }], skipped: { unlinked, excluded, countUnit, otherUnit, unconfigured } }
//       비율·레시피 메모·부자재 구성·단가는 응답에 넣지 않는다.
//
// 권한과 읽는 범위
// - 호출자 토큰으로 has_permission('menu.ledger') 를 확인한다.
// - 계획·리포트·제품·원료 목록(material_catalog)은 호출자 토큰으로 읽는다(그 사람이 볼 수 있는 것만).
// - 서비스 키로는 product_recipes 의 product_id 와 출처에 필요한 열 하나만 읽는다
//   (발효·반제품: ingredients, 병입: packaging. RECIPE_COLUMNS_OF_SOURCE). 레시피 메모는 읽지 않는다.
// - 계획·리포트 내용은 클라이언트에서 받지 않는다(꾸민 계획·병입 수량으로 비율을 알아내지 못하게).
//   발효·병입은 DB 에 있는 계획과 그 계획의 같은 종류 리포트로만 한다. 반제품은 리포트가 없으므로
//   DB 에 있는 반제품 계획이고 생산 시작일이 오늘(한국 시간)이거나 지났을 때만 한다(semiPlanReady).
//   리포트·계획 권한이 있으면 리포트나 계획을 만들 수 있으므로, 이 검사는 "있는 계획만"으로 좁힐 뿐
//   실제로 생산한 계획만으로 막지는 못한다(설계 문서 7장).
//
// 계산 코드는 앱(src/utils)과 같은 코드를 번들한 usageSuggestion.bundle.js 를 쓴다(npm run build:functions).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import {
  suggestUsageFromRows, SERVER_SUGGEST_SOURCES, REPORT_TYPE_OF_SOURCE, RECIPE_COLUMNS_OF_SOURCE, kstDateString, semiPlanReady,
} from "./usageSuggestion.bundle.js";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const NOT_COMPUTABLE_MESSAGES: Record<string, string> = {
  fermentation: '이 계획은 발효 원료 사용량을 계산할 수 없습니다.',
  bottling: '이 계획은 병입 부자재 사용량을 계산할 수 없습니다.',
  semi: '이 계획은 반제품 원료 사용량을 계산할 수 없습니다.',
};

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
    const reportType: string | null = REPORT_TYPE_OF_SOURCE[source];
    if (!planId || (reportType && !reportId)) {
      return json({ error: reportType ? 'planId 와 reportId 가 필요합니다.' : 'planId 가 필요합니다.' }, 400);
    }

    // 발효·병입: 그 계획의 같은 종류 리포트가 실제로 있어야 계산한다
    // (방금 제출한 리포트가 아직 저장 중이면 404 → 앱이 잠시 뒤 다시 묻는다). 병입 수량은 이 리포트에서 읽는다.
    let report: Record<string, unknown> | null = null;
    if (reportType) {
      const { data, error: reportErr } = await asCaller
        .from('reports').select('id, plan_id, type, details').eq('id', reportId).maybeSingle();
      if (reportErr) return json({ error: `리포트를 읽지 못했습니다: ${reportErr.message}` }, 500);
      if (!data) return json({ error: '리포트가 아직 서버에 없습니다.', code: 'report_not_found' }, 404);
      if (data.plan_id !== planId || data.type !== reportType) {
        return json({ error: '리포트와 생산계획이 맞지 않습니다.', code: 'report_mismatch' }, 400);
      }
      report = data;
    }

    const [planRes, productsRes, catalogRes, recipesRes] = await Promise.all([
      asCaller.from('plans').select('*').eq('id', planId).maybeSingle(),
      asCaller.from('products').select('*'),
      asCaller.rpc('material_catalog'),
      admin.from('product_recipes').select(RECIPE_COLUMNS_OF_SOURCE[source]),
    ]);
    const firstErr = planRes.error || productsRes.error || catalogRes.error || recipesRes.error;
    if (firstErr) return json({ error: `데이터를 읽지 못했습니다: ${firstErr.message}` }, 500);
    if (!planRes.data) return json({ error: '생산계획을 찾지 못했습니다.', code: 'plan_not_found' }, 404);

    // 반제품: 리포트 대신 "반제품 계획 + 생산 시작일이 지남"으로 좁힌다
    if (source === 'semi') {
      if (planRes.data.plan_type !== 'sub_ingredient') {
        return json({ error: NOT_COMPUTABLE_MESSAGES.semi, code: 'not_computable' }, 422);
      }
      if (!semiPlanReady(planRes.data, kstDateString())) {
        return json({ error: '생산 시작일 전인 반제품 계획은 아직 확정할 수 없습니다.', code: 'not_started' }, 409);
      }
    }

    const result = suggestUsageFromRows({
      source,
      planRow: planRes.data,
      reportRow: report,
      productRows: productsRes.data || [],
      recipeRows: recipesRes.data || [],
      catalogRows: catalogRes.data || [],
    });
    // 출처와 계획 종류가 맞지 않거나 제품·배합을 찾지 못함 — "관리 원료 없음"과 구분해 알린다
    if (!result) return json({ error: NOT_COMPUTABLE_MESSAGES[source], code: 'not_computable' }, 422);
    return json(result);
  } catch (e) {
    return json({ error: `제안값 계산 실패: ${(e as Error)?.message || e}` }, 500);
  }
});
