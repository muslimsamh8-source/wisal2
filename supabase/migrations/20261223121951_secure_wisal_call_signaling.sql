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
          and (select auth.uid()) in (c.user_one, c.user_two)
      )
    )
    or
    (
      realtime.topic() like 'wisal-inbox:%'
      and split_part(realtime.topic(), ':', 2) = (select auth.uid())::text
      and exists (
        select 1 from public.conversations c
        where c.id::text = split_part(realtime.topic(), ':', 3)
          and (select auth.uid()) in (c.user_one, c.user_two)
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
          and (select auth.uid()) in (c.user_one, c.user_two)
      )
    )
    or
    (
      realtime.topic() like 'wisal-inbox:%'
      and exists (
        select 1 from public.conversations c
        where c.id::text = split_part(realtime.topic(), ':', 3)
          and (select auth.uid()) in (c.user_one, c.user_two)
          and split_part(realtime.topic(), ':', 2) in (c.user_one::text, c.user_two::text)
          and split_part(realtime.topic(), ':', 2) <> (select auth.uid())::text
      )
    )
  )
);