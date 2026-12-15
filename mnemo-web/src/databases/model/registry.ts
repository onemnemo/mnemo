/**
 * The property types. `DatabaseNames.cs` has the same names. Both are checked against
 * `fixtures/value-vectors.json` (`types`, `statusGroups`, `conversions`).
 *
 * Changing a property's type keeps the stored cells and options of the old type. `convert` handles
 * reading them as the new type.
 */

import { type CellValue, formatNumber, type TextTag } from './cell';
import { parseDateValue } from './date';
import type { Property, SchemaElement, SelectOption } from './schema';

export const PROPERTY_TYPE_NAMES = [
  'title',
  'text',
  'number',
  'select',
  'multi',
  'status',
  'date',
  'check',
  'url',
  'email',
  'phone',
  'created',
  'edited',
] as const;

export type PropertyTypeName = (typeof PROPERTY_TYPE_NAMES)[number];

export const LAYOUT_NAMES = ['table', 'board', 'list'] as const;
export const STATUS_GROUP_NAMES = ['todo', 'doing', 'done'] as const;

export interface PropertyTypeSpec {
  readonly type: PropertyTypeName;
  /** The tag its cells are stored under. Null for a type that stores nothing. */
  readonly valueTag: string | null;
  /** An `AppIcon` name. */
  readonly icon: string;
  /** Translation key of the type's name. */
  readonly labelKey: string;
  /** The first is the default. */
  readonly conditions: readonly string[];
  /** The first is the default. */
  readonly calculations: readonly string[];
  readonly groupable: boolean;
  readonly sortable: boolean;
}

const TEXT_CONDITIONS = [
  'contains',
  'does_not_contain',
  'is',
  'is_not',
  'starts_with',
  'ends_with',
  'is_empty',
  'is_not_empty',
] as const;
const NUMBER_CONDITIONS = ['is', 'is_not', 'gt', 'lt', 'gte', 'lte', 'is_empty', 'is_not_empty'] as const;
const OPTION_CONDITIONS = ['is', 'is_not', 'is_empty', 'is_not_empty'] as const;
const MULTI_CONDITIONS = ['contains', 'does_not_contain', 'is_empty', 'is_not_empty'] as const;
const DATE_CONDITIONS = [
  'is',
  'before',
  'after',
  'on_or_before',
  'on_or_after',
  'between',
  'is_empty',
  'is_not_empty',
] as const;
const CHECK_CONDITIONS = ['is', 'is_not'] as const;

const COUNT_CALCULATIONS = [
  'count_all',
  'count_values',
  'count_empty',
  'count_not_empty',
  'percent_empty',
  'percent_not_empty',
] as const;
const NUMBER_CALCULATIONS = [...COUNT_CALCULATIONS, 'sum', 'average', 'median', 'min', 'max', 'range'] as const;
const CHECK_CALCULATIONS = ['count_all', 'checked', 'unchecked', 'percent_checked'] as const;

function spec(
  type: PropertyTypeName,
  valueTag: string | null,
  icon: string,
  conditions: readonly string[],
  calculations: readonly string[],
  groupable = false,
): PropertyTypeSpec {
  return {
    type,
    valueTag,
    icon,
    labelKey: `DatabasePropertyType${type.charAt(0).toUpperCase()}${type.slice(1)}`,
    conditions,
    calculations,
    groupable,
    sortable: true,
  };
}

export const PROPERTY_TYPES: Readonly<Record<PropertyTypeName, PropertyTypeSpec>> = {
  title: spec('title', null, 'type', TEXT_CONDITIONS, COUNT_CALCULATIONS),
  text: spec('text', 'text', 'align-left', TEXT_CONDITIONS, COUNT_CALCULATIONS, true),
  number: spec('number', 'number', 'hash', NUMBER_CONDITIONS, NUMBER_CALCULATIONS, true),
  select: spec('select', 'select', 'circle-chevron-down', OPTION_CONDITIONS, COUNT_CALCULATIONS, true),
  multi: spec('multi', 'multi', 'list', MULTI_CONDITIONS, COUNT_CALCULATIONS, true),
  status: spec('status', 'status', 'loader-circle', OPTION_CONDITIONS, COUNT_CALCULATIONS, true),
  date: spec('date', 'date', 'calendar-days', DATE_CONDITIONS, COUNT_CALCULATIONS, true),
  check: spec('check', 'check', 'square-check', CHECK_CONDITIONS, CHECK_CALCULATIONS, true),
  url: spec('url', 'url', 'link', TEXT_CONDITIONS, COUNT_CALCULATIONS, true),
  email: spec('email', 'email', 'mail', TEXT_CONDITIONS, COUNT_CALCULATIONS, true),
  phone: spec('phone', 'phone', 'phone', TEXT_CONDITIONS, COUNT_CALCULATIONS, true),
  created: spec('created', null, 'clock', DATE_CONDITIONS, COUNT_CALCULATIONS, true),
  edited: spec('edited', null, 'calendar-clock', DATE_CONDITIONS, COUNT_CALCULATIONS, true),
};

