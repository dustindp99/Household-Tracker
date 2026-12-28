// Sends queued status-change notifications and any daily summaries that are due.
// Called every 30 seconds by a pg_cron job (see the notifications_schedule migration), with the
// service role key. Anything claimed is sent once: if Expo can't be reached, those are dropped
// rather than retried, since a late "running low" is worth less than a duplicate is annoying.
import { createClient } from 'npm:@supabase/supabase-js@2';

import {
  changeMessages,
  chunk,
  deadTokens,
  type PushMessage,
  type PushTicket,
  type StatusChange,
  type Summary,
  summaryMessages,
} from './messages.ts';

const EXPO_PUSH_URL = Deno.env.get('EXPO_PUSH_URL') ?? 'https://exp.host/--/api/v2/push/send';

// The gateway has already checked the token's signature; this checks it's the service role.
function isServiceRole(request: Request): boolean {
  const token = request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return payload.role === 'service_role';
  } catch {
    return false;
  }
}

async function send(messages: PushMessage[]): Promise<{ sent: number; dead: string[] }> {
  let sent = 0;
  const dead: string[] = [];
  for (const batch of chunk(messages)) {
    const response = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(batch),
    });
    if (!response.ok) {
      console.error('Expo push failed', response.status, await response.text());
      continue;
    }
    const { data } = (await response.json()) as { data: PushTicket[] };
    sent += data.filter((ticket) => ticket.status === 'ok').length;
    dead.push(...deadTokens(batch, data));
  }
  return { sent, dead };
}

Deno.serve(async (request) => {
  if (!isServiceRole(request)) {
    return new Response('Forbidden', { status: 403 });
  }

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const [changes, summaries] = await Promise.all([
    supabase.rpc('claim_notifications'),
    supabase.rpc('claim_due_summaries'),
  ]);
  if (changes.error || summaries.error) {
    console.error('Claiming failed', changes.error ?? summaries.error);
    return Response.json({ error: 'claim_failed' }, { status: 500 });
  }

  const userIds = [
    ...new Set([...changes.data, ...summaries.data].map((row: { user_id: string }) => row.user_id)),
  ];
  const tokens = new Map<string, string[]>();
  if (userIds.length > 0) {
    const { data, error } = await supabase.from('push_tokens').select('token, user_id').in('user_id', userIds);
    if (error) {
      console.error('Loading tokens failed', error);
      return Response.json({ error: 'tokens_failed' }, { status: 500 });
    }
    for (const row of data) tokens.set(row.user_id, [...(tokens.get(row.user_id) ?? []), row.token]);
  }

  const messages = [
    ...changeMessages(changes.data as StatusChange[], tokens),
    ...summaryMessages(summaries.data as Summary[], tokens),
  ];
  const { sent, dead } = messages.length > 0 ? await send(messages) : { sent: 0, dead: [] };
  if (dead.length > 0) {
    await supabase.from('push_tokens').delete().in('token', dead);
  }

  return Response.json({ messages: messages.length, sent, removedTokens: dead.length });
});
