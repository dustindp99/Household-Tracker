begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select * from no_plan();

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'editor@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'viewer@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'outsider@example.com');

create temp table ctx (key text primary key, value text);
grant all on ctx to authenticated, anon;

create function pg_temp.login(letter text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-00000000000' || letter, 'role', 'authenticated')::text,
    true);
$$;
create function pg_temp.val(k text) returns uuid language sql as $$
  select value::uuid from ctx where key = k;
$$;
-- Adds a spot and remembers its ID under the same key as its name.
create function pg_temp.add_spot(household text, category text, spot text, parent text default null)
returns void language sql as $$
  with added as (
    insert into spots (household_id, category_id, name, parent_id)
    values (pg_temp.val(household), pg_temp.val(category), spot, pg_temp.val(parent))
    returning id
  )
  insert into ctx select spot, id::text from added;
$$;
create function pg_temp.add_item(category text, spot text, item text) returns void language sql as $$
  insert into items (household_id, category_id, spot_id, name, tracking_type, quantity)
  values (pg_temp.val('h'), pg_temp.val(category), pg_temp.val(spot), item, 'counter', 1);
$$;
-- Where a spot or item is, by name.
create function pg_temp.parent_of(spot text) returns text language sql as $$
  select coalesce((select outer_spot.name from spots outer_spot where outer_spot.id = spots.parent_id), 'none')
  from spots where id = pg_temp.val(spot);
$$;
create function pg_temp.spot_of(item text) returns text language sql as $$
  select coalesce((select spots.name from spots where spots.id = items.spot_id), 'none')
  from items where name = item;
$$;
-- Deletes a spot and returns the error, if any, as "message: detail".
create function pg_temp.delete_error(spot text) returns text language plpgsql as $$
declare
  detail text;
begin
  delete from spots where id = pg_temp.val(spot);
  return null;
exception when others then
  get stacked diagnostics detail = pg_exception_detail;
  return sqlerrm || ': ' || detail;
end;
$$;
grant execute on all functions in schema pg_temp to authenticated, anon;

set local role authenticated;

-- Household with an editor and a viewer, and a second household owned by the outsider. The editor
-- is also an editor there, so only the rules on spots keep the two apart.
select pg_temp.login('a');
insert into ctx select 'h', create_household('Home', 'Olive')::text;
insert into ctx select 'code_e', (create_invite(pg_temp.val('h'), 'editor')).code;
insert into ctx select 'code_v', (create_invite(pg_temp.val('h'), 'viewer')).code;
select pg_temp.login('b');
select join_household((select value from ctx where key = 'code_e'), 'Ben');
select pg_temp.login('c');
select join_household((select value from ctx where key = 'code_v'), 'Cat');
select pg_temp.login('d');
insert into ctx select 'other', create_household('Other', 'Dan')::text;
insert into categories (household_id, name) values (pg_temp.val('other'), 'Other shelf');
insert into ctx select 'other_cat', id::text from categories where name = 'Other shelf';
select pg_temp.add_spot('other', 'other_cat', 'Other box');
insert into ctx select 'code_o', (create_invite(pg_temp.val('other'), 'editor')).code;
select pg_temp.login('b');
select join_household((select value from ctx where key = 'code_o'), 'Ben');

insert into categories (household_id, name) values (pg_temp.val('h'), 'Kitchen'), (pg_temp.val('h'), 'Bathroom');
insert into ctx select 'kitchen', id::text from categories where name = 'Kitchen';
insert into ctx select 'bathroom', id::text from categories where name = 'Bathroom';
select pg_temp.add_spot('h', 'kitchen', 'Fridge');
select pg_temp.add_spot('h', 'kitchen', 'Pantry');
select pg_temp.add_spot('h', 'bathroom', 'Cabinet');

-- Adding and moving
select lives_ok($$select pg_temp.add_spot('h', 'kitchen', 'Drawer', 'Fridge')$$, 'editor can add a spot inside another');
select is(pg_temp.parent_of('Drawer'), 'Fridge', 'and it is inside it');
select lives_ok($$update spots set parent_id = pg_temp.val('Pantry') where id = pg_temp.val('Drawer')$$, 'editor can move an inner spot into another spot');
select is(pg_temp.parent_of('Drawer'), 'Pantry', 'and it moves');
select lives_ok($$update spots set parent_id = null where id = pg_temp.val('Drawer')$$, 'editor can move a spot out');
select is(pg_temp.parent_of('Drawer'), 'none', 'and it is directly in the category');
select pg_temp.login('a');
select lives_ok($$update spots set parent_id = pg_temp.val('Fridge') where id = pg_temp.val('Drawer')$$, 'owner can move a spot into another');
select pg_temp.login('b');

