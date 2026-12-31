-- Inner spots: a spot can be inside another spot of its category, one level deep, such as a
-- Vegetable drawer in the Fridge.

-- The one-level limit is a foreign key, so it holds even when two members make changes at the same
-- moment: the key only matches a parent that isn't inside another spot, and Postgres locks the
-- parent while it checks. The two generated columns are only there for that key. It also keeps the
-- parent in the same category (and so the same household), and stops a spot being its own parent.
alter table public.spots
  add column parent_id uuid,
  add column is_inner boolean not null generated always as (parent_id is not null) stored,
  add column parent_is_inner boolean not null generated always as (false) stored,
  add unique (category_id, id, is_inner),
  add foreign key (category_id, parent_id, parent_is_inner) references public.spots (category_id, id, is_inner);

-- Names are unique within a place: the category itself, or one spot. Without "nulls not distinct",
-- spots directly in the category could share a name.
drop index public.spots_unique_name_idx;
create unique index spots_unique_name_idx on public.spots (category_id, parent_id, lower(btrim(name)))
  nulls not distinct;

-- Deleting a spot now moves its items up one level, not always to the category. With no action of
-- its own, this key refuses the delete if anything is left behind.
alter table public.items
  drop constraint items_category_id_spot_id_fkey,
  add constraint items_category_id_spot_id_fkey
    foreign key (category_id, spot_id) references public.spots (category_id, id);

-- Moves a deleted spot's items and inner spots up one level: out of an inner spot into its parent,
-- otherwise into the category. If an inner spot's name is taken there, the delete is undone and the
-- error's detail is the name to change.
create function private.move_spot_contents_up()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  -- Null if the parent was deleted by the same statement.
  up uuid := (select id from public.spots where id = old.parent_id);
  inner_spot record;
begin
  update public.items set spot_id = up
  where category_id = old.category_id and spot_id = old.id;

  for inner_spot in
    select id, name from public.spots
    where category_id = old.category_id and parent_id = old.id
    order by name
    for update
  loop
    begin
      update public.spots set parent_id = up where id = inner_spot.id;
    exception when unique_violation then
      raise exception 'spot_name_taken' using detail = inner_spot.name;
    end;
  end loop;
  return null;
end;
$$;

-- After the delete, not before: by then the deleted spot's own name is free, and when a whole
-- category or household is deleted, everything in it is already gone and there's nothing to move.
-- Triggers fire in name order, and the "1" puts this one ahead of the foreign keys' own checks
-- ("RI_..."), which would otherwise refuse to delete a spot that isn't empty.
create trigger "1_move_spot_contents_up"
  after delete on public.spots
  for each row execute function private.move_spot_contents_up();

grant insert (parent_id), update (parent_id) on public.spots to authenticated;
