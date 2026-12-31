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
grant all on ctx to authenticated, service_role;

create function pg_temp.login(letter text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-00000000000' || letter, 'role', 'authenticated')::text,
    true);
$$;
create function pg_temp.val(k text) returns uuid language sql as $$
  select value::uuid from ctx where key = k;
$$;
create function pg_temp.member(letter text) returns uuid language sql as $$
  select id from public.members
  where user_id = ('00000000-0000-0000-0000-00000000000' || letter)::uuid
    and household_id = (select value::uuid from ctx where key = 'h');
$$;
-- The server-side functions act on everyone, so checks on them leave out people who were already in the database.
create function pg_temp.is_test_user(id uuid) returns boolean language sql as $$
  select id::text like '00000000-0000-0000-0000-00000000000_';
$$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- Status, matching itemStatus in the app
create function pg_temp.status(tracking public.tracking_type, qty integer, have boolean, threshold integer, low boolean)
returns text language sql as $$
  select private.item_status(jsonb_populate_record(null::public.items, jsonb_build_object(
    'tracking_type', tracking, 'quantity', qty, 'in_stock', have, 'low_threshold', threshold, 'marked_low', low)));
$$;
select is(pg_temp.status('counter', 0, null, null, false), 'out', 'a counter at 0 is out');
select is(pg_temp.status('counter', 0, null, 2, true), 'out', 'out wins over low');
select is(pg_temp.status('counter', 2, null, 2, false), 'low', 'a counter at its threshold is low');
select is(pg_temp.status('counter', 3, null, 2, false), 'ok', 'a counter above its threshold is ok');
select is(pg_temp.status('counter', 1, null, null, false), 'ok', 'a counter with no threshold is ok');
select is(pg_temp.status('counter', 10, null, null, true), 'low', 'a counter marked low is low');
select is(pg_temp.status('yes_no', null, false, null, false), 'out', 'a yes/no set to no is out');
select is(pg_temp.status('yes_no', null, true, null, true), 'low', 'a yes/no marked low is low');
select is(pg_temp.status('yes_no', null, true, null, false), 'ok', 'a yes/no set to yes is ok');

-- A household with an owner (a), editor (b) and viewer (c), and a second household for the outsider (d)
set local role authenticated;
select pg_temp.login('a');
insert into ctx select 'h', create_household('Home', 'Olive')::text;
insert into ctx select 'code_e', (create_invite(pg_temp.val('h'), 'editor')).code;
insert into ctx select 'code_v', (create_invite(pg_temp.val('h'), 'viewer')).code;
insert into categories (household_id, name) values (pg_temp.val('h'), 'Kitchen');
insert into ctx select 'cat', id::text from categories;
insert into items (household_id, category_id, name, tracking_type, quantity, low_threshold)
  values (pg_temp.val('h'), pg_temp.val('cat'), 'Eggs', 'counter', 6, 2);
insert into items (household_id, category_id, name, tracking_type, in_stock)
  values (pg_temp.val('h'), pg_temp.val('cat'), 'Soap', 'yes_no', true);
insert into ctx select 'eggs', id::text from items where name = 'Eggs';
insert into ctx select 'soap', id::text from items where name = 'Soap';
select pg_temp.login('b');
select join_household((select value from ctx where key = 'code_e'), 'Ben');
select pg_temp.login('c');
select join_household((select value from ctx where key = 'code_v'), 'Cat');
select pg_temp.login('d');
insert into ctx select 'other', create_household('Elsewhere', 'Dan')::text;
insert into categories (household_id, name) values (pg_temp.val('other'), 'Shed');
insert into items (household_id, category_id, name, tracking_type, quantity)
  select pg_temp.val('other'), id, 'Nails', 'counter', 5 from categories where household_id = pg_temp.val('other');
insert into ctx select 'nails', id::text from items where name = 'Nails';

-- Following items
select pg_temp.login('c');
select lives_ok(
  format($$insert into item_notifications values (%L, %L)$$, pg_temp.member('c'), pg_temp.val('eggs')),
  'a viewer can follow an item');
select throws_ok(
  format($$insert into item_notifications values (%L, %L)$$, pg_temp.member('a'), pg_temp.val('soap')),
  '42501', null, 'nobody can follow an item for someone else');
select throws_ok(
  format($$insert into item_notifications values (%L, %L)$$, pg_temp.member('c'), pg_temp.val('nails')),
  '42501', null, 'nobody can follow another household''s item');