-- One level only
select throws_ok($$select pg_temp.add_spot('h', 'kitchen', 'Too deep', 'Drawer')$$, '23503', null, 'an inner spot cannot be given a spot');
select throws_ok($$update spots set parent_id = pg_temp.val('Drawer') where id = pg_temp.val('Pantry')$$, '23503', null, 'a spot cannot move into an inner spot');
select throws_ok($$update spots set parent_id = pg_temp.val('Pantry') where id = pg_temp.val('Fridge')$$, '23503', null, 'a spot that contains spots cannot move into another');
select throws_ok($$update spots set parent_id = id where id = pg_temp.val('Pantry')$$, '23503', null, 'a spot cannot be inside itself');
select throws_ok($$update spots set parent_id = pg_temp.val('Drawer') where id = pg_temp.val('Fridge')$$, '23503', null, 'or inside a spot that it contains');
select throws_ok($$update spots set is_inner = false where id = pg_temp.val('Drawer')$$, '428C9', null, 'an inner spot cannot be passed off as an outer one');

-- Within one category and household
select throws_ok($$select pg_temp.add_spot('h', 'bathroom', 'Sneaky', 'Fridge')$$, '23503', null, 'a new spot cannot be inside one from another category');
select throws_ok($$update spots set parent_id = pg_temp.val('Fridge') where id = pg_temp.val('Cabinet')$$, '23503', null, 'a spot cannot move into one from another category');
select throws_ok($$select pg_temp.add_spot('h', 'kitchen', 'Sneaky', 'Other box')$$, '23503', null, 'a new spot cannot be inside one from another household');
select throws_ok($$update spots set parent_id = pg_temp.val('Other box') where id = pg_temp.val('Pantry')$$, '23503', null, 'a spot cannot move into one from another household');
select throws_ok($$update spots set category_id = pg_temp.val('bathroom') where id = pg_temp.val('Drawer')$$, '42501', null, 'an inner spot cannot move to another category');

-- Names are unique within a place
select throws_ok($$select pg_temp.add_spot('h', 'kitchen', ' DRAWER ', 'Fridge')$$, '23505', null, 'two spots in the same spot cannot share a name');
select throws_ok($$select pg_temp.add_spot('h', 'kitchen', ' FRIDGE ')$$, '23505', null, 'nor can two directly in the same category');
select lives_ok($$insert into spots (household_id, category_id, name, parent_id) values (pg_temp.val('h'), pg_temp.val('kitchen'), 'Drawer', pg_temp.val('Pantry'))$$, 'but another spot can use the same name');
select throws_ok($$update spots set parent_id = pg_temp.val('Pantry') where id = pg_temp.val('Drawer')$$, '23505', null, 'a spot cannot move to where its name is taken');
delete from spots where parent_id = pg_temp.val('Pantry');

-- Items
select lives_ok($$select pg_temp.add_item('kitchen', 'Drawer', 'Carrots')$$, 'an item can be in an inner spot');
select throws_ok($$select pg_temp.add_item('bathroom', 'Drawer', 'Soap')$$, '23503', null, 'but not in one from another category');
select throws_ok($$select pg_temp.add_item('kitchen', 'Pantry', 'carrots')$$, '23505', null, 'item names are still unique within the whole category');
-- App version 1.0.0 sends the category with every save, and never a spot
update items set name = 'Carrots', category_id = pg_temp.val('kitchen') where name = 'Carrots';
select is(pg_temp.spot_of('Carrots'), 'Drawer', '1.0.0 can save an item without moving it out of its inner spot');
update items set category_id = pg_temp.val('bathroom') where name = 'Carrots';
select is(pg_temp.spot_of('Carrots'), 'none', 'and can move one to another category');
update items set category_id = pg_temp.val('kitchen'), spot_id = pg_temp.val('Drawer') where name = 'Carrots';

