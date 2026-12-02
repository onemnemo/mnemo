/**
 * Cells of a database row: `{"t": tag, "v": value}`, keyed by property id in the row's values.
 * Pure: no React, no HTTP client. The C# codec follows the same rules and both read
 * `fixtures/value-vectors.json`.
 *
 * A cell this build cannot read as its tag says (an unknown tag, a missing key, a value that
 * breaks the tag's rule) is `raw`: kept as found, written back unchanged, shown read only.
 */

import { type DateValue, encodeDateValue, parseDateValue } from './date';

type Extra = Readonly<Record<string, unknown>>;

export type TextTag = 'text' | 'url' | 'email' | 'phone';
export type OptionTag = 'select' | 'status';

export type CellValue =
  | { readonly kind: 'text'; readonly tag: TextTag; readonly value: string; readonly extra?: Extra }
  | { readonly kind: 'number'; readonly value: number; readonly extra?: Extra }
  | { readonly kind: 'option'; readonly tag: OptionTag; readonly optionId: string; readonly extra?: Extra }
  | { readonly kind: 'multi'; readonly optionIds: readonly string[]; readonly extra?: Extra }
  | { readonly kind: 'date'; readonly value: DateValue; readonly extra?: Extra }
  | { readonly kind: 'check'; readonly value: boolean; readonly extra?: Extra }
  | { readonly kind: 'ref'; readonly noteIds: readonly string[]; readonly extra?: Extra }
  | { readonly kind: 'raw'; readonly json: unknown };

type TypedCell = Exclude<CellValue, { kind: 'raw' }>;
type WithoutExtra<T> = T extends unknown ? Omit<T, 'extra'> : never;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asStrings(value: unknown, distinct: boolean): string[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const items: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      return null;
    }
    items.push(item);
  }
  return distinct && new Set(items).size !== items.length ? null : items;
}

function decodeValue(tag: string, v: unknown): WithoutExtra<TypedCell> | null {
  switch (tag) {
    case 'text':
    case 'url':
    case 'email':
    case 'phone':
      return typeof v === 'string' ? { kind: 'text', tag, value: v } : null;
    case 'number':
      return typeof v === 'number' && Number.isFinite(v) ? { kind: 'number', value: v } : null;
    case 'select':
    case 'status':
      return typeof v === 'string' ? { kind: 'option', tag, optionId: v } : null;
    case 'multi': {
      const ids = asStrings(v, true);
      return ids ? { kind: 'multi', optionIds: ids } : null;
    }
    case 'date': {
      const date = parseDateValue(v);
      return date ? { kind: 'date', value: date } : null;
    }
    case 'check':
      return typeof v === 'boolean' ? { kind: 'check', value: v } : null;
    case 'ref': {
      const ids = asStrings(v, false);
      return ids ? { kind: 'ref', noteIds: ids } : null;
    }
    default:
      return null;
  }
}

/** Reads one cell. Anything that is not a well-formed cell of a known tag comes back as `raw`. */
export function decodeCell(json: unknown): CellValue {
  const raw: CellValue = { kind: 'raw', json };
  if (!isObject(json) || typeof json.t !== 'string' || !('v' in json)) {
    return raw;
  }
  const decoded = decodeValue(json.t, json.v);
  if (!decoded) {
    return raw;
  }
  const extraEntries = Object.entries(json).filter(([key]) => key !== 't' && key !== 'v');
  return extraEntries.length > 0 ? { ...decoded, extra: Object.fromEntries(extraEntries) } : decoded;
}

function tagOf(cell: TypedCell): string {
  switch (cell.kind) {
    case 'text':
    case 'option':
      return cell.tag;
    default:
      return cell.kind;
  }
}

function valueOf(cell: TypedCell): unknown {
  switch (cell.kind) {
    case 'text':
    case 'number':
    case 'check':
      return cell.value;
    case 'option':
      return cell.optionId;
    case 'multi':
      return cell.optionIds;
    case 'ref':
      return cell.noteIds;
    case 'date':
      return encodeDateValue(cell.value);
  }
}

/** The JSON of a cell. A raw cell is returned unchanged. Raw cells are read only and are never sent. */
export function encodeCell(cell: CellValue): unknown {
  if (cell.kind === 'raw') {
    return cell.json;
  }
  return { t: tagOf(cell), v: valueOf(cell), ...cell.extra };
}

/** The text the server writes for a number: shortest digits that read back to the same value, and `0` for negative zero (`1e+21` for a large one). */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) {
    throw new RangeError('Only a finite number can be stored.');
  }
  return String(value);
}

/**
 * The canonical text of a cell. The `t` and `v` keys and a number in `v` match what the host writes.
 * Unknown keys, numbers inside them, and characters the two serializers escape differently may not.
 */
export function stringifyCell(cell: CellValue): string {
  return JSON.stringify(encodeCell(cell));
}

/** True when the cell holds nothing: an empty string, an empty list, an unchecked box. */
export function isEmptyCell(cell: CellValue): boolean {
  switch (cell.kind) {
    case 'text':
      return cell.value === '';
    case 'option':
      return cell.optionId === '';
    case 'multi':
      return cell.optionIds.length === 0;
    case 'ref':
      return cell.noteIds.length === 0;
    case 'check':
      return !cell.value;
    default:
      return false;
  }
}