function isTypeName(type: string): type is PropertyTypeName {
  return (PROPERTY_TYPE_NAMES as readonly string[]).includes(type);
}

/** Null for a type this build does not know. Those are shown read only. */
export function specOf(type: string | undefined): PropertyTypeSpec | null {
  return type !== undefined && isTypeName(type) ? PROPERTY_TYPES[type] : null;
}

export function isKnownLayout(layout: string | undefined): boolean {
  return layout !== undefined && (LAYOUT_NAMES as readonly string[]).includes(layout);
}

export function isKnownStatusGroup(group: string | undefined): boolean {
  return group !== undefined && (STATUS_GROUP_NAMES as readonly string[]).includes(group);
}

// ---- Conversion ------------------------------------------------------------------------------

const NUMBER_TEXT = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

function isTextTag(tag: string): tag is TextTag {
  return tag === 'text' || tag === 'url' || tag === 'email' || tag === 'phone';
}

/** The tag a cell is stored under, or null for a raw cell. */
function tagOf(cell: CellValue): string | null {
  switch (cell.kind) {
    case 'text':
    case 'option':
      return cell.tag;
    case 'raw':
      return null;
    default:
      return cell.kind;
  }
}

function liveOptions(options: readonly SchemaElement<SelectOption>[] | undefined): SelectOption[] {
  const live: SelectOption[] = [];
  for (const element of options ?? []) {
    if (element.kind === 'item' && element.item.deleted !== true) {
      live.push(element.item);
    }
  }
  return live;
}

function optionIdNamed(live: readonly SelectOption[], text: string): string | null {
  const name = trimAscii(text);
  return name === '' ? null : (live.find((option) => option.name === name)?.id ?? null);
}

function nameOf(live: readonly SelectOption[], id: string): string | null {
  const name = live.find((option) => option.id === id)?.name;
  return name === undefined || name === '' ? null : name;
}

function hasOption(live: readonly SelectOption[], id: string): boolean {
  return live.some((option) => option.id === id);
}

function toText(cell: CellValue, tag: TextTag, live: readonly SelectOption[]): CellValue | null {
  const text = (value: string): CellValue => ({ kind: 'text', tag, value });
  switch (cell.kind) {
    case 'text':
      return text(cell.value);
    case 'number':
      return text(formatNumber(cell.value));
    case 'option': {
      const name = nameOf(live, cell.optionId);
      return name === null ? null : text(name);
    }
    case 'multi': {
      const names = cell.optionIds.flatMap((id) => nameOf(live, id) ?? []);
      return names.length === 0 ? null : text(names.join(', '));
    }
    case 'date':
      return text(cell.value.start);
    default:
      return null;
  }
}

/** Also reads option names. A value then survives a type change to select and back. */
function sourceText(cell: CellValue, live: readonly SelectOption[]): string | null {
  if (cell.kind === 'text') {
    return cell.value;
  }
  return cell.kind === 'option' ? nameOf(live, cell.optionId) : null;
}

function toNumber(cell: CellValue, live: readonly SelectOption[]): CellValue | null {
  const source = sourceText(cell, live);
  if (source === null) {
    return null;
  }
  const text = trimAscii(source);
  if (!NUMBER_TEXT.test(text)) {
    return null;
  }
  const value = Number(text);
  // Negative zero is stored as zero.
  return Number.isFinite(value) ? { kind: 'number', value: value === 0 ? 0 : value } : null;
}

