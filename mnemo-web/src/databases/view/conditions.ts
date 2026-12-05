/**
 * Filter conditions per property type. A filter is stored as a condition name and a JSON value; the
 * shape of the value depends on the type. `compileFilter` returns a predicate, or null when the filter
 * is inactive: a condition the type does not offer, a missing or wrongly shaped value, a deleted or
 * unknown property. An inactive filter keeps every row. Cells are read through the registry, so a cell
 * converted to the property's current type filters as that type.
 */

import { type DateValue, dayOf, instantOf, parseDateValue } from '../model/date';
import { read, readInstant, type ReadableRow, specOf } from '../model/registry';
import type { Property, ViewFilter } from '../model/schema';
import { foldText, isEmptyFor, resolveLocale } from './values';

export interface FilterContext {
  /** IANA zone of the viewer; the day a timed value falls on depends on it. */
  readonly zone: string;
  readonly locale: string;
}

export type RowPredicate = (row: ReadableRow) => boolean;

const EMPTY_CONDITIONS = ['is_empty', 'is_not_empty'];

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === 'string');
}

function compileText(condition: string, value: unknown, property: Property, ctx: FilterContext): RowPredicate | null {
  if (typeof value !== 'string' || value === '') {
    return null;
  }
  const locale = resolveLocale(ctx.locale);
  const textOf = (row: ReadableRow): string => {
    const cell = read(row, property);
    return cell?.kind === 'text' ? cell.value : '';
  };
  if (condition === 'is' || condition === 'is_not') {
    const collator = new Intl.Collator(locale, { sensitivity: 'accent' });
    const same = (row: ReadableRow) => collator.compare(textOf(row), value) === 0;
    return condition === 'is' ? same : (row) => !same(row);
  }
  const needle = foldText(value, locale);
  const folded = (row: ReadableRow) => foldText(textOf(row), locale);
  switch (condition) {
    case 'contains':
      return (row) => folded(row).includes(needle);
    case 'does_not_contain':
      return (row) => !folded(row).includes(needle);
    case 'starts_with':
      return (row) => folded(row).startsWith(needle);
    case 'ends_with':
      return (row) => folded(row).endsWith(needle);
    default:
      return null;
  }
}

function compileNumber(condition: string, value: unknown, property: Property): RowPredicate | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  const numberOf = (row: ReadableRow): number | null => {
    const cell = read(row, property);
    return cell?.kind === 'number' ? cell.value : null;
  };
  const compare = (test: (n: number) => boolean): RowPredicate => {
    return (row) => {
      const n = numberOf(row);
      return n !== null && test(n);
    };
  };
  switch (condition) {
    case 'is':
      return compare((n) => n === value);
    case 'is_not':
      return (row) => numberOf(row) !== value;
    case 'gt':
      return compare((n) => n > value);
    case 'lt':
      return compare((n) => n < value);
    case 'gte':
      return compare((n) => n >= value);
    case 'lte':
      return compare((n) => n <= value);
    default:
      return null;
  }
}

function compileOption(condition: string, value: unknown, property: Property): RowPredicate | null {
  if (!isStringList(value)) {
    return null;
  }
  const wanted = new Set(value);
  const holds = (row: ReadableRow) => {
    const cell = read(row, property);
    return cell?.kind === 'option' && wanted.has(cell.optionId);
  };
  return condition === 'is' ? holds : condition === 'is_not' ? (row) => !holds(row) : null;
}

function compileMulti(condition: string, value: unknown, property: Property): RowPredicate | null {
  if (!isStringList(value)) {
    return null;
  }
  const wanted = new Set(value);
  const holdsAny = (row: ReadableRow) => {
    const cell = read(row, property);
    return cell?.kind === 'multi' && cell.optionIds.some((id) => wanted.has(id));
  };
  return condition === 'contains' ? holdsAny : condition === 'does_not_contain' ? (row) => !holdsAny(row) : null;
}

function compileCheck(condition: string, value: unknown, property: Property): RowPredicate | null {
  if (typeof value !== 'boolean') {
    return null;
  }
  const checked = (row: ReadableRow) => {
    const cell = read(row, property);
    return cell?.kind === 'check' && cell.value;
  };
  return condition === 'is' ? (row) => checked(row) === value : condition === 'is_not' ? (row) => checked(row) !== value : null;
}

interface DayRange {
  readonly start: string;
  readonly end?: string;
}

/** A filter's date: a whole day, or for `between` two. A time or a zone in it makes the filter inactive. */
function dayRangeOf(value: unknown, needsEnd: boolean): DayRange | null {
  const parsed = parseDateValue(value);
  if (!parsed || parsed.start.length !== 10 || parsed.tz !== undefined) {
    return null;
  }
  if (needsEnd) {
    return parsed.end === undefined ? null : { start: parsed.start, end: parsed.end };
  }
  return parsed.end === undefined ? { start: parsed.start } : null;
}

function startDayOf(value: DateValue, zone: string): string {
  return value.start.length === 10 ? value.start : dayOf(instantOf(value, zone), zone);
}

function compileDate(condition: string, value: unknown, property: Property, ctx: FilterContext): RowPredicate | null {
  const range = dayRangeOf(value, condition === 'between');
  if (!range) {
    return null;
  }
  const { start, end } = range;
  const dayOfRow = (row: ReadableRow): string | null => {
    if (property.type === 'created' || property.type === 'edited') {
      const instant = readInstant(row, property.type);
      return instant === null ? null : dayOf(instant, ctx.zone);
    }
    const cell = read(row, property);
    return cell?.kind === 'date' ? startDayOf(cell.value, ctx.zone) : null;
  };
  const test = (check: (day: string) => boolean): RowPredicate => {
    return (row) => {
      const day = dayOfRow(row);
      return day !== null && check(day);
    };
  };
  switch (condition) {
    case 'is':
      return test((day) => day === start);
    case 'before':
      return test((day) => day < start);
    case 'after':
      return test((day) => day > start);
    case 'on_or_before':
      return test((day) => day <= start);
    case 'on_or_after':
      return test((day) => day >= start);
    case 'between':
      return end === undefined ? null : test((day) => day >= start && day <= end);
    default:
      return null;
  }
}

/**
 * The predicate of a filter on a property, or null when the filter is inactive. The caller finds the
 * property by the filter's `propertyId`; pass undefined when there is none.
 */
export function compileFilter(
  filter: ViewFilter,
  property: Property | undefined,
  ctx: FilterContext,
): RowPredicate | null {
  const spec = property === undefined || property.deleted === true ? null : specOf(property.type);
  const condition = filter.condition;
  if (!property || !spec || condition === undefined || !spec.conditions.includes(condition)) {
    return null;
  }
  if (EMPTY_CONDITIONS.includes(condition)) {
    return condition === 'is_empty' ? (row) => isEmptyFor(row, property) : (row) => !isEmptyFor(row, property);
  }
  const value = filter.value;
  switch (spec.type) {
    case 'title':
    case 'text':
    case 'url':
    case 'email':
    case 'phone':
      return compileText(condition, value, property, ctx);
    case 'number':
      return compileNumber(condition, value, property);
    case 'select':
    case 'status':
      return compileOption(condition, value, property);
    case 'multi':
      return compileMulti(condition, value, property);
    case 'date':
    case 'created':
    case 'edited':
      return compileDate(condition, value, property, ctx);
    case 'check':
      return compileCheck(condition, value, property);
  }
}
