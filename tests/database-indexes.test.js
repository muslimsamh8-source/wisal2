import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(
  new URL('../supabase/migrations/20261223204500_add_missing_foreign_key_indexes.sql', import.meta.url),
  'utf8'
);

test('foreign-key lookup indexes are declared idempotently', () => {
  assert.match(migration, /CREATE INDEX IF NOT EXISTS saved_posts_post_id_idx\s+ON public\.saved_posts\s*\(post_id\)/i);
  assert.match(migration, /CREATE INDEX IF NOT EXISTS stories_user_id_idx\s+ON public\.stories\s*\(user_id\)/i);
});