function toOption(cell: CellValue, tag: 'select' | 'status', live: readonly SelectOption[]): CellValue | null {
  const option = (optionId: string | null): CellValue | null => (optionId === null ? null : { kind: 'option', tag, optionId });
  switch (cell.kind) {
    case 'text':
      return option(optionIdNamed(live, cell.value));
    case 'option':
      return option(hasOption(live, cell.optionId) ? cell.optionId : null);
    case 'multi':
      return option(cell.optionIds.find((id) => hasOption(live, id)) ?? null);
    default:
      return null;
  }
}

function toMulti(cell: CellValue, live: readonly SelectOption[]): CellValue | null {
  const multi = (id: string | null): CellValue | null => (id === null ? null : { kind: 'multi', optionIds: [id] });
  switch (cell.kind) {
    case 'text':
      return multi(optionIdNamed(live, cell.value));
    case 'option':
      return multi(hasOption(live, cell.optionId) ? cell.optionId : null);
    default:
      return null;
  }
}

function toDate(cell: CellValue, live: readonly SelectOption[]): CellValue | null {
  const source = sourceText(cell, live);
  if (source === null) {
    return null;
  }
  const value = parseDateValue({ start: trimAscii(source) });
  return value ? { kind: 'date', value } : null;
}

// JS trim and .NET Trim drop different characters. Both sides trim ASCII whitespace only.
function trimAscii(text: string): string {
  return text.replace(/^[ \t\n\r\f\v]+|[ \t\n\r\f\v]+$/g, '');
}

/**
 * Returns the cell as the given type, or null if it should show as empty. `options` can include
 * options from an earlier type. Deleted options never match.
 */
export function convert(
  cell: CellValue,
  toType: string,
  options: readonly SchemaElement<SelectOption>[] | undefined,
): CellValue | null {
  const target = specOf(toType)?.valueTag;
  const from = tagOf(cell);
  if (!target || from === null) {
    return null;
  }
  if (from === target) {
    return cell;
  }
  const live = liveOptions(options);
  if (isTextTag(target)) {
    return toText(cell, target, live);
  }
  switch (target) {
    case 'number':
      return toNumber(cell, live);
    case 'select':
    case 'status':
      return toOption(cell, target, live);
    case 'multi':
      return toMulti(cell, live);
    case 'date':
      return toDate(cell, live);
    default:
      return null;
  }
}

// ---- Reading a row ---------------------------------------------------------------------------

/** Declared here so the model does not depend on the API client. */
export interface ReadableRow {
  readonly title: string;
  readonly createdAt: string | null;
  readonly modifiedAt: string | null;
  readonly updatedAt: string | null;
  readonly values: Readonly<Record<string, CellValue>>;
}

function stampMs(stamp: string | null): number | null {
  if (stamp === null) {
    return null;
  }
  const ms = Date.parse(stamp);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Milliseconds for a created or edited property, otherwise null. Last edited is the later of the
 * note's `modifiedAt` and the row's `updatedAt`. This covers both note edits and cell edits.
 */
export function readInstant(row: ReadableRow, type: string | undefined): number | null {
  if (type === 'created') {
    return stampMs(row.createdAt);
  }
  if (type !== 'edited') {
    return null;
  }
  const stamps = [stampMs(row.modifiedAt), stampMs(row.updatedAt)].filter((ms) => ms !== null);
  return stamps.length === 0 ? null : Math.max(...stamps);
}

function utcMinute(instant: number): CellValue | null {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return { kind: 'date', value: { start: date.toISOString().slice(0, 16), tz: 'UTC' } };
}

/**
 * The value the view engine uses. Created and edited are cut to the minute here. Sorting and totals
 * use `readInstant` for the exact time.
 */
export function read(row: ReadableRow, property: Property): CellValue | null {
  const type = property.type;
  const known = specOf(type);
  if (!known || type === undefined) {
    return null;
  }
  switch (known.type) {
    case 'title':
      return { kind: 'text', tag: 'text', value: row.title };
    case 'created':
    case 'edited': {
      const instant = readInstant(row, type);
      return instant === null ? null : utcMinute(instant);
    }
    default: {
      const cell = row.values[property.id];
      return cell === undefined ? null : convert(cell, type, property.config?.options);
    }
  }
}