select pg_temp.login('a');
insert into item_notifications values (pg_temp.member('a'), pg_temp.val('eggs'));
insert into item_notifications values (pg_temp.member('a'), pg_temp.val('soap'));
select pg_temp.login('b');
insert into item_notifications values (pg_temp.member('b'), pg_temp.val('eggs'));
select is((select count(*)::integer from item_notifications), 1, 'members only see what they follow');
select pg_temp.login('d');
delete from item_notifications;
select pg_temp.login('a');
select is((select count(*)::integer from item_notifications), 2, 'and cannot unfollow for others');

-- Summary settings
select pg_temp.login('c');
select lives_ok(
  format($$insert into summary_settings (member_id, enabled, send_at, time_zone) values (%L, true, '07:45', 'America/Denver')$$, pg_temp.member('c')),
  'a viewer can set up a summary');
select throws_ok(
  format($$update summary_settings set send_at = '07:50' where member_id = %L$$, pg_temp.member('c')),
  '23514', null, 'times are in 15-minute steps');
select throws_ok(
  format($$update summary_settings set time_zone = 'Mars/Olympus' where member_id = %L$$, pg_temp.member('c')),
  '23514', null, 'time zones must be real');
select throws_ok(
  format($$update summary_settings set last_sent_on = current_date where member_id = %L$$, pg_temp.member('c')),
  '42501', null, 'members cannot mark a summary as sent');
select throws_ok(
  format($$insert into summary_settings (member_id, time_zone) values (%L, 'UTC')$$, pg_temp.member('a')),
  '42501', null, 'nobody can set up a summary for someone else');

-- Push tokens
select pg_temp.login('a');
select register_push_token('ExponentPushToken[phone-1]');
select register_push_token('ExponentPushToken[phone-1]');
select throws_ok($$select * from push_tokens$$, '42501', null, 'tokens cannot be read directly');
select throws_ok($$select register_push_token('not a token')$$, '23514', null, 'tokens must look like Expo tokens');
select pg_temp.login('b');
select unregister_push_token('ExponentPushToken[phone-1]');
reset role;
select is((select user_id from push_tokens where token = 'ExponentPushToken[phone-1]'),
  '00000000-0000-0000-0000-00000000000a'::uuid, 'only the owner of a token can remove it');
set local role authenticated;
select register_push_token('ExponentPushToken[phone-1]');
reset role;
select is((select user_id from push_tokens where token = 'ExponentPushToken[phone-1]'),
  '00000000-0000-0000-0000-00000000000b'::uuid, 'signing in as someone else moves the token to them');
select is(
  (select count(*)::integer from push_tokens where user_id = '00000000-0000-0000-0000-00000000000a'), 0,
  'and the previous person no longer has it');

-- Queuing status changes. Followers of Eggs: owner, editor, viewer. Of Soap: owner.
create function pg_temp.queued() returns text[] language sql as $$
  select coalesce(array_agg(right(user_id::text, 1) || ':' || status order by user_id, id), '{}')
  from private.notification_queue where pg_temp.is_test_user(user_id);
$$;
set local role authenticated;
select pg_temp.login('b');
select adjust_quantity(pg_temp.val('eggs'), -4);
reset role;
select is(pg_temp.queued(), array['a:low', 'c:low'], 'going low notifies followers, but not the member who changed it');
set local role authenticated;
select adjust_quantity(pg_temp.val('eggs'), -1);
reset role;
select is(pg_temp.queued(), array['a:low', 'c:low'], 'staying low does not notify again');
set local role authenticated;
select pg_temp.login('a');
update items set name = 'Brown eggs' where id = pg_temp.val('eggs');
select pg_temp.login('b');
select adjust_quantity(pg_temp.val('eggs'), -2);
reset role;
select is(pg_temp.queued(), array['a:low', 'a:out', 'c:low', 'c:out'], 'running out after being low notifies again');
set local role authenticated;
select adjust_quantity(pg_temp.val('eggs'), 6);
update items set in_stock = false where id = pg_temp.val('soap');
reset role;
select is(pg_temp.queued(), array['a:low', 'a:out', 'a:out', 'c:low', 'c:out'], 'restocking notifies nobody; other items notify their own followers');

