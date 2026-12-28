import { supabase } from './supabase';

export type SummarySettings = { enabled: boolean; send_at: string; time_zone: string };

export const DEFAULT_SEND_AT = '08:00';

// The phone's time zone, e.g. "America/Denver". Saved with the summary so it arrives at local time.
export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

// "08:15:00" or "08:15" -> minutes since midnight, and back.
export function toMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

export function fromMinutes(total: number): string {
  const wrapped = ((total % 1440) + 1440) % 1440;
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(Math.floor(wrapped / 60))}:${pad(wrapped % 60)}`;
}

// "08:15" -> "8:15 AM" (or "08:15" where the phone uses a 24-hour clock).
export function formatTime(time: string): string {
  const minutes = toMinutes(time);
  const date = new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60);
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export async function listFollowedItems(memberId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('item_notifications')
    .select('item_id')
    .eq('member_id', memberId);
  if (error) throw error;
  return data.map((row) => row.item_id);
}

export async function setFollowing(memberId: string, itemId: string, follow: boolean) {
  const { error } = follow
    ? await supabase.from('item_notifications').insert({ member_id: memberId, item_id: itemId })
    : await supabase
        .from('item_notifications')
        .delete()
        .eq('member_id', memberId)
        .eq('item_id', itemId);
  // Already following (a double tap, or another phone): the outcome is what was asked for.
  if (error && error.code !== '23505') throw error;
}

export async function getSummarySettings(memberId: string): Promise<SummarySettings | null> {
  const { data, error } = await supabase
    .from('summary_settings')
    .select('enabled, send_at, time_zone')
    .eq('member_id', memberId)
    .maybeSingle();
  if (error) throw error;
  return data && { ...data, send_at: data.send_at.slice(0, 5) };
}

// Update if there's a row, insert if not. Not an upsert, because members can't change member_id.
export async function saveSummarySettings(memberId: string, settings: SummarySettings) {
  const { data, error } = await supabase
    .from('summary_settings')
    .update(settings)
    .eq('member_id', memberId)
    .select('member_id');
  if (error) throw error;
  if (data.length > 0) return;
  const inserted = await supabase.from('summary_settings').insert({ member_id: memberId, ...settings });
  if (inserted.error) throw inserted.error;
}
