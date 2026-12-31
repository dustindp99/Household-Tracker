-- Spots: optional places inside a category, such as Pantry or Fridge in Kitchen.

create table public.spots (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  category_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 50),
  created_at timestamptz not null default now(),
  -- Composite so a spot can never point at another household's category.
  foreign key (household_id, category_id) references public.categories (household_id, id) on delete cascade,
  unique (category_id, id)
);

create unique index spots_unique_name_idx on public.spots (category_id, lower(btrim(name)));
create index spots_household_id_idx on public.spots (household_id);

-- Composite so an item's spot is always in the item's own category. Deleting a spot empties only
-- spot_id, so its items stay in the category.
alter table public.items
  add column spot_id uuid,
  add foreign key (category_id, spot_id) references public.spots (category_id, id)
    on delete set null (spot_id);

-- App version 1.0.0 doesn't know about spots, so it moves an item by sending only the new category.
-- The old spot can't be in that category, so it's cleared instead of the move being refused.
create function private.clear_spot_on_move()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.category_id <> old.category_id and new.spot_id = old.spot_id then
    new.spot_id := null;
  end if;
  return new;
end;
$$;

create trigger clear_spot_on_move
  before update on public.items
  for each row execute function private.clear_spot_on_move();

create trigger announce_change after insert or update or delete on public.spots
  for each row execute function private.announce_change();

alter table public.spots enable row level security;

revoke all on public.spots from anon, authenticated;
grant select, delete on public.spots to authenticated;
grant insert (household_id, category_id, name) on public.spots to authenticated;
grant update (name) on public.spots to authenticated;
grant insert (spot_id), update (spot_id) on public.items to authenticated;

create policy "members can read spots" on public.spots
  for select to authenticated
  using (private.household_role(household_id) is not null);

create policy "editors can add spots" on public.spots
  for insert to authenticated
  with check (private.household_role(household_id) in ('owner', 'editor'));

create policy "editors can change spots" on public.spots
  for update to authenticated
  using (private.household_role(household_id) in ('owner', 'editor'))
  with check (private.household_role(household_id) in ('owner', 'editor'));

create policy "editors can delete spots" on public.spots
  for delete to authenticated
  using (private.household_role(household_id) in ('owner', 'editor'));
