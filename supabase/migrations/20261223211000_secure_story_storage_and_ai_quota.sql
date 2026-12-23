-- Move story media behind signed URLs. Convert legacy public URLs before making the bucket private.
do $$
begin
  if not exists (select 1 from storage.buckets where id = 'stories') then
    raise exception 'The stories storage bucket does not exist; refusing to change story records.';
  end if;
end;
$$;

update public.stories
set media_url = substring(media_url from '/storage/v1/object/public/stories/([^?]+)')
where media_url like '%/storage/v1/object/public/stories/%';

-- Fail safely rather than making any unrecognized legacy URL inaccessible.
do $$
begin
  if exists (
    select 1 from public.stories
    where media_url ~* '^https?://'
  ) then
    raise exception 'Some story media URLs could not be converted to object paths; inspect public.stories before retrying.';
  end if;
end;
$$;


-- Verify every story row resolves to an existing Storage object before privatizing the bucket.
-- The surrounding migration is transactional, so a mismatch rolls back URL conversion too.
do $$
begin
  if exists (
    select 1
    from public.stories s
    left join storage.objects o
      on o.bucket_id = 'stories'
     and o.name = s.media_url
    where o.id is null
  ) then
    raise exception 'One or more story records do not match an object in the stories bucket; refusing to make the bucket private.';
  end if;
end;
$$;

update storage.buckets
set public = false
where id = 'stories';

drop policy if exists "Public can view story media" on storage.objects;
drop policy if exists "Active stories can be read from private storage" on storage.objects;
create policy "Active stories can be read from private storage"
on storage.objects
for select
to anon, authenticated
using (
  bucket_id = 'stories'
  and exists (
    select 1
    from public.stories s
    where s.media_url = storage.objects.name
      and s.expires_at > now()
  )
);

-- Server-only quota state for Wisal AI: at most 15 requests per user per hour.
create table if not exists public.wisal_ai_usage (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_started_at timestamptz not null default date_trunc('hour', now()),
  request_count integer not null default 0 check (request_count >= 0)
);
alter table public.wisal_ai_usage enable row level security;
revoke all on table public.wisal_ai_usage from anon, authenticated, public;
grant all on table public.wisal_ai_usage to service_role;

create or replace function public.consume_wisal_ai_quota(p_user_id uuid, p_limit integer default 15)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
  v_window timestamptz := date_trunc('hour', now());
begin
  if p_user_id is null or p_limit < 1 or p_limit > 100 then
    return false;
  end if;

  insert into public.wisal_ai_usage(user_id, window_started_at, request_count)
  values (p_user_id, v_window, 1)
  on conflict (user_id) do update
    set window_started_at = excluded.window_started_at,
        request_count = case
          when public.wisal_ai_usage.window_started_at < excluded.window_started_at then 1
          else public.wisal_ai_usage.request_count + 1
        end
  returning request_count into v_count;

  return v_count <= p_limit;
end;
$$;
revoke all on function public.consume_wisal_ai_quota(uuid, integer) from public, anon, authenticated;
grant execute on function public.consume_wisal_ai_quota(uuid, integer) to service_role;
