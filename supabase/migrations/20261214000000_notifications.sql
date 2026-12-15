-- Notifications: per-item opt-ins, a daily summary per member, and push tokens per phone.
-- Status changes are queued here; the send-notifications Edge Function collects and sends them.

-- Mirrors itemStatus in src/lib/items.ts: out wins over low, a counter is low at or below its threshold.
create function private.item_status(item public.items)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when case when item.tracking_type = 'counter' then coalesce(item.quantity, 0) <= 0
              else not coalesce(item.in_stock, false) end then 'out'
    when item.marked_low then 'low'
    when item.tracking_type = 'counter' and item.low_threshold is not null
      and item.quantity <= item.low_threshold then 'low'
    else 'ok'
  end;
$$;

-- Push tokens belong to a person, not a household: one phone hears about all their households.
-- Clients only reach this table through the functions below.
create table public.push_tokens (
  token text primary key check (token ~ '^Expo(nent)?PushToken\[.+\]$'),
  user_id uuid not null references auth.users on delete cascade,
  updated_at timestamptz not null default now()
);

create index push_tokens_user_id_idx on public.push_tokens (user_id);

-- Per-member, so leaving a household removes that member's choices with them.
create table public.item_notifications (
  member_id uuid not null references public.members on delete cascade,
  item_id uuid not null references public.items on delete cascade,
  primary key (member_id, item_id)
);

create index item_notifications_item_id_idx on public.item_notifications (item_id);

create function private.is_time_zone(name text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from pg_catalog.pg_timezone_names where pg_timezone_names.name = is_time_zone.name);
$$;

create table public.summary_settings (
  member_id uuid primary key references public.members on delete cascade,
  enabled boolean not null default false,
  send_at time not null default '08:00'
    check (extract(second from send_at) = 0 and extract(minute from send_at)::integer % 15 = 0),
  time_zone text not null check (private.is_time_zone(time_zone)),
  -- The member's local date of the last summary, so each day gets at most one. Server-only.
  last_sent_on date
);

create table private.notification_queue (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  household_id uuid not null references public.households on delete cascade,
  item_id uuid not null references public.items on delete cascade,
  status text not null check (status in ('low', 'out')),
  queued_at timestamptz not null default now()
);

-- True if the member row belongs to the caller.
create function private.owns_member(target_member uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.members where id = target_member and user_id = auth.uid());
$$;

revoke all on function private.owns_member(uuid) from public, anon;
grant execute on function private.owns_member(uuid) to authenticated;

alter table public.push_tokens enable row level security;
alter table public.item_notifications enable row level security;
alter table public.summary_settings enable row level security;

revoke all on public.push_tokens, public.item_notifications, public.summary_settings from anon, authenticated;
grant select, insert, delete on public.item_notifications to authenticated;
grant select on public.summary_settings to authenticated;
grant insert (member_id, enabled, send_at, time_zone) on public.summary_settings to authenticated;
grant update (enabled, send_at, time_zone) on public.summary_settings to authenticated;

-- Every role manages its own notifications, viewers included.
create policy "members read their own item notifications" on public.item_notifications
  for select to authenticated
  using (private.owns_member(member_id));

create policy "members follow items in their own household" on public.item_notifications
  for insert to authenticated
  with check (
    private.owns_member(member_id)
    and exists (
      select 1 from public.items join public.members on members.household_id = items.household_id
      where items.id = item_id and members.id = member_id
    )
  );

create policy "members unfollow their own items" on public.item_notifications
  for delete to authenticated
  using (private.owns_member(member_id));

create policy "members read their own summary settings" on public.summary_settings
  for select to authenticated
  using (private.owns_member(member_id));

create policy "members create their own summary settings" on public.summary_settings
  for insert to authenticated
  with check (private.owns_member(member_id));

create policy "members change their own summary settings" on public.summary_settings
  for update to authenticated
  using (private.owns_member(member_id))
  with check (private.owns_member(member_id));

