
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique,
  display_name text not null default '',
  bio text not null default '',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text not null default '',
  media_url text,
  media_type text check (media_type in ('image','video')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint posts_content_or_media check (length(trim(content)) > 0 or media_url is not null)
);
create table public.likes (
  user_id uuid not null references public.profiles(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);
create table public.follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  following_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  constraint follows_no_self check (follower_id <> following_id)
);
create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (length(trim(content)) > 0),
  created_at timestamptz not null default now()
);
create index posts_created_at_idx on public.posts(created_at desc);
create index posts_user_id_idx on public.posts(user_id);
create index comments_post_created_idx on public.comments(post_id, created_at);
create index follows_following_idx on public.follows(following_id);
alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.likes enable row level security;
alter table public.follows enable row level security;
alter table public.comments enable row level security;
grant select on public.profiles, public.posts, public.likes, public.follows, public.comments to anon, authenticated;
grant insert, update, delete on public.profiles, public.posts, public.likes, public.follows, public.comments to authenticated;
create policy "Profiles are publicly readable" on public.profiles for select to anon, authenticated using (true);
create policy "Users create own profile" on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
create policy "Users update own profile" on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy "Posts are publicly readable" on public.posts for select to anon, authenticated using (true);
create policy "Users create own posts" on public.posts for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users update own posts" on public.posts for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users delete own posts" on public.posts for delete to authenticated using ((select auth.uid()) = user_id);
create policy "Likes are publicly readable" on public.likes for select to anon, authenticated using (true);
create policy "Users like as themselves" on public.likes for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users remove own likes" on public.likes for delete to authenticated using ((select auth.uid()) = user_id);
create policy "Follows are publicly readable" on public.follows for select to anon, authenticated using (true);
create policy "Users follow as themselves" on public.follows for insert to authenticated with check ((select auth.uid()) = follower_id);
create policy "Users unfollow as themselves" on public.follows for delete to authenticated using ((select auth.uid()) = follower_id);
create policy "Comments are publicly readable" on public.comments for select to anon, authenticated using (true);
create policy "Users create own comments" on public.comments for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users delete own comments" on public.comments for delete to authenticated using ((select auth.uid()) = user_id);
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    nullif(new.raw_user_meta_data ->> 'username', ''),
    coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), split_part(coalesce(new.email, 'user'), '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();
