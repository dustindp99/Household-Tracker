-- Stock changes and live sync.

-- Adds to or subtracts from a counter in one statement, so simultaneous taps from different
-- members all count. The quantity never goes below zero.
create function public.adjust_quantity(target_item uuid, delta integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.items;
  new_quantity integer;
begin
  if delta = 0 or abs(delta) > 1000 then
    raise exception 'invalid_delta';
  end if;
  select * into target from public.items where id = target_item;
  -- Coalesce because a non-member's role is null, and "null not in (...)" is null, not true.
  if not found or coalesce(private.household_role(target.household_id)::text, '') not in ('owner', 'editor') then
    raise exception 'not_allowed';
  end if;
  if target.tracking_type <> 'counter' then
    raise exception 'not_a_counter';
  end if;
  update public.items set quantity = greatest(quantity + delta, 0)
  where id = target_item
  returning quantity into new_quantity;
  return new_quantity;
end;
$$;

revoke all on function public.adjust_quantity(uuid, integer) from public, anon;
grant execute on function public.adjust_quantity(uuid, integer) to authenticated;

-- Restocking clears a manual "low" flag, whichever screen or function did the restocking.
create or replace function private.stamp_item_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  if tg_op = 'UPDATE' and old.marked_low and new.marked_low
    and (new.quantity > old.quantity or (new.in_stock and not old.in_stock)) then
    new.marked_low := false;
  end if;
  return new;
end;
$$;

-- Live sync: each change is announced on a private channel per household. The message names
-- the table and row but carries no data, so the app refetches through row-level security.
create function private.announce_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed jsonb := to_jsonb(coalesce(new, old));
begin
  perform realtime.send(
    jsonb_build_object('table', tg_table_name, 'id', changed ->> 'id'),
    tg_op,
    -- Households are their own topic; every other table names its household.
    'household:' || coalesce(changed ->> 'household_id', changed ->> 'id'),
    true
  );
  return null;
end;
$$;

create trigger announce_change after insert or update or delete on public.households
  for each row execute function private.announce_change();
create trigger announce_change after insert or update or delete on public.members
  for each row execute function private.announce_change();
create trigger announce_change after insert or update or delete on public.categories
  for each row execute function private.announce_change();
create trigger announce_change after insert or update or delete on public.items
  for each row execute function private.announce_change();

create function private.can_join_topic(topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select topic ~ '^household:[0-9a-f-]{36}$'
    and private.household_role(substr(topic, 11)::uuid) is not null;
$$;

revoke all on function private.can_join_topic(text) from public, anon;
grant execute on function private.can_join_topic(text) to authenticated;

create policy "members can receive their household's changes" on realtime.messages
  for select to authenticated
  using (realtime.messages.extension = 'broadcast' and private.can_join_topic((select realtime.topic())));