-- A phone signs in as someone else: the token moves to them.
create function public.register_push_token(push_token text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.push_tokens (token, user_id) values (push_token, auth.uid())
  on conflict (token) do update set user_id = excluded.user_id, updated_at = now();
$$;

create function public.unregister_push_token(push_token text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_tokens where token = push_token and user_id = auth.uid();
$$;

revoke all on function public.register_push_token(text), public.unregister_push_token(text) from public, anon;
grant execute on function public.register_push_token(text), public.unregister_push_token(text) to authenticated;

-- Queues a notification for each follower when an item becomes low or out, skipping whoever made the change.
create function private.queue_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_status text := private.item_status(new);
begin
  if new_status = 'ok' or new_status = private.item_status(old) then
    return null;
  end if;
  insert into private.notification_queue (user_id, household_id, item_id, status)
  select members.user_id, new.household_id, new.id, new_status
  from public.item_notifications
  join public.members on members.id = item_notifications.member_id
  where item_notifications.item_id = new.id
    and members.user_id is distinct from new.updated_by;
  return null;
end;
$$;

create trigger queue_status_change after update on public.items
  for each row execute function private.queue_status_change();

-- For the Edge Function only. Takes everything queued, keeping each person's latest status per
-- item and dropping items that have been restocked since or people who have since left.
create function public.claim_notifications()
returns table (user_id uuid, household_id uuid, household_name text, item_name text, status text)
language sql
security definer
set search_path = ''
as $$
  with claimed as (
    -- "where true" because API requests refuse a DELETE without a WHERE clause.
    delete from private.notification_queue where true returning *
  ), latest as (
    select distinct on (claimed.user_id, claimed.item_id) claimed.*
    from claimed
    order by claimed.user_id, claimed.item_id, claimed.queued_at desc, claimed.id desc
  )
  select latest.user_id, latest.household_id, households.name, items.name, latest.status
  from latest
  join public.items on items.id = latest.item_id
  join public.households on households.id = latest.household_id
  where private.item_status(items) <> 'ok'
    and exists (
      select 1 from public.members
      where members.user_id = latest.user_id and members.household_id = latest.household_id
    )
  order by latest.user_id, households.name, latest.status desc, items.name;
$$;

-- Due means turned on, not yet sent today in the member's time zone, and within 15 minutes after
-- the chosen time. So a summary set for a time already well past today starts tomorrow.
create function private.summary_is_due(settings public.summary_settings)
returns boolean
language sql
stable
set search_path = ''
as $$
  select settings.enabled
    and (now() at time zone settings.time_zone)::time - settings.send_at >= interval '0'
    and (now() at time zone settings.time_zone)::time - settings.send_at < interval '15 minutes'
    and settings.last_sent_on is distinct from (now() at time zone settings.time_zone)::date;
$$;

-- For the Edge Function only. Marks each due summary as sent today and returns the ones that
-- have something to report.
create function public.claim_due_summaries()
returns table (user_id uuid, household_id uuid, household_name text, out_items text[], low_items text[])
language sql
security definer
set search_path = ''
as $$
  with due as (
    update public.summary_settings
    set last_sent_on = (now() at time zone time_zone)::date
    where private.summary_is_due(summary_settings)
    returning member_id
  ), report as (
    select members.user_id, members.household_id, households.name as household_name,
      array_agg(items.name order by items.name) filter (where private.item_status(items) = 'out') as out_items,
      array_agg(items.name order by items.name) filter (where private.item_status(items) = 'low') as low_items
    from due
    join public.members on members.id = due.member_id
    join public.households on households.id = members.household_id
    left join public.items on items.household_id = members.household_id
    group by members.user_id, members.household_id, households.name
  )
  select user_id, household_id, household_name,
    coalesce(out_items, '{}'), coalesce(low_items, '{}')
  from report
  where out_items is not null or low_items is not null;
$$;

revoke all on function public.claim_notifications(), public.claim_due_summaries() from public, anon, authenticated;
grant execute on function public.claim_notifications(), public.claim_due_summaries() to service_role;
