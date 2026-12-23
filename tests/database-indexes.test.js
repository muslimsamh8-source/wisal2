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
