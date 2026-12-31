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
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;

-- Household with an editor and a viewer, and a second household owned by the outsider.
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
insert into spots (household_id, category_id, name) values (pg_temp.val('other'), pg_temp.val('other_cat'), 'Other box');
insert into ctx select 'other_spot', id::text from spots where name = 'Other box';

-- Editors can write
select pg_temp.login('b');
insert into categories (household_id, name) values (pg_temp.val('h'), 'Kitchen'), (pg_temp.val('h'), 'Bathroom');
insert into ctx select 'kitchen', id::text from categories where name = 'Kitchen';
insert into ctx select 'bathroom', id::text from categories where name = 'Bathroom';
select lives_ok(format($$insert into spots (household_id, category_id, name) values (%L, %L, 'Fridge')$$, pg_temp.val('h'), pg_temp.val('kitchen')), 'editor can add a spot');
insert into spots (household_id, category_id, name) values
  (pg_temp.val('h'), pg_temp.val('kitchen'), 'Cupboard'),
  (pg_temp.val('h'), pg_temp.val('bathroom'), 'Cabinet');
insert into ctx select 'fridge', id::text from spots where name = 'Fridge';
insert into ctx select 'cupboard', id::text from spots where name = 'Cupboard';
insert into ctx select 'cabinet', id::text from spots where name = 'Cabinet';
select lives_ok($$update spots set name = 'Pantry' where name = 'Cupboard'$$, 'editor can rename a spot');
select is((select name from spots where id = pg_temp.val('cupboard')), 'Pantry', 'and the new name is kept');
select lives_ok(format($$insert into items (household_id, category_id, spot_id, name, tracking_type, quantity) values (%L, %L, %L, 'Eggs', 'counter', 6)$$, pg_temp.val('h'), pg_temp.val('kitchen'), pg_temp.val('fridge')), 'editor can add an item in a spot');
select lives_ok(format($$insert into items (household_id, category_id, name, tracking_type, quantity) values (%L, %L, 'Towels', 'counter', 6)$$, pg_temp.val('h'), pg_temp.val('kitchen')), 'an item does not need a spot');
insert into ctx select 'eggs', id::text from items where name = 'Eggs';

-- Names
select throws_ok(format($$insert into spots (household_id, category_id, name) values (%L, %L, ' FRIDGE ')$$, pg_temp.val('h'), pg_temp.val('kitchen')), '23505', null, 'spot names are unique within a category');
select lives_ok(format($$insert into spots (household_id, category_id, name) values (%L, %L, 'Fridge')$$, pg_temp.val('h'), pg_temp.val('bathroom')), 'but another category can use the same name');
select throws_ok(format($$insert into spots (household_id, category_id, name) values (%L, %L, '  ')$$, pg_temp.val('h'), pg_temp.val('kitchen')), '23514', null, 'a spot needs a name');
select throws_ok(format($$insert into items (household_id, category_id, name, tracking_type, quantity) values (%L, %L, 'eggs', 'counter', 1)$$, pg_temp.val('h'), pg_temp.val('kitchen')), '23505', null, 'item names are unique within a category, whichever spot they are in');

