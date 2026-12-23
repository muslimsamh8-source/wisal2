-- Add indexes for foreign-key columns that are queried independently of
-- the leading column of their existing indexes.
CREATE INDEX IF NOT EXISTS saved_posts_post_id_idx
  ON public.saved_posts (post_id);

CREATE INDEX IF NOT EXISTS stories_user_id_idx
  ON public.stories (user_id);
