-- Grocery list import: remembered matches (aliases) and one function that applies a reviewed
-- import all at once or not at all.

-- Text from an imported line that a member matched to an item by hand, stored normalized
-- (lower case, single spaces) so the next import matches it automatically.
create table public.item_aliases (
  household_id uuid not null references public.households on delete cascade,
  alias text not null check (alias = lower(regexp_replace(btrim(alias), '\s+', ' ', 'g')) and char_length(alias) between 1 and 120),
  item_id uuid not null references public.items on delete cascade,
  primary key (household_id, alias)
);

create index item_aliases_item_id_idx on public.item_aliases (item_id);

alter table public.item_aliases enable row level security;
revoke all on public.item_aliases from anon, authenticated;
grant select on public.item_aliases to authenticated;

create policy "members can read aliases" on public.item_aliases
  for select to authenticated
  using (private.household_role(household_id) is not null);

-- Each line is {"quantity": n, "alias": text or null} plus either "item_id" for an existing item,
-- or "new_item": {"category_id", "name", "tracking_type"}. Counters gain the quantity; yes/no
-- items become yes. Raises, changing nothing, if any line is invalid or its item is gone.
create function public.apply_import(target_household uuid, lines jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  line jsonb;
  amount integer;
  target_item uuid;
  new_item jsonb;
  tracking public.tracking_type;
begin
  if coalesce(private.household_role(target_household)::text, '') not in ('owner', 'editor') then
    raise exception 'not_allowed';
  end if;
  if jsonb_typeof(lines) <> 'array' or jsonb_array_length(lines) not between 1 and 200 then
    raise exception 'invalid_import';
  end if;

  for line in select value from jsonb_array_elements(lines) loop
    amount := (line ->> 'quantity')::integer;
    new_item := line -> 'new_item';
    if amount is null or amount not between 1 and 1000
      or (line ? 'item_id') = (new_item is not null and jsonb_typeof(new_item) = 'object') then
      raise exception 'invalid_import';
    end if;

    if new_item is not null and jsonb_typeof(new_item) = 'object' then
      tracking := (new_item ->> 'tracking_type')::public.tracking_type;
      insert into public.items (household_id, category_id, name, tracking_type, quantity, in_stock)
      values (
        target_household,
        (new_item ->> 'category_id')::uuid,
        btrim(new_item ->> 'name'),
        tracking,
        case when tracking = 'counter' then amount end,
        case when tracking = 'yes_no' then true end
      )
      returning id into target_item;
    else
      update public.items
      set quantity = case when tracking_type = 'counter' then quantity + amount end,
          in_stock = case when tracking_type = 'yes_no' then true end
      where id = (line ->> 'item_id')::uuid and household_id = target_household
      returning id into target_item;
      if target_item is null then
        raise exception 'item_not_found';
      end if;
    end if;

    if nullif(line ->> 'alias', '') is not null then
      insert into public.item_aliases (household_id, alias, item_id)
      values (target_household, lower(regexp_replace(btrim(line ->> 'alias'), '\s+', ' ', 'g')), target_item)
      on conflict (household_id, alias) do update set item_id = excluded.item_id;
    end if;
  end loop;

  return jsonb_array_length(lines);
end;
$$;

revoke all on function public.apply_import(uuid, jsonb) from public, anon;
grant execute on function public.apply_import(uuid, jsonb) to authenticated;
