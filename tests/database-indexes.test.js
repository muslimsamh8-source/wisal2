import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(
  new URL('../supabase/migrations/20261223204500_add_missing_foreign_key_indexes.sql', import.meta.url),
  'utf8'
);
const workflow = readFileSync(
  new URL('../.github/workflows/build.yml', import.meta.url),
  'utf8'
);

test('foreign-key lookup indexes are declared idempotently', () => {
  assert.match(migration, /CREATE INDEX IF NOT EXISTS saved_posts_post_id_idx\s+ON public\.saved_posts\s*\(post_id\)/i);
  assert.match(migration, /CREATE INDEX IF NOT EXISTS stories_user_id_idx\s+ON public\.stories\s*\(user_id\)/i);
});

test('pull requests run CI without deploying production', () => {
  assert.match(workflow, /pull_request:\s*\n/);
  assert.match(workflow, /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/);
  assert.match(workflow, /Upload Pages artifact\s*\n\s*if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/);
});

const storyAndAiMigration = readFileSync(
  new URL('../supabase/migrations/20261223211000_secure_story_storage_and_ai_quota.sql', import.meta.url),
  'utf8'
);
const wisalAi = readFileSync(
  new URL('../supabase/functions/wisal-ai/index.ts', import.meta.url),
  'utf8'
);

test('story storage is private and only active story objects can be signed', () => {
  assert.match(storyAndAiMigration, /update storage\.buckets\s+set public = false\s+where id = 'stories'/i);
  assert.match(storyAndAiMigration, /drop policy if exists "Public can view story media"/i);
  assert.match(storyAndAiMigration, /s\.media_url = storage\.objects\.name\s+and s\.expires_at > now\(\)/i);
  assert.ok(storyAndAiMigration.includes("substring(media_url from '/storage/v1/object/public/stories/([^?]+)'"));
});