-- Claiming queued notifications (the Edge Function's job)
set local role authenticated;
select throws_ok($$select * from claim_notifications()$$, '42501', null, 'members cannot claim notifications');
set local role service_role;
select results_eq(
  $$select right(user_id::text, 1), household_name, item_name, status from claim_notifications()
    where pg_temp.is_test_user(user_id)$$,
  $$values ('a', 'Home', 'Soap', 'out')$$,
  'claiming skips items restocked since they were queued');
reset role;
select is(pg_temp.queued(), '{}'::text[], 'and empties the queue');

set local role authenticated;
select pg_temp.login('b');
select adjust_quantity(pg_temp.val('eggs'), -4);
select adjust_quantity(pg_temp.val('eggs'), -2);
select pg_temp.login('c');
select leave_household(pg_temp.val('h'));
set local role service_role;
select results_eq(
  $$select right(user_id::text, 1), item_name, status from claim_notifications()$$,
  $$values ('a', 'Brown eggs', 'out')$$,
  'claiming keeps the latest status per item, and skips people who have left');

-- Daily summaries. The owner's and outsider's are due now in UTC; the editor's is due in an hour.
reset role;
insert into ctx select 'slot', (date_trunc('hour', now() at time zone 'UTC')
  + make_interval(mins => (extract(minute from now() at time zone 'UTC')::integer / 15) * 15))::time::text;
insert into summary_settings (member_id, enabled, send_at, time_zone)
  select id, true, (select value::time from ctx where key = 'slot')
    + case when user_id = '00000000-0000-0000-0000-00000000000b' then interval '1 hour' else interval '0' end,
    'UTC'
  from members where user_id in (
    '00000000-0000-0000-0000-00000000000a',
    '00000000-0000-0000-0000-00000000000b',
    '00000000-0000-0000-0000-00000000000d');
set local role authenticated;
select throws_ok($$select * from claim_due_summaries()$$, '42501', null, 'members cannot claim summaries');
set local role service_role;
select results_eq(
  $$select right(user_id::text, 1), household_name, out_items, low_items from claim_due_summaries()
    where pg_temp.is_test_user(user_id)$$,
  $$values ('a', 'Home', array['Brown eggs', 'Soap'], '{}'::text[])$$,
  'sends due summaries that have something to report, and not ones due later or with nothing to report');
select is((select count(*)::integer from claim_due_summaries()), 0, 'each summary is sent once a day');
reset role;
select is(
  (select count(*)::integer from summary_settings join members on members.id = member_id
    where last_sent_on is not null and pg_temp.is_test_user(user_id)), 2,
  'a summary with nothing to report still counts as sent for today');

-- A household with no items has nothing to report either. Its summary is the only one still due.
set local role authenticated;
select pg_temp.login('d');
insert into ctx select 'empty', create_household('Empty', 'Dan')::text;
reset role;
insert into summary_settings (member_id, enabled, send_at, time_zone)
  select id, true, (select value::time from ctx where key = 'slot'), 'UTC'
  from members where household_id = pg_temp.val('empty');
set local role service_role;
select is_empty(
  $$select household_name, out_items, low_items from claim_due_summaries()
    where household_id = pg_temp.val('empty')$$,
  'a household with no items gets no summary');
reset role;
select is(
  (select last_sent_on from summary_settings join members on members.id = member_id
    where household_id = pg_temp.val('empty')), (now() at time zone 'UTC')::date,
  'and its summary still counts as sent for today');

-- A summary that is switched off isn't sent. The owner's is due again, with the same items out as before,
-- so the setting is the only thing holding it back. Switching it on at the end shows that.
update summary_settings set enabled = false, last_sent_on = null where member_id = pg_temp.member('a');
set local role service_role;
select is_empty(
  $$select household_name, out_items, low_items from claim_due_summaries()
    where pg_temp.is_test_user(user_id)$$,
  'a summary that is switched off is not sent, even when it is due and has something to report');
reset role;
select is(
  (select last_sent_on from summary_settings where member_id = pg_temp.member('a')), null::date,
  'and it is not marked as sent');
update summary_settings set enabled = true where member_id = pg_temp.member('a');
set local role service_role;
select results_eq(
  $$select right(user_id::text, 1), household_name, out_items, low_items from claim_due_summaries()
    where pg_temp.is_test_user(user_id)$$,
  $$values ('a', 'Home', array['Brown eggs', 'Soap'], '{}'::text[])$$,
  'the same summary is sent once it is switched on');
reset role;

select * from finish();
rollback;
