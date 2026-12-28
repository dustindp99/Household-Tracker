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
grant all on ctx to authenticated;

create function pg_temp.login(letter text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-00000000000' || letter, 'role', 'authenticated')::text,
    true);
$$;
create function pg_temp.val(k text) returns uuid language sql as $$
  select value::uuid from ctx where key = k;
$$;
create function pg_temp.item(item_name text) returns public.items language sql as $$
  select * from public.items where name = item_name;
$$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select pg_temp.login('a');
insert into ctx select 'h', create_household('Home', 'Olive')::text;
insert into ctx select 'code_e', (create_invite(pg_temp.val('h'), 'editor')).code;
insert into ctx select 'code_v', (create_invite(pg_temp.val('h'), 'viewer')).code;
insert into categories (household_id, name) values (pg_temp.val('h'), 'Kitchen');
insert into ctx select 'cat', id::text from categories;
insert into items (household_id, category_id, name, tracking_type, quantity, marked_low)
  values (pg_temp.val('h'), pg_temp.val('cat'), 'Milk', 'counter', 0, false);
insert into items (household_id, category_id, name, tracking_type, quantity, marked_low)
  values (pg_temp.val('h'), pg_temp.val('cat'), 'Eggs', 'counter', 2, true);
insert into items (household_id, category_id, name, tracking_type, in_stock)
  values (pg_temp.val('h'), pg_temp.val('cat'), 'Dish soap', 'yes_no', false);
insert into ctx select 'milk', id::text from items where name = 'Milk';
insert into ctx select 'eggs', id::text from items where name = 'Eggs';
insert into ctx select 'soap', id::text from items where name = 'Dish soap';
select pg_temp.login('b');
select join_household((select value from ctx where key = 'code_e'), 'Ben');
select pg_temp.login('c');
select join_household((select value from ctx where key = 'code_v'), 'Cat');
select pg_temp.login('d');
insert into ctx select 'other', create_household('Elsewhere', 'Dan')::text;

-- Restocking existing items, remembering a hand-picked match, and adding a new item
select pg_temp.login('b');
select is(
  apply_import(pg_temp.val('h'), jsonb_build_array(
    jsonb_build_object('item_id', pg_temp.val('milk'), 'quantity', 2, 'alias', '  2% Milk   Gal '),
    jsonb_build_object('item_id', pg_temp.val('eggs'), 'quantity', 12),
    jsonb_build_object('item_id', pg_temp.val('milk'), 'quantity', 1),
    jsonb_build_object('item_id', pg_temp.val('soap'), 'quantity', 3),
    jsonb_build_object('quantity', 4, 'new_item',
      jsonb_build_object('category_id', pg_temp.val('cat'), 'name', ' Limes ', 'tracking_type', 'counter')),
    jsonb_build_object('quantity', 1, 'alias', 'foil', 'new_item',
      jsonb_build_object('category_id', pg_temp.val('cat'), 'name', 'Tin foil', 'tracking_type', 'yes_no'))
  )),
  6, 'an editor can import');
select is((pg_temp.item('Milk')).quantity, 3, 'counters gain what was bought, across repeated lines');
select is((pg_temp.item('Eggs')).quantity, 14, 'eggs too');
select is((pg_temp.item('Eggs')).marked_low, false, 'restocking clears a low mark');
select is((pg_temp.item('Dish soap')).in_stock, true, 'yes/no items become yes, whatever the quantity');
select is((pg_temp.item('Limes')).quantity, 4, 'new counters start with what was bought');
select is((pg_temp.item('Tin foil')).in_stock, true, 'new yes/no items start as yes');
select is((pg_temp.item('Milk')).updated_by, auth.uid(), 'records who imported');
select results_eq(
  $$select alias, (select name from items where id = item_id) from item_aliases order by alias$$,
  $$values ('2% milk gal', 'Milk'), ('foil', 'Tin foil')$$,
  'hand-picked matches are remembered, normalized');

select apply_import(pg_temp.val('h'), jsonb_build_array(
  jsonb_build_object('item_id', pg_temp.val('eggs'), 'quantity', 1, 'alias', '2% MILK GAL')));
select is((select name from items where id = (select item_id from item_aliases where alias = '2% milk gal')),
  'Eggs', 'matching a remembered line to a different item moves the alias');

-- All or nothing
select throws_ok(
  format($$select apply_import(%L, %L)$$, pg_temp.val('h'), jsonb_build_array(
    jsonb_build_object('item_id', pg_temp.val('milk'), 'quantity', 5),
    jsonb_build_object('item_id', gen_random_uuid(), 'quantity', 1))),
  'item_not_found', 'an item deleted since review fails the import');
select throws_ok(
  format($$select apply_import(%L, %L)$$, pg_temp.val('h'), jsonb_build_array(
    jsonb_build_object('item_id', pg_temp.val('milk'), 'quantity', 5),
    jsonb_build_object('quantity', 1, 'new_item',
      jsonb_build_object('category_id', pg_temp.val('cat'), 'name', 'limes', 'tracking_type', 'counter')))),
  '23505', null, 'a new item with a name already in use fails the import');
select is((pg_temp.item('Milk')).quantity, 3, 'and nothing from a failed import is kept');

-- Invalid lines
select throws_ok(format($$select apply_import(%L, '[]')$$, pg_temp.val('h')), 'invalid_import', 'an empty import is refused');
select throws_ok(
  format($$select apply_import(%L, %L)$$, pg_temp.val('h'),
    jsonb_build_array(jsonb_build_object('item_id', pg_temp.val('milk'), 'quantity', 0))),
  'invalid_import', 'quantities start at 1');
select throws_ok(
  format($$select apply_import(%L, %L)$$, pg_temp.val('h'),
    jsonb_build_array(jsonb_build_object('item_id', pg_temp.val('milk'), 'quantity', 1001))),
  'invalid_import', 'and stop at 1000');
select throws_ok(
  format($$select apply_import(%L, %L)$$, pg_temp.val('h'),
    jsonb_build_array(jsonb_build_object('quantity', 1))),
  'invalid_import', 'a line needs an item or a new item');

-- Who can import
select pg_temp.login('c');
select throws_ok(
  format($$select apply_import(%L, %L)$$, pg_temp.val('h'),
    jsonb_build_array(jsonb_build_object('item_id', pg_temp.val('milk'), 'quantity', 1))),
  'not_allowed', 'a viewer cannot import');
select is((select count(*)::integer from item_aliases), 2, 'but can read the household''s aliases');
select throws_ok($$insert into item_aliases values ((select value::uuid from ctx where key = 'h'), 'x', (select value::uuid from ctx where key = 'milk'))$$,
  '42501', null, 'aliases cannot be written directly');
select pg_temp.login('d');
select throws_ok(
  format($$select apply_import(%L, %L)$$, pg_temp.val('other'),
    jsonb_build_array(jsonb_build_object('item_id', pg_temp.val('milk'), 'quantity', 1))),
  'item_not_found', 'items from another household cannot be imported into yours');
select throws_ok(
  format($$select apply_import(%L, %L)$$, pg_temp.val('h'),
    jsonb_build_array(jsonb_build_object('item_id', pg_temp.val('milk'), 'quantity', 1))),
  'not_allowed', 'an outsider cannot import');
select is((select count(*)::integer from item_aliases), 0, 'or read aliases');

select * from finish();
rollback;
