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
  assert.match(storyAndAiMigration, /substring\(media_url from '\/storage\/v1\/object\/public\/stories\/\(\.\*\)\$'\)/i);
});

test('Wisal AI verifies a real user and enforces a server-only quota', () => {
  assert.match(wisalAi, /auth\.getUser\(bearer\)/);
  assert.match(wisalAi, /consume_wisal_ai_quota/);
  assert.match(wisalAi, /p_limit: 15/);
  assert.match(storyAndAiMigration, /revoke all on function public\.consume_wisal_ai_quota\(uuid, integer\) from public, anon, authenticated/i);
  assert.match(storyAndAiMigration, /grant execute on function public\.consume_wisal_ai_quota\(uuid, integer\) to service_role/i);
  assert.doesNotMatch(wisalAi, /HF_TOKEN\s*[:=]\s*["']/);
});