-- Spots and their items stay within one category and household
select throws_ok(format($$insert into spots (household_id, category_id, name) values (%L, %L, 'Sneaky')$$, pg_temp.val('h'), pg_temp.val('other_cat')), '23503', null, 'a spot cannot be in another household''s category');
select throws_ok(format($$update spots set category_id = %L where id = %L$$, pg_temp.val('bathroom'), pg_temp.val('fridge')), '42501', null, 'a spot cannot move to another category');
select throws_ok(format($$update items set spot_id = %L where name = 'Eggs'$$, pg_temp.val('cabinet')), '23503', null, 'an item cannot be in a spot from another category');
select throws_ok(format($$update items set spot_id = %L where name = 'Eggs'$$, pg_temp.val('other_spot')), '23503', null, 'or from another household');
select throws_ok(format($$insert into items (household_id, category_id, spot_id, name, tracking_type, quantity) values (%L, %L, %L, 'Soap', 'counter', 1)$$, pg_temp.val('h'), pg_temp.val('kitchen'), pg_temp.val('cabinet')), '23503', null, 'a new item cannot be in a spot from another category');
select throws_ok(format($$insert into items (household_id, category_id, spot_id, name, tracking_type, quantity) values (%L, %L, %L, 'Soap', 'counter', 1)$$, pg_temp.val('h'), pg_temp.val('kitchen'), pg_temp.val('other_spot')), '23503', null, 'or from another household');
select throws_ok(format($$update items set category_id = %L, spot_id = %L where name = 'Eggs'$$, pg_temp.val('bathroom'), pg_temp.val('other_spot')), '23503', null, 'even when it changes category at the same time');

-- App version 1.0.0 sends the category with every save, and never a spot
select lives_ok(format($$update items set name = 'Large eggs', category_id = %L, low_threshold = 2 where id = %L$$, pg_temp.val('kitchen'), pg_temp.val('eggs')), '1.0.0 can rename an item that is in a spot');
select is((select spot_id from items where id = pg_temp.val('eggs')), pg_temp.val('fridge'), 'and the item stays in its spot');
select lives_ok(format($$update items set name = 'Large eggs', category_id = %L, low_threshold = 2 where id = %L$$, pg_temp.val('bathroom'), pg_temp.val('eggs')), '1.0.0 can move an item that is in a spot');
select results_eq(format($$select category_id, spot_id from items where id = %L$$, pg_temp.val('eggs')), format($$select %L::uuid, null::uuid$$, pg_temp.val('bathroom')), 'and its old spot is cleared');
select lives_ok(format($$update items set category_id = %L, spot_id = %L where id = %L$$, pg_temp.val('kitchen'), pg_temp.val('fridge'), pg_temp.val('eggs')), 'an item can move straight into a spot in another category');
select is((select spot_id from items where id = pg_temp.val('eggs')), pg_temp.val('fridge'), 'and that spot is kept');

-- Viewers are read-only
select pg_temp.login('c');
select is((select count(*) from spots), 4::bigint, 'viewer can read spots');
select throws_ok(format($$insert into spots (household_id, category_id, name) values (%L, %L, 'Nope')$$, pg_temp.val('h'), pg_temp.val('kitchen')), '42501', null, 'viewer cannot add a spot');
update spots set name = 'Nope';
delete from spots;
update items set spot_id = null;
select is((select count(*) from spots where name <> 'Nope'), 4::bigint, 'viewer cannot rename or delete spots');
select is((select spot_id from items where id = pg_temp.val('eggs')), pg_temp.val('fridge'), 'or take an item out of one');

-- Outsiders see and touch nothing
select pg_temp.login('d');
select is((select count(*) from spots where household_id = pg_temp.val('h')), 0::bigint, 'outsider sees no spots');
select throws_ok(format($$insert into spots (household_id, category_id, name) values (%L, %L, 'Nope')$$, pg_temp.val('h'), pg_temp.val('kitchen')), '42501', null, 'outsider cannot add a spot');
update spots set name = 'Nope' where id = pg_temp.val('fridge');
delete from spots where id = pg_temp.val('fridge');
select pg_temp.login('b');
select is((select name from spots where id = pg_temp.val('fridge')), 'Fridge', 'outsider cannot rename or delete a spot');

