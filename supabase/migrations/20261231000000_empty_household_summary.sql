-- A household with no items has nothing to report, so its daily summary isn't sent. The left join
-- this replaces gave such a household one blank row, which private.item_status counts as out.
-- Its summary is still marked as sent today. Replacing the function keeps its permissions.
create or replace function public.claim_due_summaries()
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
    join public.items on items.household_id = members.household_id
    group by members.user_id, members.household_id, households.name
  )
  select user_id, household_id, household_name,
    coalesce(out_items, '{}'), coalesce(low_items, '{}')
  from report
  where out_items is not null or low_items is not null;
$$;
