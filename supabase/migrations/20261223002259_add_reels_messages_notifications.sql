create table if not exists public.reels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  video_url text not null,
  caption text not null default '',
  created_at timestamptz not null default now()
);
create table if not exists public.reel_likes (
  reel_id uuid not null references public.reels(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (reel_id,user_id)
);
create table if not exists public.reel_comments (
  id uuid primary key default gen_random_uuid(),
  reel_id uuid not null references public.reels(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (length(trim(content)) > 0),
  created_at timestamptz not null default now()
);
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  type text not null check (type in ('like','comment','follow','reel_like','reel_comment')),
  post_id uuid references public.posts(id) on delete cascade,
  reel_id uuid references public.reels(id) on delete cascade,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);
create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (conversation_id,user_id)
);
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (length(trim(content)) > 0),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
alter table public.reels enable row level security;
alter table public.reel_likes enable row level security;
alter table public.reel_comments enable row level security;
alter table public.notifications enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
grant select on public.reels, public.reel_likes, public.reel_comments, public.notifications, public.conversations, public.conversation_members, public.messages to anon, authenticated;
grant insert, update, delete on public.reels, public.reel_likes, public.reel_comments, public.notifications, public.conversations, public.conversation_members, public.messages to authenticated;
create policy "Reels are publicly readable" on public.reels for select to anon, authenticated using (true);
create policy "Users publish own reels" on public.reels for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users update own reels" on public.reels for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users delete own reels" on public.reels for delete to authenticated using ((select auth.uid()) = user_id);
create policy "Reel likes are publicly readable" on public.reel_likes for select to anon, authenticated using (true);
create policy "Users like reels as themselves" on public.reel_likes for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users remove own reel likes" on public.reel_likes for delete to authenticated using ((select auth.uid()) = user_id);
create policy "Reel comments are publicly readable" on public.reel_comments for select to anon, authenticated using (true);
create policy "Users comment as themselves on reels" on public.reel_comments for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users delete own reel comments" on public.reel_comments for delete to authenticated using ((select auth.uid()) = user_id);
create policy "Users read own notifications" on public.notifications for select to authenticated using ((select auth.uid()) = user_id);
create policy "Actors create notifications" on public.notifications for insert to authenticated with check ((select auth.uid()) = actor_id and user_id <> actor_id);
create policy "Users mark own notifications read" on public.notifications for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Members can read conversations" on public.conversations for select to authenticated using (exists (select 1 from public.conversation_members m where m.conversation_id=id and m.user_id=(select auth.uid())));
create policy "Signed-in users create conversations" on public.conversations for insert to authenticated with check (true);
create policy "Members can read conversation members" on public.conversation_members for select to authenticated using (exists (select 1 from public.conversation_members m where m.conversation_id=conversation_id and m.user_id=(select auth.uid())));
create policy "Users join conversations as themselves" on public.conversation_members for insert to authenticated with check ((select auth.uid())=user_id);
create policy "Members read messages" on public.messages for select to authenticated using (exists (select 1 from public.conversation_members m where m.conversation_id=messages.conversation_id and m.user_id=(select auth.uid())));
create policy "Members send messages as themselves" on public.messages for insert to authenticated with check ((select auth.uid())=sender_id and exists (select 1 from public.conversation_members m where m.conversation_id=messages.conversation_id and m.user_id=(select auth.uid())));
create policy "Users mark received messages read" on public.messages for update to authenticated using (exists (select 1 from public.conversation_members m where m.conversation_id=messages.conversation_id and m.user_id=(select auth.uid())) and sender_id <> (select auth.uid())) with check (exists (select 1 from public.conversation_members m where m.conversation_id=messages.conversation_id and m.user_id=(select auth.uid())));
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('reels','reels',true,209715200,array['video/mp4','video/webm','video/quicktime'])
on conflict (id) do update set public=true,file_size_limit=209715200,allowed_mime_types=array['video/mp4','video/webm','video/quicktime'];
create policy "Public can view reel videos" on storage.objects for select to anon, authenticated using (bucket_id='reels');
create policy "Users upload reel videos to own folder" on storage.objects for insert to authenticated with check (bucket_id='reels' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Users update own reel videos" on storage.objects for update to authenticated using (bucket_id='reels' and owner_id=(select auth.uid())::text) with check (bucket_id='reels' and owner_id=(select auth.uid())::text);
create policy "Users delete own reel videos" on storage.objects for delete to authenticated using (bucket_id='reels' and owner_id=(select auth.uid())::text);