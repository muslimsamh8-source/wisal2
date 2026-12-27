import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const clean = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim();
const words = (value: string) => new Set((value.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []).filter(w => !["the","and","for","with","this","that","من","في","على","الى","إلى","عن","مع","هذا","هذه","هو","هي"].includes(w)));
const overlap = (a: string, b: string) => {
  const left = words(a), right = words(b);
  if (!left.size || !right.size) return 0;
  let common = 0;
  for (const word of left) if (right.has(word)) common++;
  return common / Math.sqrt(left.size * right.size);
};
const cosine = (a: number[], b: number[]) => {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length) return 0;
  let dot = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0;
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey) return json({ error: "Server configuration is incomplete" }, 500);

  const supabase = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authorization } } });
  const { data: authData, error: authError } = await supabase.auth.getUser();
  const user = authData?.user;
  if (authError || !user) return json({ error: "Invalid session" }, 401);

  try {
    const uid = user.id;
    const [profileResult, ownPostsResult, likedResult, commentsResult, followsResult, postsResult, peopleResult, communitiesResult, membershipsResult] = await Promise.all([
      supabase.from("profiles").select("bio,username,display_name").eq("id", uid).maybeSingle(),
      supabase.from("posts").select("content").eq("user_id", uid).order("created_at", { ascending: false }).limit(8),
      supabase.from("likes").select("post_id,posts(content)").eq("user_id", uid).order("created_at", { ascending: false }).limit(18),
      supabase.from("comments").select("content").eq("user_id", uid).order("created_at", { ascending: false }).limit(12),
      supabase.from("follows").select("following_id").eq("follower_id", uid),
      supabase.from("posts").select("id,user_id,content,media_url,media_type,created_at,profiles!posts_user_id_fkey(username,display_name,avatar_url),likes(user_id),comments(id)").neq("user_id", uid).order("created_at", { ascending: false }).limit(35),
      supabase.from("profiles").select("id,username,display_name,bio,avatar_url").neq("id", uid).order("created_at", { ascending: false }).limit(45),
      supabase.from("communities").select("id,slug,name,description,interest_keywords").order("name"),
      supabase.from("community_members").select("community_id").eq("user_id", uid),
    ]);

    const failures = [profileResult, ownPostsResult, likedResult, commentsResult, followsResult, postsResult, peopleResult, communitiesResult, membershipsResult].filter(x => x.error);
    if (failures.length) throw new Error(failures[0].error.message);

    const profile = profileResult.data;
    const ownPosts = ownPostsResult.data || [];
    const liked = likedResult.data || [];
    const comments = commentsResult.data || [];
    const followedIds = new Set((followsResult.data || []).map(x => x.following_id));
    const posts = postsResult.data || [];
    const people = (peopleResult.data || []).filter(p => !followedIds.has(p.id));
    const communities = communitiesResult.data || [];
    const joinedIds = new Set((membershipsResult.data || []).map(x => x.community_id));

    const interestText = [
      clean(profile?.bio),
      ...ownPosts.map(x => clean(x.content)),
      ...liked.map(x => clean(x.posts?.content)),
      ...comments.map(x => clean(x.content)),
    ].filter(Boolean).join("\n").slice(0, 7000);

    const candidates = [
      ...posts.map(item => ({ type: "post", item, text: clean(item.content) + " " + clean(item.profiles?.display_name) })),
      ...people.map(item => ({ type: "person", item, text: [item.display_name, item.username, item.bio].map(clean).join(" ") })),
      ...communities.filter(item => !joinedIds.has(item.id)).map(item => ({ type: "community", item, text: [item.name, item.description, ...(item.interest_keywords || [])].map(clean).join(" ") })),
    ];
    const hfToken = Deno.env.get("HF_TOKEN");
    let vectors: number[][] | null = null;
    let recommendationSource = "keyword-fallback";

    if (Deno.env.get("HF_RECOMMENDATIONS_ENABLED") === "true" && hfToken && interestText && candidates.length) {
      try {
        const inputs = [
          "Instruct: Recommend social posts, people, and communities that match the user's interests and activity.\nQuery: " + interestText,
          ...candidates.map(x => "passage: " + x.text.slice(0, 900)),
        ];
        const response = await fetch("https://router.huggingface.co/v1/embeddings", {
          method: "POST",
          headers: { Authorization: "Bearer " + hfToken, "Content-Type": "application/json" },
          body: JSON.stringify({ model: "intfloat/multilingual-e5-large-instruct", input: inputs }),
          signal: AbortSignal.timeout(25000),
        });
        if (!response.ok) throw new Error("Hugging Face embeddings returned " + response.status);
        const payload = await response.json();
        const rows = Array.isArray(payload?.data) ? payload.data : [];
        if (rows.length === inputs.length && rows.every((row: any) => Array.isArray(row.embedding))) {
          vectors = rows.map((row: any) => row.embedding);
          recommendationSource = "huggingface";
        }
      } catch (error) {
        console.warn("Wisal recommendations embedding fallback:", error instanceof Error ? error.message : "unknown");
      }
    }

    const queryWords = interestText || clean(profile?.username) || "community interests";
    const ranked = candidates.map((candidate, index) => {
      const semantic = vectors ? cosine(vectors[0], vectors[index + 1]) : overlap(queryWords, candidate.text);
      const popularity = candidate.type === "post"
        ? Math.min(0.08, ((candidate.item.likes?.length || 0) + (candidate.item.comments?.length || 0)) * 0.008)
        : 0;
      const recency = candidate.type === "post"
        ? Math.max(0, 0.06 * (1 - (Date.now() - new Date(candidate.item.created_at).getTime()) / (1000 * 60 * 60 * 24 * 14)))
        : 0;
      return { ...candidate, score: semantic + popularity + recency };
    }).sort((a, b) => b.score - a.score);

    return json({
      source: recommendationSource,
      hasInterestHistory: Boolean(interestText),
      posts: ranked.filter(x => x.type === "post").slice(0, 5).map(x => ({ ...x.item, score: Number(x.score.toFixed(4)), reason: interestText ? "Matches topics in your activity" : "Recent community post" })),
      people: ranked.filter(x => x.type === "person").slice(0, 5).map(x => ({ ...x.item, followed: false, score: Number(x.score.toFixed(4)), reason: interestText ? "Profile matches your interests" : "Discover a Wisal member" })),
      communities: ranked.filter(x => x.type === "community").slice(0, 5).map(x => ({ ...x.item, joined: false, score: Number(x.score.toFixed(4)), reason: interestText ? "Community matches your interests" : "Explore this community" })),
    });
  } catch (error) {
    console.error("Wisal recommendations failed:", error instanceof Error ? error.message : "unknown");
    return json({ error: "Could not build recommendations right now. Please try again." }, 500);
  }
});