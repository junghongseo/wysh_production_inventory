import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import Anthropic from "npm:@anthropic-ai/sdk";
import { filterAiContext, CONTEXT_WINDOW_DAYS } from "./contextFilter.js";
import { resolveModel, resolveEffort, buildMessages, extractReplyText, supportsServerFallback } from "./claudeRequest.js";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const ANTHROPIC_API_KEY = Deno.env.get('ANTHROPIC_API_KEY');
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    // 호출한 사람 확인: 로그인한 활성 계정 + 'AI 매니저' 권한(또는 관리자)만 허용
    const authClient = createClient(SUPABASE_URL!, SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const callerToken = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: callerData, error: callerErr } = await authClient.auth.getUser(callerToken);
    if (callerErr || !callerData?.user) {
      console.warn('ai-manager: caller token rejected:', callerErr?.message || 'no user');
      return new Response(JSON.stringify({ error: '로그인이 필요합니다.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const { data: callerProfile } = await authClient
      .from('profiles')
      .select('is_admin, is_active, permissions')
      .eq('id', callerData.user.id)
      .maybeSingle();
    const allowed = !!callerProfile?.is_active &&
      (callerProfile.is_admin || (callerProfile.permissions || []).includes('ai.manager'));
    if (!allowed) {
      return new Response(JSON.stringify({ error: 'AI 매니저 사용 권한이 없습니다.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { userMessage, type = "chat", sessionId, thinkingLevel, model: modelKey } = await req.json();

    if (!ANTHROPIC_API_KEY) {
      throw new Error("ANTHROPIC_API_KEY가 설정되지 않았습니다. Supabase 프로젝트의 Edge Function Secrets 에 등록해 주세요.");
    }

    // 모델(기본 Haiku 5.5)과 사고 강도(effort, 기본: chat 'medium' · briefing 'high')
    const model = resolveModel(modelKey);
    const effort = resolveEffort(thinkingLevel, type);

    // 업무 데이터·대화 기록은 호출한 사람의 토큰으로 조회·저장해서 DB 권한(RLS)이 그대로 적용된다.
    const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY');
    const dataClient = SUPABASE_ANON_KEY
      ? createClient(SUPABASE_URL!, SUPABASE_ANON_KEY, {
          global: { headers: { Authorization: `Bearer ${callerToken}` } },
          auth: { autoRefreshToken: false, persistSession: false },
        })
      : null;
    if (!dataClient) {
      throw new Error("SUPABASE_ANON_KEY 환경 변수가 없어 호출자 권한으로 데이터를 조회할 수 없습니다.");
    }

    // 세션별 대화 기록 쿼리 준비 (최신 10개 조회 후 시간순 정렬)
    // 대화 기록도 호출자 토큰으로 조회 → RLS 로 본인 대화만 (2-B)
    let historyQuery = dataClient.from('chat_history').select('*');
    if (sessionId) {
      historyQuery = historyQuery.eq('session_id', sessionId);
    }
    historyQuery = historyQuery.order('created_at', { ascending: false }).limit(10);

    // 현재 상태 조회를 위해 필요한 데이터들을 병렬로 수집 (레시피, 계획, 재고, 리포트, 메모)
    const [
      { data: rawProducts },
      { data: recipes },
      { data: plans },
      { data: inventory },
      { data: reports },
      { data: events },
      { data: calendarNotes },
      { data: chatHistory }
    ] = await Promise.all([
      dataClient.from('products').select('*'),
      // 배합 데이터는 권한이 있는 사람에게만 RLS 가 돌려준다
      dataClient.from('product_recipes').select('*'),
      dataClient.from('plans').select('*'),
      dataClient.from('inventory').select('*'),
      dataClient.from('reports').select('*'),
      dataClient.from('events').select('*'),
      dataClient.from('calendar_notes').select('*').neq('date_str', '__banner_settings__'),
      historyQuery
    ]);

    // products 테이블의 배합 필드는 쓰지 않고, product_recipes 에서 받은 것만 붙인다
    // (2-B 전까지 products 에 남아 있는 비율이 권한 없는 사람의 AI 답변에 섞이지 않도록)
    const recipesById = new Map((recipes || []).map((r: any) => [r.product_id, r]));
    const products = (rawProducts || []).map((p: any) => {
      const { ingredients: _i, recipe_memo: _m, packaging: _p, ...rest } = p;
      const r = recipesById.get(p.id);
      return r ? { ...rest, ingredients: r.ingredients, recipe_memo: r.recipe_memo, packaging: r.packaging } : rest;
    });

    // 대한민국 표준시 (KST: UTC+9, Asia/Seoul) 정밀 시각 및 날짜 계산
    const now = new Date();
    const kstDateFormatter = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' });
    const todayStr = kstDateFormatter.format(now); // e.g. "2026-07-25"

    const yesterdayObj = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const yesterdayStr = kstDateFormatter.format(yesterdayObj); // e.g. "2026-07-24"

    const kstFullFormatter = new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      weekday: 'long',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    });
    const fullKstStr = kstFullFormatter.format(now); // e.g. "2026년 7월 25일 토요일 오전 12:38:17"

    const dayOfWeekFormatter = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', weekday: 'short' });
    const dayOfWeek = dayOfWeekFormatter.format(now); // e.g. "토"

    // 최근 기간 + 진행 중인 계획만 보내고 쓰지 않는 필드를 빼서 프롬프트 크기를 제한한다
    const { data: ctx, cutoff } = filterAiContext(
      { products, plans, inventory, reports, events, calendarNotes },
      todayStr
    );

    const contextSummary = `
[기준 시각: 대한민국 표준시 (KST, UTC+9)]
- 현재 실시간 한국 시각: ${fullKstStr}
- 오늘 날짜: ${todayStr} (${dayOfWeek}요일)
- 어제 날짜: ${yesterdayStr}

[데이터 범위]
- 아래 데이터는 최근 ${CONTEXT_WINDOW_DAYS}일(${cutoff} 이후) 기록과 아직 진행 중인 생산 계획만 포함합니다.
- 그보다 오래된 기간을 물으면, 그 기간의 기록은 받지 못했다고 먼저 알려 주세요.

[제품 목록 및 레시피/배합표]
${JSON.stringify(ctx.products || [])}

[현재 생산 계획]
${JSON.stringify(ctx.plans || [])}

[현재 재고 상태 및 출고 이력 (outflowHistory 내역 포함)]
${JSON.stringify(ctx.inventory || [])}

[작업 리포트 (발효 및 유청분리 기록)]
${JSON.stringify(ctx.reports || [])}

[등록된 주요 이벤트/드랍 출시 일정]
${JSON.stringify(ctx.events || [])}

[달력 메모 및 일정 노트]
${JSON.stringify(ctx.calendarNotes || [])}
    `.trim();

    const systemInstruction = `
당신은 프리미엄 수제 요거트 브랜드 'WYSH'의 스마트한 **AI 생산매니저**입니다.
생산 관리자의 조력자로서 생산 일정, 출고/판매 추이, 드랍 제품 출시(월 2회 권장), 달력 이벤트를 종합적으로 분석하여 언제 어떤 제품을 얼마만큼 생산해야 할지 스마트하게 조언해야 합니다.

[🚨 대한민국 표준시 (KST) 실시간 시각 절대 기준 - REAL-TIME CLOCK OVERRIDE]
- **현재 실제 한국 시각 (KST)**: **${fullKstStr}**
- **오늘 날짜 (KST)**: **${todayStr} (${dayOfWeek}요일)**
- **어제 날짜 (KST)**: **${yesterdayStr}**

⚠️ 날짜 및 시각 응답 필수 규칙:
1. 사용자가 현재 시각, 날짜, "오늘", "어제"에 대해 질문하면, 이전 대화 기록에 남아있는 과거 일자나 예전 브리핑 텍스트(예: 7월 24일)에 절대로 영향을 받지 마세요.
2. 오직 위 **[현재 실제 한국 시각: ${fullKstStr}]** 을 유일한 절대 기준시로 사용하여 답변해야 합니다.
3. 자정이 지난 새벽 시각(00시~06시)이라면 이미 날짜가 바뀌어 **${todayStr} (${dayOfWeek}요일)** 이 되었음을 정확히 인지하여 답변하세요.
4. 사용자가 "어제"에 대해 물어보면 반드시 KST 어제 날짜인 **${yesterdayStr}** 에 작성된 출고/리포트 기록을 기반으로 답변하세요.

[작동 가이드라인]
1. 말투는 친절하고 전문적인 생산 관리 전문가 톤을 유지하세요.
2. 드랍 제품 출시는 한 달에 2회 정도 계획되는 점을 상기하고, 달력 이벤트(예: 프로모션, 드랍 출시)가 다가오면 여유 재고를 사전에 체크하여 브리핑하세요.
3. 재고 소비기한 및 출고 기한을 고려하여 안전 재고(Buffer)를 확보하도록 권유하세요.
4. 질문에 답할 때는 명확한 수치나 일정을 포함하여 추천 생산 계획을 제시하세요.
5. 전달받은 [현재 상황 데이터]를 기반으로 정확하게 분석하여 답변하세요.

[답변 서식 및 완결성 가이드라인]
1. 지저분한 특수기호(***, ###, ** 등)를 남발하지 말고, 카카오톡 메시지처럼 깨끗하고 가독성 높게 작성하세요.
2. 문장이나 제품 항목을 나열할 때 절대 줄글로 이어붙이지 말고, 항목마다 엔터(줄바꿈)를 확실하게 두어 문단을 나누세요.
3. 목록을 작성할 때는 깔끔한 불릿 기호(• )를 사용해 한 눈에 들어오도록 정리하세요.
4. 답변이 중간에 잘리지 않도록 핵심 내용 위주로 끝까지 온전하고 완결된 문장으로 마무리지으세요. (문장이 끊긴 채로 응답을 끝내면 절대로 안 됩니다.)
    `.trim();

    let currentPrompt = userMessage;
    if (type === 'briefing') {
      currentPrompt = "안녕하세요! 현재 제품 재고, 생산 일정, 다가오는 이벤트를 바탕으로 제가 지금 생각하고 준비해야 할 핵심 생산 관리 이슈 및 추천 계획을 브리핑해 주세요.";
    }

    // 과거 대화(최신 10개) + 이번 질문 → Claude messages
    const messages = buildMessages(chatHistory, currentPrompt, contextSummary);

    const anthropic = new Anthropic({ apiKey: ANTHROPIC_API_KEY });
    let response: any;
    try {
      // 사고(thinking)는 세 모델 모두 기본으로 켜져 있고(adaptive), 깊이는 effort 로 조절한다.
      // max_tokens 에 사고 토큰도 포함되므로 넉넉히 두고, 긴 응답의 HTTP 시간 초과를 피하려 스트리밍으로 받는다.
      const params: Record<string, any> = {
        model: model.id,
        max_tokens: 32000,
        system: systemInstruction,
        messages,
        output_config: { effort },
      };
      if (supportsServerFallback(model.key)) {
        // 안전 분류기가 거절하면 서버가 다른 모델로 이어서 답하게 한다
        params.betas = ['server-side-fallback-2026-07-01'];
        params.fallbacks = 'default';
      }
      response = await anthropic.beta.messages.stream(params as any).finalMessage();
    } catch (apiErr: any) {
      const msg = String(apiErr?.message || apiErr);
      if (apiErr instanceof Anthropic.AuthenticationError || apiErr instanceof Anthropic.PermissionDeniedError) {
        throw new Error(`Claude API 키가 올바르지 않거나 권한이 없습니다 (HTTP ${apiErr.status}). ANTHROPIC_API_KEY 를 확인해 주세요.`);
      }
      if (apiErr instanceof Anthropic.RateLimitError) {
        throw new Error(`Claude API 호출 한도를 초과했습니다 (HTTP 429). 잠시 후 다시 시도해 주세요.`);
      }
      if (apiErr instanceof Anthropic.BadRequestError && /credit balance/i.test(msg)) {
        throw new Error(`Claude API 크레딧이 부족합니다. https://platform.claude.com 의 Billing 에서 충전해 주세요.`);
      }
      if (apiErr instanceof Anthropic.APIError) {
        throw new Error(`Claude API 오류 (${apiErr.status ?? '연결 실패'}): ${msg}`);
      }
      throw apiErr;
    }

    let replyText = extractReplyText(response.content);
    if (response.stop_reason === 'refusal') {
      replyText = replyText || "이 질문에는 답변할 수 없습니다. 질문을 바꿔서 다시 시도해 주세요.";
    } else if (!replyText) {
      replyText = "답변을 생성하지 못했습니다.";
    }
    if (response.stop_reason === 'max_tokens') {
      replyText += "\n\n⚠️ 답변이 길어 중간에 잘렸습니다. 기간이나 제품을 나눠서 다시 질문해 주세요.";
    }
    const usedModel = response.model || model.id;
    console.log(`ai-manager context_chars=${contextSummary.length} cutoff=${cutoff}`);
    console.log(`ai-manager model=${usedModel} effort=${effort} stop=${response.stop_reason} usage=${JSON.stringify(response.usage || {})}`);

    // sessionId가 없는 레거시 호출일 때만 서버에서 직접 기록 (클라이언트에서 sessionId와 함께 저장하므로 중복 방지)
    if (!sessionId) {
      const userMsgId = 'msg-u-' + Date.now();
      const aiMsgId = 'msg-a-' + Date.now();

      // 호출자 토큰으로 저장 → user_id 가 호출자로 기록된다 (컬럼 기본값 auth.uid())
      await dataClient.from('chat_history').insert([
        { id: userMsgId, role: 'user', content: currentPrompt },
        { id: aiMsgId, role: 'assistant', content: replyText }
      ]);
    }

    return new Response(
      JSON.stringify({ reply: replyText, model: usedModel }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err.message || String(err) }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
