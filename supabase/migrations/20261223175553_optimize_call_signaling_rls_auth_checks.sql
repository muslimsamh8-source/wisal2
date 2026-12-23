-- Avoid per-row auth.uid() evaluation in the call-signaling RLS policies.
drop policy if exists "Wisal call participants receive signaling" on realtime.messages;
drop policy if exists "Wisal call participants send signaling" on realtime.messages;

create policy "Wisal call participants receive signaling"
on realtime.messages
for select
to authenticated
using (
  extension = 'broadcast'
  and (
    (
      realtime.topic() like 'wisal-call:%'
      and exists (
        select 1 from public.conversations c
        where c.id::text = split_part(realtime.topic(), ':', 2)
          and ((select auth.uid()) = c.user_one or (select auth.uid()) = c.user_two)
      )
    )
    or realtime.topic() = 'wisal-inbox:' || (select auth.uid())::text
    or (
      realtime.topic() like 'wisal-inbox:%'
      and split_part(realtime.topic(), ':', 2) = (select auth.uid())::text
      and split_part(realtime.topic(), ':', 3) <> ''
      and exists (
        select 1 from public.conversations c
        where c.id::text = split_part(realtime.topic(), ':', 3)
          and ((select auth.uid()) = c.user_one or (select auth.uid()) = c.user_two)
      )
    )
  )
);

create policy "Wisal call participants send signaling"
on realtime.messages
for insert
to authenticated
with check (
  extension = 'broadcast'
  and (
    (
      realtime.topic() like 'wisal-call:%'
      and exists (
        select 1 from public.conversations c
        where c.id::text = split_part(realtime.topic(), ':', 2)
          and ((select auth.uid()) = c.user_one or (select auth.uid()) = c.user_two)
      )
    )
    or (
      realtime.topic() = 'wisal-inbox:' || split_part(realtime.topic(), ':', 2)
      and split_part(realtime.topic(), ':', 2) <> (select auth.uid())::text
      and exists (
        select 1 from public.conversations c
        where (
          (c.user_one = (select auth.uid()) and c.user_two::text = split_part(realtime.topic(), ':', 2))
          or
          (c.user_two = (select auth.uid()) and c.user_one::text = split_part(realtime.topic(), ':', 2))
        )
      )
    )
    or (
      realtime.topic() like 'wisal-inbox:%'
      and split_part(realtime.topic(), ':', 2) <> (select auth.uid())::text
      and split_part(realtime.topic(), ':', 3) <> ''
      and exists (
        select 1 from public.conversations c
        where c.id::text = split_part(realtime.topic(), ':', 3)
          and (c.user_one = (select auth.uid()) or c.user_two = (select auth.uid()))
          and (
            split_part(realtime.topic(), ':', 2) = c.user_one::text
            or split_part(realtime.topic(), ':', 2) = c.user_two::text
          )
      )
    )
  )
);
