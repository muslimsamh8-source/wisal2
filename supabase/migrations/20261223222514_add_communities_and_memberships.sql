create table if not exists public.communities (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text not null default '',
  interest_keywords text[] not null default '{}',
  created_at timestamptz not null default now()
);
create table if not exists public.community_members (
  community_id uuid not null references public.communities(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (community_id, user_id)
);
create index if not exists community_members_user_joined_idx on public.community_members(user_id, joined_at desc);
alter table public.communities enable row level security;
alter table public.community_members enable row level security;
drop policy if exists "Communities are readable by everyone" on public.communities;
create policy "Communities are readable by everyone" on public.communities for select using (true);
drop policy if exists "Community memberships are readable by everyone" on public.community_members;
create policy "Community memberships are readable by everyone" on public.community_members for select using (true);
drop policy if exists "Users can join communities as themselves" on public.community_members;
create policy "Users can join communities as themselves" on public.community_members for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users can leave communities as themselves" on public.community_members;
create policy "Users can leave communities as themselves" on public.community_members for delete to authenticated using (auth.uid() = user_id);
insert into public.communities (slug,name,description,interest_keywords) values
('technology','Technology & AI','Discover technology, artificial intelligence, apps and useful digital tools.',array['technology','tech','ai','artificial intelligence','programming','برمجة','ذكاء اصطناعي','تقنية']),
('photography','Photography','Share photography tips, creative shots and visual inspiration.',array['photography','camera','photos','تصوير','كاميرا','صور']),
('gaming','Gaming','Connect over games, gaming news and player communities.',array['gaming','games','video games','ألعاب','العاب','لاعبين']),
('fitness','Fitness & Wellness','Talk about fitness, healthy habits and everyday wellbeing.',array['fitness','workout','health','wellness','رياضة','لياقة','صحة']),
('learning','Learning & Education','Exchange knowledge, study resources and learning goals.',array['learning','education','study','courses','تعلم','دراسة','تعليم']),
('business','Business & Freelancing','Ideas and advice for business, entrepreneurship and freelance work.',array['business','freelance','entrepreneurship','marketing','عمل حر','مشاريع','تسويق']),
('travel','Travel & Places','Explore destinations, travel stories and local discoveries.',array['travel','places','tourism','رحلات','سفر','سياحة']),
('books','Books & Culture','Discuss books, art, culture and creative ideas.',array['books','reading','culture','art','كتب','قراءة','ثقافة','فن'])
on conflict (slug) do update set name=excluded.name,description=excluded.description,interest_keywords=excluded.interest_keywords;