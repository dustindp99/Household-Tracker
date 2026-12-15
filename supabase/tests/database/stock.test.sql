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
create function pg_temp.qty() returns integer language sql as $$
  select quantity from items where id = (select value::uuid from ctx where key = 'eggs');
$$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;

select pg_temp.login('a');
insert into ctx select 'h', create_household('Home', 'Olive')::text;
insert into ctx select 'code_e', (create_invite(pg_temp.val('h'), 'editor')).code;
insert into ctx select 'code_v', (create_invite(pg_temp.val('h'), 'viewer')).code;
insert into categories (household_id, name) values (pg_temp.val('h'), 'Kitchen');
insert into ctx select 'cat', id::text from categories;
insert into items (household_id, category_id, name, tracking_type, quantity)
  values (pg_temp.val('h'), pg_temp.val('cat'), 'Eggs', 'counter', 2);
insert into items (household_id, category_id, name, tracking_type, in_stock, marked_low)
  values (pg_temp.val('h'), pg_temp.val('cat'), 'Soap', 'yes_no', false, true);
insert into ctx select 'eggs', id::text from items where name = 'Eggs';
insert into ctx select 'soap', id::text from items where name = 'Soap';
select pg_temp.login('b');
select join_household((select value from ctx where key = 'code_e'), 'Ben');
select pg_temp.login('c');
select join_household((select value from ctx where key = 'code_v'), 'Cat');

-- Adjusting counters
select pg_temp.login('b');
select is(adjust_quantity(pg_temp.val('eggs'), 1), 3, 'editor can add one');
select is(adjust_quantity(pg_temp.val('eggs'), -5), 0, 'never goes below zero');
select is(pg_temp.qty(), 0, 'and the stored quantity is zero');
select throws_ok(format($$select adjust_quantity(%L, 0)$$, pg_temp.val('eggs')), 'invalid_delta', 'zero is refused');
select throws_ok(format($$select adjust_quantity(%L, 1001)$$, pg_temp.val('eggs')), 'invalid_delta', 'huge jumps are refused');
select throws_ok(format($$select adjust_quantity(%L, 1)$$, pg_temp.val('soap')), 'not_a_counter', 'yes/no items cannot be adjusted');
select is((select updated_by from items where id = pg_temp.val('eggs')), auth.uid(), 'records who adjusted it');

select pg_temp.login('c');
select throws_ok(format($$select adjust_quantity(%L, 1)$$, pg_temp.val('eggs')), 'not_allowed', 'viewer cannot adjust');
update items set in_stock = true where id = pg_temp.val('soap');
select pg_temp.login('d');
select throws_ok(format($$select adjust_quantity(%L, 1)$$, pg_temp.val('eggs')), 'not_allowed', 'outsider cannot adjust');
select throws_ok($$select adjust_quantity('00000000-0000-0000-0000-000000000000', 1)$$, 'not_allowed', 'unknown item gives the same error');

-- Restocking clears a manual low flag
select pg_temp.login('b');
select is((select in_stock from items where id = pg_temp.val('soap')), false, 'viewer could not toggle');
update items set marked_low = true where id = pg_temp.val('eggs');
select adjust_quantity(pg_temp.val('eggs'), 1);
select is((select marked_low from items where id = pg_temp.val('eggs')), false, 'adding stock clears low');
update items set marked_low = true where id = pg_temp.val('eggs');
select adjust_quantity(pg_temp.val('eggs'), -1);
select is((select marked_low from items where id = pg_temp.val('eggs')), true, 'using stock keeps low');
update items set in_stock = true where id = pg_temp.val('soap');
select is((select marked_low from items where id = pg_temp.val('soap')), false, 'restocking a yes/no item clears low');
update items set marked_low = false where id = pg_temp.val('eggs');
update items set marked_low = true, quantity = 5 where id = pg_temp.val('eggs');
select is((select marked_low from items where id = pg_temp.val('eggs')), true, 'setting low and stock together keeps low');

-- Live sync channel access
select ok(private.can_join_topic('household:' || pg_temp.val('h')), 'member can join their household channel');
select pg_temp.login('c');
select ok(private.can_join_topic('household:' || pg_temp.val('h')), 'viewer can join too');
select pg_temp.login('d');
select ok(not private.can_join_topic('household:' || pg_temp.val('h')), 'outsider cannot join');
select ok(not private.can_join_topic('household:not-a-uuid'), 'malformed topics are refused');
select ok(not coalesce(private.can_join_topic('other:' || pg_temp.val('h')), false), 'other topics are refused');

select * from finish();
rollback;
