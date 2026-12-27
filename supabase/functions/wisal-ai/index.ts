import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://muslimsamh8-source.github.io",
  "http://localhost:5173",
]);

const headersFor = (origin: string | null) => ({
  ...(origin && allowedOrigins.has(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
  "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
});

const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...headersFor(req.headers.get("Origin")), "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (origin && !allowedOrigins.has(origin)) {
    return new Response("Forbidden origin.", { status: 403, headers: { "Vary": "Origin" } });
  }
  if (req.method === "OPTIONS") return new Response("ok", { headers: headersFor(origin) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed." }, 405);

  const authorization = req.headers.get("Authorization");
  const bearer = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const hfToken = Deno.env.get("HF_TOKEN");

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json(req, { error: "Wisal AI server configuration is incomplete." }, 503);
  }
  if (!bearer) return json(req, { error: "سجّل الدخول لاستخدام Wisal AI." }, 401);
  if (!hfToken) {
    return json(req, { error: "Wisal AI يحتاج إلى إعداد مفتاح Hugging Face في أسرار Supabase." }, 503);
  }

  try {
    const authClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await authClient.auth.getUser(bearer);
    if (authError || !user) {
      return json(req, { error: "جلسة الدخول غير صالحة. سجّل الدخول مجدداً." }, 401);
    }

    const declaredLength = Number(req.headers.get("Content-Length") || 0);
    if (declaredLength > 64_000) return json(req, { error: "الرسالة أكبر من الحد المسموح." }, 413);
    const rawBody = await req.text();
    if (rawBody.length > 64_000) return json(req, { error: "الرسالة أكبر من الحد المسموح." }, 413);
    let body: any;
    try { body = JSON.parse(rawBody); } catch { return json(req, { error: "صيغة الرسالة غير صحيحة." }, 400); }
    if (!Array.isArray(body?.messages)) return json(req, { error: "صيغة الرسالة غير صحيحة." }, 400);

    const messages = body.messages.slice(-12)
      .filter((item: any) =>
        item && (item.role === "user" || item.role === "assistant") &&
        typeof item.content === "string" && item.content.trim().length > 0
      )
      .map((item: any) => ({ role: item.role, content: item.content.trim().slice(0, 4000) }));

    if (!messages.length || messages[messages.length - 1].role !== "user") {
      return json(req, { error: "اكتب رسالة أولاً." }, 400);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: allowed, error: quotaError } = await admin.rpc("consume_wisal_ai_quota", {
      p_user_id: user.id,
      p_limit: 15,
    });
    if (quotaError) {
      console.error("Wisal AI quota check failed:", quotaError.message);
      return json(req, { error: "تعذر التحقق من حد الاستخدام حالياً." }, 503);
    }
    if (allowed !== true) {
      return json(req, { error: "وصلت إلى حد استخدام Wisal AI لهذا الوقت. حاول بعد قليل." }, 429);
    }

    const response = await fetch("https://router.huggingface.co/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${hfToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "Qwen/Qwen3-14B",
        messages: [
          {
            role: "system",
            content: "You are Wisal AI, the helpful assistant inside the Wisal social app. Reply in the same language as the user, with clear and friendly Arabic when they write Arabic. Be concise, accurate, respectful, and do not claim to perform actions you cannot perform. If unsure, say so."
          },
          ...messages,
        ],
        max_tokens: 700,
        temperature: 0.7,
        stream: false,
      }),
      signal: AbortSignal.timeout(45000),
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      // Log upstream diagnostics without exposing the HF token.
      console.error("Hugging Face upstream response:", response.status, JSON.stringify(result).slice(0, 1200));
      const message = typeof result?.error === "string" ? result.error : "تعذر على Hugging Face معالجة الطلب حالياً.";
      return json(req, { error: message }, response.status === 429 ? 429 : 502);
    }

    const reply = result?.choices?.[0]?.message?.content;
    if (typeof reply !== "string" || !reply.trim()) {
      return json(req, { error: "لم يصل رد صالح من نموذج الذكاء الاصطناعي." }, 502);
    }
    return json(req, { reply: reply.trim() });
  } catch (error) {
    console.error("Wisal AI request failed:", error);
    return json(req, { error: "حدث خطأ غير متوقع أثناء معالجة الطلب." }, 500);
  }
});