-- Viewers are read-only
select pg_temp.login('c');
select is(pg_temp.parent_of('Drawer'), 'Fridge', 'viewer can see which spot an inner spot is in');
select throws_ok($$select pg_temp.add_spot('h', 'kitchen', 'Nope', 'Fridge')$$, '42501', null, 'viewer cannot add an inner spot');
update spots set parent_id = null where id = pg_temp.val('Drawer');
select is(pg_temp.parent_of('Drawer'), 'Fridge', 'viewer cannot move one');
delete from spots where id = pg_temp.val('Drawer');
select is(pg_temp.spot_of('Carrots'), 'Drawer', 'viewer cannot delete one');

-- Outsiders see and touch nothing
select pg_temp.login('d');
select is((select count(*) from spots where household_id = pg_temp.val('h')), 0::bigint, 'outsider sees no spots');
select throws_ok($$select pg_temp.add_spot('h', 'kitchen', 'Nope', 'Fridge')$$, '42501', null, 'outsider cannot add an inner spot');
select throws_ok($$select pg_temp.add_spot('other', 'other_cat', 'Nope', 'Fridge')$$, '23503', null, 'or put their own spot inside someone else''s');
update spots set parent_id = null where id = pg_temp.val('Drawer');
delete from spots where id = pg_temp.val('Drawer');
select pg_temp.login('b');
select is(pg_temp.parent_of('Drawer'), 'Fridge', 'outsider cannot move or delete one');

-- Former members lose access
select pg_temp.login('a');
insert into ctx select 'code_f', (create_invite(pg_temp.val('h'), 'editor')).code;
select pg_temp.login('d');
select join_household((select value from ctx where key = 'code_f'), 'Dan');
select is(pg_temp.parent_of('Drawer'), 'Fridge', 'someone who joins can see inner spots');
select leave_household(pg_temp.val('h'));
select throws_ok($$select pg_temp.add_spot('h', 'kitchen', 'Nope', 'Fridge')$$, '42501', null, 'former member cannot add an inner spot');
update spots set parent_id = null where id = pg_temp.val('Drawer');
delete from spots where id = pg_temp.val('Drawer');
select pg_temp.login('b');
select is(pg_temp.parent_of('Drawer'), 'Fridge', 'former member cannot move or delete one');

-- Signed-out people have no access at all
reset role;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
set local role anon;
select throws_ok('select parent_id from spots', '42501', 'permission denied for table spots', 'signed-out people cannot see inner spots');
select throws_ok($$select pg_temp.add_spot('h', 'kitchen', 'Nope', 'Fridge')$$, '42501', 'permission denied for table spots', 'or add one');
select throws_ok('update spots set parent_id = null', '42501', 'permission denied for table spots', 'or move one');
set local role authenticated;
select pg_temp.login('b');

-- Deleting an inner spot moves its items up into the spot it was in
select is(pg_temp.delete_error('Drawer'), null, 'editor can delete an inner spot');
select is(pg_temp.spot_of('Carrots'), 'Fridge', 'its items move up into the outer spot, not to the category');

-- Deleting a spot moves its items and inner spots up into the category
select pg_temp.add_spot('h', 'kitchen', 'Fruit', 'Fridge');
select pg_temp.add_item('kitchen', 'Fruit', 'Apples');
select pg_temp.add_item('kitchen', 'Pantry', 'Rice');
select is(pg_temp.delete_error('Fridge'), null, 'a spot with items and inner spots can be deleted');
select is(pg_temp.spot_of('Carrots'), 'none', 'its items move up into the category');
select is(pg_temp.parent_of('Fruit'), 'none', 'and so do its inner spots');
select is(pg_temp.spot_of('Apples'), 'Fruit', 'which keep their own items');
select is(pg_temp.spot_of('Rice'), 'Pantry', 'and other spots are left alone');

-- When an inner spot's name is taken where it would go, nothing changes
select pg_temp.add_spot('h', 'kitchen', 'Baking', 'Pantry');
insert into spots (household_id, category_id, name, parent_id) values (pg_temp.val('h'), pg_temp.val('kitchen'), 'fruit ', pg_temp.val('Pantry'));
insert into ctx select 'inner fruit', id::text from spots where name = 'fruit ';
select is(pg_temp.delete_error('Pantry'), 'spot_name_taken: fruit ', 'a name clash is refused, and says which name');
select is(pg_temp.spot_of('Rice'), 'Pantry', 'its items stay');
select is(pg_temp.parent_of('Baking'), 'Pantry', 'its other inner spots stay');
select is(pg_temp.parent_of('inner fruit'), 'Pantry', 'and so does the one with the clash');
update spots set name = 'Dried fruit' where id = pg_temp.val('inner fruit');
select is(pg_temp.delete_error('Pantry'), null, 'after renaming one, the spot can be deleted');
select is(pg_temp.parent_of('inner fruit'), 'none', 'and the renamed spot moves up');

