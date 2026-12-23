drop policy if exists "Community memberships are readable by everyone" on public.community_members;
create policy "Users can view their own community memberships"
  on public.community_members for select to authenticated
  using (auth.uid() = user_id);