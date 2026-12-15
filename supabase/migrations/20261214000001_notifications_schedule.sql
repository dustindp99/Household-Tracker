-- Runs the send-notifications Edge Function every 30 seconds, but only when there's something to
-- send. The function's address and the service role key are read from Vault, set once per
-- environment (see README, "Notifications"); until they are, this does nothing.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create function private.send_notifications()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  base_url text;
  service_key text;
begin
  if not exists (select 1 from private.notification_queue)
    and not exists (select 1 from public.summary_settings where private.summary_is_due(summary_settings)) then
    return;
  end if;

  select decrypted_secret into base_url from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into service_key from vault.decrypted_secrets where name = 'service_role_key';
  if base_url is null or service_key is null then
    return;
  end if;

  perform net.http_post(
    url := base_url || '/functions/v1/send-notifications',
    headers := jsonb_build_object('Authorization', 'Bearer ' || service_key),
    timeout_milliseconds := 10000
  );
end;
$$;

revoke all on function private.send_notifications() from public, anon, authenticated;

select cron.schedule('send-notifications', '30 seconds', 'select private.send_notifications()');
