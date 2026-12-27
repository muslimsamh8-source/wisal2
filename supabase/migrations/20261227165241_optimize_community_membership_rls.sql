-- Avoid re-evaluating auth.uid() for every row in community membership policies.
drop policy if exists "Users can join communities as themselves" on public.community_members;
create policy "Users can join communities as themselves"
on public.community_members
for insert
to authenticated
with check ((select auth.uid()) = user_id);

drop policy if exists "Users can leave communities as themselves" on public.community_members;
create policy "Users can leave communities as themselves"
on public.community_members
for delete
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "Users can view their own community memberships" on public.community_members;
create policy "Users can view their own community memberships"
on public.community_members
for select
to authenticated
using ((select auth.uid()) = user_id);