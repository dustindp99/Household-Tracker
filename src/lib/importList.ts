import type { Database, Json } from './database.types';
import type { Item, TrackingType } from './items';
import { supabase } from './supabase';

export type Alias = Pick<Database['public']['Tables']['item_aliases']['Row'], 'alias' | 'item_id'>;

export type ParsedLine = { text: string; name: string; quantity: number };

// The database takes at most 200 lines per import and 1000 of anything per line.
export const MAX_LINES = 200;
export const MAX_QUANTITY = 1000;

// List markers: "-", "*", "•", "+", checkboxes "[ ]" / "[x]", and numbering like "1." or "2)".
const MARKER = /^\s*(?:[-*•+]|\[[ xX]?\]|\d+[.)])(?:\s+|$)/;
const UNITS = 'lbs?|pounds?|oz|ounces?|kg|g|grams?|l|liters?|litres?|ml|gal|gallons?|qt|quarts?|pt|pints?';
// A measured amount ("2 lb chicken", "1.5kg of rice", "chicken 2 lb") counts as one package.
const LEADING_UNIT = new RegExp(`^\\d+(?:\\.\\d+)?\\s*(?:${UNITS})\\.?\\s+(?:of\\s+)?(.+)$`, 'i');
const TRAILING_UNIT = new RegExp(`^(.+?)\\s+\\d+(?:\\.\\d+)?\\s*(?:${UNITS})\\.?$`, 'i');
// "2 milk", "2x milk", "2 x milk". Needs a space, so "7up" stays a name.
const LEADING_COUNT = /^(\d+)(?:\s*[x×])?\s+(.+)$/i;
// "milk x2", "milk x 2", "eggs (12)", "milk 2"
const TRAILING_COUNT = /^(.+?)\s*(?:[x×]\s*(\d+)|\((\d+)\)|\s(\d+))$/i;

function clean(name: string): string {
  return name.replace(/\s+/g, ' ').replace(/^[\s,;:]+|[\s,;:.]+$/g, '');
}

export function parseLine(text: string): ParsedLine | null {
  let rest = text.trim();
  while (MARKER.test(rest)) rest = rest.replace(MARKER, '');

  let quantity = 1;
  let match: RegExpMatchArray | null;
  if ((match = rest.match(LEADING_UNIT))) {
    rest = match[1];
  } else if ((match = rest.match(TRAILING_UNIT))) {
    rest = match[1];
  } else if ((match = rest.match(LEADING_COUNT))) {
    quantity = Number(match[1]);
    rest = match[2];
  } else if ((match = rest.match(TRAILING_COUNT))) {
    quantity = Number(match[2] ?? match[3] ?? match[4]);
    rest = match[1];
  }

  const name = clean(rest);
  if (!/[\p{L}\p{N}]/u.test(name)) return null;
  return { text: text.trim(), name, quantity: Math.min(Math.max(quantity, 1), MAX_QUANTITY) };
}

export function parseList(text: string): ParsedLine[] {
  return text
    .split(/\r?\n/)
    .map(parseLine)
    .filter((line): line is ParsedLine => line !== null);
}

// Same as the database's alias normalization: trimmed, single spaces, lower case.
export function normalize(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

// Rough English singular, so "Eggs" matches "egg" and "Berries" matches "berry".
function singular(name: string): string {
  if (/ies$/.test(name)) return name.replace(/ies$/, 'y');
  if (/(s|x|z|ch|sh|o)es$/.test(name)) return name.replace(/es$/, '');
  if (/[^s]s$/.test(name)) return name.slice(0, -1);
  return name;
}

export type Match = { itemId: string; how: 'name' | 'alias' } | null;

// An exact name first, then a remembered alias, then singular/plural. A name shared by items in
// different categories isn't matched, so the member picks the right one.
export function matchLine(name: string, items: Item[], aliases: Alias[]): Match {
  const wanted = normalize(name);
  const only = (found: Item[]) => (found.length === 1 ? found[0].id : null);

  const byName = items.filter((item) => normalize(item.name) === wanted);
  if (byName.length > 0) {
    const id = only(byName);
    return id ? { itemId: id, how: 'name' } : null;
  }

  const alias = aliases.find((candidate) => candidate.alias === wanted);
  if (alias && items.some((item) => item.id === alias.item_id)) {
    return { itemId: alias.item_id, how: 'alias' };
  }

  const id = only(items.filter((item) => singular(normalize(item.name)) === singular(wanted)));
  return id ? { itemId: id, how: 'name' } : null;
}

export type Choice =
  | { kind: 'item'; itemId: string; picked: boolean }
  | { kind: 'new'; name: string; categoryId: string; trackingType: TrackingType }
  | { kind: 'skip' };

export type ReviewLine = { key: string; text: string; name: string; quantity: string; choice: Choice };

export function reviewLines(text: string, items: Item[], aliases: Alias[]): ReviewLine[] {
  return parseList(text).map((line, index) => {
    const match = matchLine(line.name, items, aliases);
    return {
      key: String(index),
      text: line.text,
      name: line.name,
      quantity: String(line.quantity),
      choice: match ? { kind: 'item', itemId: match.itemId, picked: false } : { kind: 'skip' },
    };
  });
}

export type ImportLine = {
  quantity: number;
  alias: string | null;
  item_id?: string;
  new_item?: { category_id: string; name: string; tracking_type: TrackingType };
};

// Quantity as typed in review: a whole number from 1 to 1000, or null.
export function parseQuantity(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return value >= 1 && value <= MAX_QUANTITY ? value : null;
}

// What gets sent to apply_import. A line's text is remembered whenever the member chose its item
// by hand, or named a new item differently from the line, unless it's already the item's name.
export function importPayload(lines: ReviewLine[], items: Item[]): ImportLine[] {
  return lines.flatMap((line): ImportLine[] => {
    const { choice } = line;
    if (choice.kind === 'skip') return [];
    const quantity = parseQuantity(line.quantity) ?? 1;
    if (choice.kind === 'item') {
      const item = items.find((candidate) => candidate.id === choice.itemId);
      const remember = choice.picked && item && normalize(item.name) !== normalize(line.name);
      return [{ item_id: choice.itemId, quantity, alias: remember ? line.name : null }];
    }
    const name = choice.name.trim();
    return [
      {
        new_item: { category_id: choice.categoryId, name, tracking_type: choice.trackingType },
        quantity,
        alias: normalize(name) !== normalize(line.name) ? line.name : null,
      },
    ];
  });
}

export async function listAliases(householdId: string): Promise<Alias[]> {
  const { data, error } = await supabase
    .from('item_aliases')
    .select('alias, item_id')
    .eq('household_id', householdId);
  if (error) throw error;
  return data;
}

export async function applyImport(householdId: string, lines: ImportLine[]) {
  const { data, error } = await supabase.rpc('apply_import', {
    target_household: householdId,
    lines: lines as unknown as Json,
  });
  if (error) throw error;
  return data;
}