select pg_temp.add_spot('h', 'kitchen', 'Freezer');
insert into spots (household_id, category_id, name, parent_id) values (pg_temp.val('h'), pg_temp.val('kitchen'), 'Freezer', pg_temp.val('Freezer'));
insert into ctx select 'inner freezer', id::text from spots where parent_id = pg_temp.val('Freezer');
select is(pg_temp.delete_error('Freezer'), null, 'an inner spot can take over the name of the deleted spot');
select is(pg_temp.parent_of('inner freezer'), 'none', 'as it moves up');

select pg_temp.add_spot('h', 'kitchen', 'Rack');
select pg_temp.add_spot('h', 'kitchen', 'Hook', 'Rack');
select pg_temp.add_item('kitchen', 'Rack', 'Wine');
select pg_temp.add_item('kitchen', 'Hook', 'Mugs');
select lives_ok($$delete from spots where id in (pg_temp.val('Rack'), pg_temp.val('Hook'))$$, 'a spot and the one inside it can be deleted together');
select results_eq($$select name, spot_id from items where name in ('Mugs', 'Wine') order by name$$, $$values ('Mugs', null::uuid), ('Wine', null)$$, 'and their items move to the category');

-- Deleting a whole category or household removes everything in it. Postgres runs these cascades in
-- the order the foreign keys were made, so both orders are checked: items first, then spots first.
create function pg_temp.fill(category text) returns void language sql as $$
  select pg_temp.add_spot('h', category, category || ' outer');
  select pg_temp.add_spot('h', category, category || ' inner', category || ' outer');
  select pg_temp.add_item(category, category || ' outer', category || ' item 1');
  select pg_temp.add_item(category, category || ' inner', category || ' item 2');
  -- Would be refused if the inner spot were moved up on the way.
  insert into spots (household_id, category_id, name) values (pg_temp.val('h'), pg_temp.val(category), category || ' inner');
$$;

select pg_temp.fill('kitchen');
select lives_ok($$delete from categories where id = pg_temp.val('kitchen')$$, 'a category with inner spots can be deleted');
select is((select count(*) from items where category_id = pg_temp.val('kitchen')), 0::bigint, 'its items go with it');
select is((select count(*) from spots where category_id = pg_temp.val('kitchen')), 0::bigint, 'and so do its spots');

select pg_temp.login('d');
insert into ctx select 'old h', value from ctx where key = 'h';
update ctx set value = (select value from ctx where key = 'other') where key = 'h';
select pg_temp.fill('other_cat');
select lives_ok($$delete from households where id = pg_temp.val('other')$$, 'a household with inner spots can be deleted');
update ctx set value = (select value from ctx where key = 'old h') where key = 'h';

reset role;
select is((select count(*) from spots where household_id = pg_temp.val('other')), 0::bigint, 'its spots go with it');
select is((select count(*) from items where household_id = pg_temp.val('other')), 0::bigint, 'and so do its items');

alter table items
  drop constraint items_household_id_fkey,
  drop constraint items_household_id_category_id_fkey,
  add constraint items_household_id_fkey foreign key (household_id) references households on delete cascade,
  add constraint items_household_id_category_id_fkey
    foreign key (household_id, category_id) references categories (household_id, id) on delete cascade;
set local role authenticated;
select pg_temp.login('a');
insert into categories (household_id, name) values (pg_temp.val('h'), 'Garage');
insert into ctx select 'garage', id::text from categories where name = 'Garage';
select pg_temp.fill('garage');
select lives_ok($$delete from categories where id = pg_temp.val('garage')$$, 'a category can also be deleted when its spots go before its items');
select is((select count(*) from items where category_id = pg_temp.val('garage')), 0::bigint, 'with nothing left in it');
select pg_temp.fill('bathroom');
select lives_ok($$delete from households where id = pg_temp.val('h')$$, 'and so can a household');
reset role;
select is((select count(*) from spots where household_id = pg_temp.val('h')) + (select count(*) from items where household_id = pg_temp.val('h')), 0::bigint, 'with nothing left in it');

select * from finish();
rollback;