-- Former members lose access
select pg_temp.login('a');
insert into ctx select 'code_f', (create_invite(pg_temp.val('h'), 'editor')).code;
select pg_temp.login('d');
select join_household((select value from ctx where key = 'code_f'), 'Dan');
select is((select count(*) from spots where household_id = pg_temp.val('h')), 4::bigint, 'someone who joins can read spots');
select leave_household(pg_temp.val('h'));
select is((select count(*) from spots where household_id = pg_temp.val('h')), 0::bigint, 'former member sees no spots');
select throws_ok(format($$insert into spots (household_id, category_id, name) values (%L, %L, 'Nope')$$, pg_temp.val('h'), pg_temp.val('kitchen')), '42501', null, 'former member cannot add a spot');
update spots set name = 'Nope' where id = pg_temp.val('fridge');
delete from spots where id = pg_temp.val('cupboard');
select pg_temp.login('b');
select is((select name from spots where id = pg_temp.val('fridge')), 'Fridge', 'former member cannot rename a spot');
select is((select count(*) from spots where id = pg_temp.val('cupboard')), 1::bigint, 'or delete one');

-- Signed-out people have no access at all
reset role;
grant all on ctx to anon;
grant execute on all functions in schema pg_temp to anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
set local role anon;
select throws_ok('select * from spots', '42501', 'permission denied for table spots', 'signed-out people cannot read spots');
select throws_ok(format($$insert into spots (household_id, category_id, name) values (%L, %L, 'Nope')$$, pg_temp.val('h'), pg_temp.val('kitchen')), '42501', 'permission denied for table spots', 'or add one');
select throws_ok($$update spots set name = 'Nope'$$, '42501', 'permission denied for table spots', 'or rename one');
select throws_ok('delete from spots', '42501', 'permission denied for table spots', 'or delete one');
set local role authenticated;
select pg_temp.login('b');

-- Live sync. Messages can't be read back here, so this checks the trigger that sends them.
select is(
  (select pg_get_triggerdef(oid) from pg_trigger where tgrelid = 'public.spots'::regclass and tgname = 'announce_change' and tgenabled = 'O'),
  'CREATE TRIGGER announce_change AFTER INSERT OR DELETE OR UPDATE ON public.spots FOR EACH ROW EXECUTE FUNCTION private.announce_change()',
  'every change to spots is announced');

-- An import restocks an item without moving it
select apply_import(pg_temp.val('h'), jsonb_build_array(jsonb_build_object('item_id', pg_temp.val('eggs'), 'quantity', 2)));
select is((select spot_id from items where id = pg_temp.val('eggs')), pg_temp.val('fridge'), 'an imported item stays in its spot');

-- Deleting
select lives_ok($$delete from items where name = 'Large eggs'$$, 'the last item in a spot can be deleted');
select is((select count(*) from spots where id = pg_temp.val('fridge')), 1::bigint, 'and the spot stays');
insert into items (household_id, category_id, spot_id, name, tracking_type, quantity) values
  (pg_temp.val('h'), pg_temp.val('kitchen'), pg_temp.val('fridge'), 'Milk', 'counter', 1),
  (pg_temp.val('h'), pg_temp.val('kitchen'), pg_temp.val('cupboard'), 'Rice', 'counter', 1);
select lives_ok(format($$delete from spots where id = %L$$, pg_temp.val('fridge')), 'editor can delete a spot');
select results_eq($$select category_id, spot_id from items where name = 'Milk'$$, format($$select %L::uuid, null::uuid$$, pg_temp.val('kitchen')), 'its items stay in the category');
select is((select spot_id from items where name = 'Rice'), pg_temp.val('cupboard'), 'and items in other spots are left alone');
select lives_ok($$delete from categories where name = 'Kitchen'$$, 'a category with spots can be deleted');
select is((select count(*) from items), 0::bigint, 'its items go with it, in spots or not');
select is((select count(*) from spots where category_id = pg_temp.val('kitchen')), 0::bigint, 'and so do its spots');
select pg_temp.login('a');
insert into items (household_id, category_id, spot_id, name, tracking_type, quantity)
  values (pg_temp.val('h'), pg_temp.val('bathroom'), pg_temp.val('cabinet'), 'Soap', 'counter', 1);
select lives_ok(format($$delete from households where id = %L$$, pg_temp.val('h')), 'a household with items in spots can be deleted');

select * from finish();
rollback;