test('Wisal AI verifies a real user and enforces a server-only quota', () => {
  assert.match(wisalAi, /auth\.getUser\(bearer\)/);
  assert.match(wisalAi, /consume_wisal_ai_quota/);
  assert.match(wisalAi, /p_limit: 15/);
  assert.match(storyAndAiMigration, /revoke all on function public\.consume_wisal_ai_quota\(uuid, integer\) from public, anon, authenticated/i);
  assert.match(storyAndAiMigration, /grant execute on function public\.consume_wisal_ai_quota\(uuid, integer\) to service_role/i);
  assert.doesNotMatch(wisalAi, /HF_TOKEN\s*[:=]\s*["']/);
});

const wisalApp = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');

test('story signed URLs never outlive the story itself', () => {
  assert.match(wisalApp, /remainingSeconds=Math\.floor\(\(new Date\(story\.expires_at\)\.getTime\(\)-Date\.now\(\)\)\/1000\)/);
  assert.match(wisalApp, /createSignedUrl\(objectPath,expiresIn\)/);
  assert.match(wisalApp, /signedStories\.filter\(Boolean\)/);
});

test('story migration stops if legacy media URLs cannot be converted', () => {
  assert.match(storyAndAiMigration, /do \\\$\\$[\\s\\S]*?left join storage\\.objects/i);
  assert.match(storyAndAiMigration, /if not exists \(select 1 from storage\.buckets where id = 'stories'\)/i);
  assert.match(storyAndAiMigration, /where media_url ~\* '\^https\?:\/\/'/i);
  assert.match(storyAndAiMigration, /refusing to change story records/i);
  assert.match(storyAndAiMigration, /left join storage\.objects o[\s\S]*?o\.name = s\.media_url[\s\S]*?where o\.id is null[\s\S]*?refusing to make the bucket private/i);
});

test('Wisal AI validates bounded requests before charging quota and restricts browser origins', () => {
  assert.match(wisalAi, /allowedOrigins/);
  assert.match(wisalAi, /rawBody\.length > 64_000/);
  assert.match(wisalAi, /auth\.getUser\(bearer\)/);
  assert.ok(wisalAi.indexOf('if (!Array.isArray(body?.messages))') < wisalAi.indexOf('consume_wisal_ai_quota'));
  assert.match(wisalAi, /AbortSignal\.timeout\(45000\)/);
});

test('conversation previews fetch the latest message per conversation', () => {
  assert.match(wisalApp, /async function loadConversations\(\)[\s\S]*?\.eq\('conversation_id',conversation\.id\)[\s\S]*?\.order\('created_at',\{ascending:false\}\)[\s\S]*?\.limit\(1\)/);
  assert.doesNotMatch(wisalApp, /\.in\('conversation_id',conversationIds\)[\s\S]*?\.limit\(200\)/);
});

const turnFunction = readFileSync(new URL('../supabase/functions/turn-credentials/index.ts', import.meta.url), 'utf8');

test('WebRTC requests short-lived TURN credentials without exposing the shared secret', () => {
  assert.match(wisalApp, /functions\.invoke\('turn-credentials'\)/);
  assert.match(wisalApp, /iceServers=\[\.\.\.iceServers,\.\.\.data\.iceServers\]/);
  assert.match(turnFunction, /auth\.getUser\(bearer\)/);
  assert.match(turnFunction, /crypto\.subtle\.sign\("HMAC"/);
  assert.match(turnFunction, /TURN_SHARED_SECRET/);
  assert.match(turnFunction, /expiresAt/);
  assert.doesNotMatch(wisalApp, /TURN_SHARED_SECRET/);
});

const cleanupFunction = readFileSync(new URL('../supabase/functions/cleanup-expired-stories/index.ts', import.meta.url), 'utf8');

test('expired story cleanup is service-role-only and deletes media before records', () => {
  assert.match(cleanupFunction, /bearer !== serviceRoleKey/);
  assert.match(cleanupFunction, /\.lte\(["']expires_at["'], now\)/);
  assert.ok(cleanupFunction.indexOf('admin.storage.from("stories").remove(paths)') < cleanupFunction.indexOf('admin.from("stories").delete()'));
  assert.match(cleanupFunction, /\.limit\(100\)/);
});

const chatIndexMigration = readFileSync(
  new URL('../supabase/migrations/20261223230000_add_conversation_latest_message_index.sql', import.meta.url),
  'utf8'
);

test('latest-message lookup has a conversation and descending timestamp index', () => {
  assert.match(chatIndexMigration, /create index if not exists messages_conversation_created_at_idx/i);
  assert.match(chatIndexMigration, /on public\.messages \(conversation_id, created_at desc\)/i);
});

test('story loader supports legacy public URLs during a zero-downtime migration', () => {
  assert.match(wisalApp, /publicMarker='\/storage\/v1\/object\/public\/stories\/'/);
  assert.match(wisalApp, /createSignedUrl\(objectPath,expiresIn\)/);
  assert.match(wisalApp, /story\.media_url\.startsWith\('http'\)&&markerIndex<0\)return null/);
});

const appSource = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');

test('password reset uses the deployed Vite base URL and normalized email', () => {
  assert.match(appSource, /new URL\(import\.meta\.env\.BASE_URL \|\| '\/', window\.location\.origin\)/);
  assert.match(appSource, /resetPasswordForEmail\(normalizedEmail,\s*\{\s*redirectTo: authRedirectUrl\(\)/);
  assert.match(appSource, /const normalizeEmail = \(value=''\) => value\.trim\(\)\.toLowerCase\(\)/);
});

test('password recovery listener is registered before initial session lookup', () => {
  const listener = appSource.indexOf("supabase.auth.onAuthStateChange");
  const sessionLookup = appSource.indexOf("supabase.auth.getSession()");
  assert.ok(listener >= 0 && sessionLookup > listener);
  assert.match(appSource, /event==='PASSWORD_RECOVERY'/);
  assert.match(appSource, /supabase\.auth\.updateUser\(\{password\}\)/);
});

test('new and recovered passwords require at least eight characters while legacy login remains compatible', () => {
  assert.match(appSource, /if\(password\.length<8\).*كلمة المرور/);
  assert.match(appSource, /minLength=\{authMode==='login'\?6:8\}/);
  assert.match(appSource, /signInWithPassword\(\{email:normalizedEmail,password\}\)/);
});
