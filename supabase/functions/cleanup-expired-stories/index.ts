import { createClient } from "npm:@supabase/supabase-js@2";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

function storyObjectPath(value: string): string | null {
  const marker = "/storage/v1/object/public/stories/";
  if (!value.startsWith("http")) return value;
  const index = value.indexOf(marker);
  if (index < 0) return null;
  const encodedPath = value.slice(index + marker.length).split("?")[0];
  try { return decodeURIComponent(encodedPath); } catch { return encodedPath; }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const bearer = req.headers.get("Authorization")?.match(/^Bearer\\s+(.+)$/i)?.[1];
  if (!serviceRoleKey || !supabaseUrl || bearer !== serviceRoleKey) {
    return json({ error: "Unauthorized." }, 401);
  }

  try {
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const now = new Date().toISOString();
    const { data: expired, error: queryError } = await admin
      .from("stories")
      .select("id,media_url")
      .lte("expires_at", now)
      .order("expires_at", { ascending: true })
      .limit(100);
    if (queryError) {
      console.error("Expired story lookup failed:", queryError.message);
      return json({ error: "Could not find expired stories." }, 500);
    }
    if (!expired?.length) return json({ deleted: 0, remainingBatch: false });

    const paths = expired.map((story) => storyObjectPath(story.media_url))
      .filter((path): path is string => typeof path === "string" && path.length > 0);
    if (paths.length !== expired.length) {
      return json({ error: "Some expired stories have unrecognized media URLs; cleanup stopped safely." }, 409);
    }

    const { error: storageError } = await admin.storage.from("stories").remove(paths);
    if (storageError) {
      console.error("Expired story media deletion failed:", storageError.message);
      return json({ error: "Could not delete expired story media." }, 502);
    }

    const ids = expired.map((story) => story.id);
    const { error: deleteError } = await admin.from("stories").delete().in("id", ids);
    if (deleteError) {
      console.error("Expired story row deletion failed:", deleteError.message);
      return json({ error: "Media was deleted, but expired story records still need cleanup." }, 500);
    }

    return json({ deleted: ids.length, remainingBatch: ids.length === 100 });
  } catch (error) {
    console.error("Story cleanup failed:", error);
    return json({ error: "Unexpected story cleanup failure." }, 500);
  }
});
