
create table if not exists public.saved_posts (
  user_id uuid not null references auth.users(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);
alter table public.saved_posts enable row level security;
drop policy if exists "Users read own saved posts" on public.saved_posts;
create policy "Users read own saved posts" on public.saved_posts for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users save posts for themselves" on public.saved_posts;
create policy "Users save posts for themselves" on public.saved_posts for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Users unsave own saved posts" on public.saved_posts;
create policy "Users unsave own saved posts" on public.saved_posts for delete to authenticated using ((select auth.uid()) = user_id);

create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  media_url text not null,
  media_type text not null check (media_type in ('image','video')),
  caption text not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);
create index if not exists stories_active_created_idx on public.stories (expires_at, created_at desc);
alter table public.stories enable row level security;
drop policy if exists "Active stories are publicly readable" on public.stories;
create policy "Active stories are publicly readable" on public.stories for select to anon, authenticated using (expires_at > now());
drop policy if exists "Users publish own stories" on public.stories;
create policy "Users publish own stories" on public.stories for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Users delete own stories" on public.stories;
create policy "Users delete own stories" on public.stories for delete to authenticated using ((select auth.uid()) = user_id);

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('stories','stories',true,52428800,array['image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime'])
on conflict (id) do nothing;
drop policy if exists "Public can view story media" on storage.objects;
create policy "Public can view story media" on storage.objects for select to anon, authenticated using (bucket_id='stories');
drop policy if exists "Users upload own story media" on storage.objects;
create policy "Users upload own story media" on storage.objects for insert to authenticated with check (bucket_id='stories' and (storage.foldername(name))[1]=(select auth.uid())::text);
drop policy if exists "Users delete own story media" on storage.objects;
create policy "Users delete own story media" on storage.objects for delete to authenticated using (bucket_id='stories' and (storage.foldername(name))[1]=(select auth.uid())::text);

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='messages') then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;
