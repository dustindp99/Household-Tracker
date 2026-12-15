// Turns claimed notifications and summaries into Expo push messages. No Deno or npm imports, so
// Node's test runner can load it directly (see messages.test.ts).

export type StatusChange = {
  user_id: string;
  household_id: string;
  household_name: string;
  item_name: string;
  status: 'low' | 'out';
};

export type Summary = {
  user_id: string;
  household_id: string;
  household_name: string;
  out_items: string[];
  low_items: string[];
};

export type PushMessage = {
  to: string;
  title: string;
  body: string;
  sound: 'default';
  data: { householdId: string; screen: 'grocery' };
};

type Tokens = Map<string, string[]>;

const MAX_NAMES = 3;

// "Milk", "Milk and Eggs", "Milk, Eggs and Bread", "Milk, Eggs, Bread and 2 more"
export function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length <= MAX_NAMES) {
    return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  }
  return `${names.slice(0, MAX_NAMES).join(', ')} and ${names.length - MAX_NAMES} more`;
}

function sentence(names: string[], singular: string, plural: string): string | null {
  if (names.length === 0) return null;
  const verb = names.length === 1 ? singular : plural;
  return `${listNames(names)} ${verb}.`;
}

export function describeChanges(outItems: string[], lowItems: string[]): string {
  return [
    sentence(outItems, 'ran out', 'ran out'),
    sentence(lowItems, 'is running low', 'are running low'),
  ]
    .filter(Boolean)
    .join(' ');
}

export function describeSummary(outItems: string[], lowItems: string[]): string {
  return [
    outItems.length > 0 ? `Out: ${listNames(outItems)}.` : null,
    lowItems.length > 0 ? `Low: ${listNames(lowItems)}.` : null,
  ]
    .filter(Boolean)
    .join(' ');
}

function toEachPhone(userId: string, tokens: Tokens, message: Omit<PushMessage, 'to'>): PushMessage[] {
  return (tokens.get(userId) ?? []).map((to) => ({ to, ...message }));
}

// One notification per person per household, however many items changed.
export function changeMessages(changes: StatusChange[], tokens: Tokens): PushMessage[] {
  const groups = new Map<string, StatusChange[]>();
  for (const change of changes) {
    const key = `${change.user_id}:${change.household_id}`;
    groups.set(key, [...(groups.get(key) ?? []), change]);
  }
  return [...groups.values()].flatMap((group) => {
    const { user_id, household_id, household_name } = group[0];
    const names = (status: StatusChange['status']) =>
      group.filter((change) => change.status === status).map((change) => change.item_name);
    return toEachPhone(user_id, tokens, {
      title: household_name,
      body: describeChanges(names('out'), names('low')),
      sound: 'default',
      data: { householdId: household_id, screen: 'grocery' },
    });
  });
}

export function summaryMessages(summaries: Summary[], tokens: Tokens): PushMessage[] {
  return summaries.flatMap((summary) =>
    toEachPhone(summary.user_id, tokens, {
      title: `${summary.household_name}: today's list`,
      body: describeSummary(summary.out_items, summary.low_items),
      sound: 'default',
      data: { householdId: summary.household_id, screen: 'grocery' },
    }),
  );
}

// Expo accepts at most 100 messages per request.
export function chunk<T>(values: T[], size = 100): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < values.length; i += size) chunks.push(values.slice(i, i + size));
  return chunks;
}

export type PushTicket = { status: 'ok' | 'error'; details?: { error?: string } };

// Tokens Expo says no longer reach a phone (app uninstalled, notifications revoked).
export function deadTokens(messages: PushMessage[], tickets: PushTicket[]): string[] {
  return tickets.flatMap((ticket, index) =>
    ticket.status === 'error' && ticket.details?.error === 'DeviceNotRegistered' ? [messages[index].to] : [],
  );
}
