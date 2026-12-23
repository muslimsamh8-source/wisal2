import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://muslimsamh8-source.github.io",
  "http://localhost:5173",
]);

const cors = (origin: string | null) => ({
  ...(origin && allowedOrigins.has(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
  "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
});

const json = (origin: string | null, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(origin), "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (origin && !allowedOrigins.has(origin)) return new Response("Forbidden origin.", { status: 403 });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json(origin, { error: "Method not allowed." }, 405);

  const bearer = req.headers.get("Authorization")?.match(/^Bearer\\s+(.+)$/i)?.[1];
  if (!bearer) return json(origin, { error: "Authentication required." }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const sharedSecret = Deno.env.get("TURN_SHARED_SECRET");
  const rawUrls = Deno.env.get("TURN_URLS");
  if (!supabaseUrl || !anonKey) return json(origin, { error: "Supabase configuration is incomplete." }, 503);
  if (!sharedSecret || !rawUrls) return json(origin, { error: "TURN relay is not configured." }, 503);

  let urls: string[];
  try {
    const parsed = JSON.parse(rawUrls);
    if (!Array.isArray(parsed) || !parsed.length || parsed.some((url) => typeof url !== "string" || !/^turns?:/i.test(url))) {
      throw new Error("TURN_URLS must be a JSON array of turn: or turns: URLs.");
    }
    urls = parsed;
  } catch {
    return json(origin, { error: "TURN relay URL configuration is invalid." }, 503);
  }

  try {
    const auth = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error } = await auth.auth.getUser(bearer);
    if (error || !user) return json(origin, { error: "Session is invalid." }, 401);

    const configuredTtl = Number(Deno.env.get("TURN_TTL_SECONDS") || 3600);
    const ttl = Number.isFinite(configuredTtl) ? Math.min(86400, Math.max(600, Math.floor(configuredTtl))) : 3600;
    const expiresAt = Math.floor(Date.now() / 1000) + ttl;
    const username = `${expiresAt}:${user.id}`;
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(sharedSecret),
      { name: "HMAC", hash: "SHA-1" },
      false,
      ["sign"],
    );
    const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(username));
    const credential = btoa(String.fromCharCode(...new Uint8Array(signature)));

    return json(origin, {
      iceServers: [{ urls, username, credential }],
      expiresAt,
    });
  } catch (error) {
    console.error("TURN credential generation failed:", error);
    return json(origin, { error: "Could not create relay credentials." }, 500);
  }
});
