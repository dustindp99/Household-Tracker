import type { Database } from './database.types';
import type { MemberRole } from './households';
import { supabase } from './supabase';

export type Category = Database['public']['Tables']['categories']['Row'];
export type Spot = Database['public']['Tables']['spots']['Row'];
export type Item = Database['public']['Tables']['items']['Row'];
export type TrackingType = Database['public']['Enums']['tracking_type'];

export function canEditItems(role: MemberRole | undefined): boolean {
  return role === 'owner' || role === 'editor';
}

// Whole numbers only, because the database stores counts as integers.
export function parseCount(text: string): number | null {
  const trimmed = text.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : null;
}

export type ItemStatus = 'out' | 'low' | 'ok';

type StockFields = Pick<Item, 'tracking_type' | 'quantity' | 'in_stock' | 'low_threshold' | 'marked_low'>;

// Derived, never stored. Out wins over low; a counter is low at or below its threshold.
export function itemStatus(item: StockFields): ItemStatus {
  const isOut = item.tracking_type === 'counter' ? (item.quantity ?? 0) <= 0 : !item.in_stock;
  if (isOut) return 'out';
  if (item.marked_low) return 'low';
  if (
    item.tracking_type === 'counter' &&
    item.low_threshold !== null &&
    (item.quantity ?? 0) <= item.low_threshold
  ) {
    return 'low';
  }
  return 'ok';
}

export type StockLevel = 'full' | 'half-full' | 'empty';

// How well stocked a household is. Half its items being low or out is enough to count as empty,
// and one with no items yet is neither full nor empty.
export function stockLevel(items: StockFields[]): StockLevel {
  if (items.length === 0) return 'half-full';
  const toBuy = items.filter((item) => itemStatus(item) !== 'ok').length;
  if (toBuy === 0) return 'full';
  return toBuy * 2 >= items.length ? 'empty' : 'half-full';
}

export function formatToBuy(toBuy: number): string {
  if (toBuy === 0) return 'All stocked';
  return toBuy === 1 ? '1 thing to buy' : `${toBuy} things to buy`;
}

export type GrocerySection = { category: Category; items: Item[] };

// Items that are out or low, grouped by category in the household's order, out before low.
export function groceryList(categories: Category[], items: Item[]): GrocerySection[] {
  const rank = { out: 0, low: 1, ok: 2 };
  return categories
    .map((category) => ({
      category,
      items: items
        .filter((item) => item.category_id === category.id && itemStatus(item) !== 'ok')
        .sort((a, b) => rank[itemStatus(a)] - rank[itemStatus(b)] || a.name.localeCompare(b.name)),
    }))
    .filter((section) => section.items.length > 0);
}

// How many items in a closed spot need attention, so nothing in it goes unnoticed.
export function countStatuses(items: Item[]): Record<ItemStatus, number> {
  const counts = { out: 0, low: 0, ok: 0 };
  for (const item of items) counts[itemStatus(item)] += 1;
  return counts;
}

export type OuterSpot = { spot: Spot; innerSpots: Spot[] };

// Spots with the ones inside them, in the order given. An inner spot whose outer one is missing, such
// as one that was just deleted, is listed on its own so that its items still show.
export function nestSpots(spots: Spot[]): OuterSpot[] {
  return spots
    .filter((spot) => !spots.some((other) => other.id === spot.parent_id))
    .map((spot) => ({ spot, innerSpots: spots.filter((other) => other.parent_id === spot.id) }));
}

export function formatItemCount(count: number): string {
  return count === 1 ? '1 item' : `${count} items`;
}

export function formatStock(item: Pick<Item, 'tracking_type' | 'quantity' | 'in_stock'>): string {
  if (item.tracking_type === 'counter') {
    return String(item.quantity);
  }
  return item.in_stock ? 'Yes' : 'No';
}

// Row-level security turns a forbidden update or delete into "0 rows changed" rather than an error.
function requireChange(rows: unknown[] | null) {
  if (!rows?.length) {
    throw { message: 'not_allowed' };
  }
}

export async function listCategories(householdId: string) {
  const { data, error } = await supabase
    .from('categories')
    .select('*')
    .eq('household_id', householdId)
    .order('sort_order')
    .order('name');
  if (error) throw error;
  return data;
}

export async function listSpots(householdId: string) {
  const { data, error } = await supabase
    .from('spots')
    .select('*')
    .eq('household_id', householdId)
    .order('name');
  if (error) throw error;
  return data;
}

export async function listItems(householdId: string) {
  const { data, error } = await supabase
    .from('items')
    .select('*')
    .eq('household_id', householdId)
    .order('name');
  if (error) throw error;
  return data;
}

export async function createCategory(householdId: string, name: string) {
  const { error } = await supabase
    .from('categories')
    .insert({ household_id: householdId, name: name.trim() });
  if (error) throw error;
}

export async function renameCategory(id: string, name: string) {
  const { data, error } = await supabase
    .from('categories')
    .update({ name: name.trim() })
    .eq('id', id)
    .select('id');
  if (error) throw error;
  requireChange(data);
}

export async function deleteCategory(id: string) {
  const { data, error } = await supabase.from('categories').delete().eq('id', id).select('id');
  if (error) throw error;
  requireChange(data);
}

export type NewSpot = {
  household_id: string;
  category_id: string;
  parent_id: string | null;
  name: string;
};

export async function createSpot(spot: NewSpot) {
  const { error } = await supabase.from('spots').insert({ ...spot, name: spot.name.trim() });
  if (error) throw error;
}

export type SpotChanges = { name: string; parent_id?: string | null };

export async function updateSpot(id: string, changes: SpotChanges) {
  const { data, error } = await supabase
    .from('spots')
    .update({ ...changes, name: changes.name.trim() })
    .eq('id', id)
    .select('id');
  if (error) throw error;
  requireChange(data);
}

// The database keeps the spot's items and inner spots, and moves them up one level.
export async function deleteSpot(id: string) {
  const { data, error } = await supabase.from('spots').delete().eq('id', id).select('id');
  if (error) throw error;
  requireChange(data);
}

export type NewItem = {
  household_id: string;
  category_id: string;
  spot_id: string | null;
  name: string;
  tracking_type: TrackingType;
  quantity: number | null;
  in_stock: boolean | null;
  low_threshold: number | null;
  marked_low: boolean;
};

export async function createItem(item: NewItem) {
  const { error } = await supabase.from('items').insert({ ...item, name: item.name.trim() });
  if (error) throw error;
}

export type ItemChanges = Partial<
  Pick<Item, 'category_id' | 'spot_id' | 'name' | 'quantity' | 'in_stock' | 'low_threshold' | 'marked_low'>
>;

export async function updateItem(id: string, changes: ItemChanges) {
  const { data, error } = await supabase
    .from('items')
    .update(changes.name === undefined ? changes : { ...changes, name: changes.name.trim() })
    .eq('id', id)
    .select('id');
  if (error) throw error;
  requireChange(data);
}

export async function deleteItem(id: string) {
  const { data, error } = await supabase.from('items').delete().eq('id', id).select('id');
  if (error) throw error;
  requireChange(data);
}

export async function adjustQuantity(id: string, delta: number) {
  const { data, error } = await supabase.rpc('adjust_quantity', { target_item: id, delta });
  if (error) throw error;
  return data;
}

export async function setInStock(id: string, inStock: boolean) {
  const { data, error } = await supabase
    .from('items')
    .update({ in_stock: inStock })
    .eq('id', id)
    .select('id');
  if (error) throw error;
  requireChange(data);
}
