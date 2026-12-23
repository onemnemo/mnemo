/**
 * Runs a view over the rows of a database: search, filters, sorts, groups and totals. Pure: no React,
 * no clock, no default zone; the viewer's zone and locale are inputs, and the same input gives the
 * same output. Rows in the trash never show. The input rows are not changed.
 */

import { keyIn, type DatabaseRow } from '../api';
import type { CellValue } from '../model/cell';
import { dayOf, instantOf } from '../model/date';
import { read, readInstant, specOf, STATUS_GROUP_NAMES } from '../model/registry';
import {
  type DatabaseSchema,
  liveProperties,
  type Property,
  propertyById,
  type SchemaElement,
  type SelectOption,
  type View,
  type ViewFilter,
  type ViewSort,
  visiblePropertiesOf,
} from '../model/schema';
import { formatNumberCell } from '../table/format';
import { calculate } from './calculations';
import { compileFilter, type RowPredicate } from './conditions';
import { compareCodeUnits, foldText, resolveLocale } from './values';

export interface RunViewInput {
  readonly schema: DatabaseSchema;
  /** A decoded view; the caller shows a raw one as one it cannot show. */
  readonly view: View;
  readonly rows: readonly DatabaseRow[];
  /** Not saved. Matches the title and the visible text-like cells. */
  readonly search: string;
  /** IANA zone of the viewer. */
  readonly zone: string;
  /** UI locale, for collation and case folding. */
  readonly locale: string;
  /** Property id to calculation id. */
  readonly calcs?: Readonly<Record<string, string>>;
  /** Whether a group with no rows is hidden when the view does not say. */
  readonly hideEmptyDefault: boolean;
}

export interface ViewGroupResult {
  /** `all` when the view is not grouped, else `none`, `opt:<id>`, `check:true`, `check:false`, `text:<value>`, `num:<value>` or `month:<YYYY-MM>`. */
  readonly key: string;
  /** The value the group stands for; null for `all` and `none`. */
  readonly value: CellValue | null;
  /** What a group of plain values is called, such as `42` or `December 2026`; option and check groups are named by their option or box. */
  readonly label?: string;
  readonly rows: DatabaseRow[];
  readonly calcs: Record<string, number | null>;
}

export interface ViewResult {
  readonly groups: ViewGroupResult[];
  /** Rows in the view's database before search and filters, trash excluded. */
  readonly total: number;
  /** Distinct rows left after search and filters. */
  readonly shown: number;
  readonly calcs: Record<string, number | null>;
  readonly inactiveFilterIds: string[];
  readonly inactiveSortIds: string[];
  readonly inactiveGroup: boolean;
}

/** (key in the view, noteId) by code unit: the order rows were put in by hand, and the last sort tie-break. */
export function compareRowOrder(a: DatabaseRow, b: DatabaseRow, viewId: string | undefined): number {
  return compareKeyed(keyIn(a, viewId), a.noteId, keyIn(b, viewId), b.noteId);
}

function compareKeyed(keyA: string, idA: string, keyB: string, idB: string): number {
  return compareCodeUnits(keyA, keyB) || compareCodeUnits(idA, idB);
}

/** A property of this database a view can use: it exists, is not deleted and has a known type. */
function usableProperty(schema: DatabaseSchema, id: string | undefined): Property | undefined {
  const property = id === undefined ? undefined : propertyById(schema, id);
  return property !== undefined && property.deleted !== true && specOf(property.type) !== null ? property : undefined;
}

/** The property a view groups by, or undefined when it does not group or the group cannot apply. */
export function groupPropertyOf(view: View, schema: DatabaseSchema): Property | undefined {
  const property = view.group === undefined ? undefined : usableProperty(schema, view.group.propertyId);
  if (view.layout === 'board' && !canGroupBoard(property)) return boardFallbackGroup(schema);
  return property !== undefined && specOf(property.type)?.groupable === true ? property : undefined;
}

const BOARD_GROUP_TYPES = ['status', 'select', 'check'];

export const canGroupBoard = (property: Property | undefined): boolean => BOARD_GROUP_TYPES.includes(property?.type ?? '');

/** What a board groups by when its view names nothing it can use. It is not stored, so the view has no grouping left over in another layout. */
function boardFallbackGroup(schema: DatabaseSchema): Property | undefined {
  const live = liveProperties(schema);
  for (const type of BOARD_GROUP_TYPES) {
    const found = live.find((property) => property.type === type);
    if (found) return found;
  }
  return undefined;
}

function optionsOf(property: Property): SelectOption[] {
  const options: SelectOption[] = [];
  const seen = new Set<string>();
  for (const element of property.config?.options ?? []) {
    if (element.kind === 'item' && !seen.has(element.item.id)) {
      seen.add(element.item.id);
      options.push(element.item);
    }
  }
  return options;
}

function statusRank(option: SelectOption | undefined): number {
  const rank = STATUS_GROUP_NAMES.findIndex((name) => name === option?.group);
  return rank === -1 ? STATUS_GROUP_NAMES.length : rank;
}

// ---- Search ----------------------------------------------------------------------------------

const TEXT_LIKE = new Set(['title', 'text', 'url', 'email', 'phone']);
const searchTexts = new WeakMap<object, { key: string; text: string }>();

function searchTextOf(row: DatabaseRow, properties: readonly Property[], key: string, locale: string): string {
  const held = searchTexts.get(row);
  if (held?.key === key) {
    return held.text;
  }
  const parts: string[] = [];
  for (const property of properties) {
    const cell = read(row, property);
    if (cell?.kind === 'text' && cell.value !== '') {
      parts.push(cell.value);
    }
  }
  const text = foldText(parts.join('\n'), locale);
  searchTexts.set(row, { key, text });
  return text;
}

// ---- Sorting ---------------------------------------------------------------------------------

type SortKeyPart = number | string | null;

interface SortColumn {
  readonly desc: boolean;
  readonly primary: SortKeyPart[];
  readonly secondary: number[];
  readonly tertiary: number[];
}

interface SortContext {
  readonly zone: string;
  readonly locale: string;
}

function buildColumn(rows: readonly DatabaseRow[], property: Property, desc: boolean, ctx: SortContext): SortColumn {
  const count = rows.length;
  const column: SortColumn = {
    desc,
    primary: new Array<SortKeyPart>(count).fill(null),
    secondary: new Array<number>(count).fill(0),
    tertiary: new Array<number>(count).fill(0),
  };
  const type = specOf(property.type)?.type;
  const options = optionsOf(property);
  const optionAt = new Map(options.map((option, index) => [option.id, { option, index }]));
  const unknownPosition = options.length;
  for (let i = 0; i < count; i += 1) {
    const row = rows[i];
    if (type === 'created' || type === 'edited') {
      column.primary[i] = readInstant(row, type);
      continue;
    }
    const cell = read(row, property);
    if (cell === null) {
      if (type === 'check') {
        column.primary[i] = 0;
      }
      continue;
    }
    switch (cell.kind) {
      case 'text':
        column.primary[i] = cell.value === '' ? null : cell.value;
        break;
      case 'number':
        column.primary[i] = cell.value;
        break;
      case 'option': {
        if (cell.optionId === '') {
          break;
        }
        const found = optionAt.get(cell.optionId);
        if (type === 'status') {
          column.primary[i] = statusRank(found?.option);
          column.secondary[i] = found?.index ?? unknownPosition;
        } else {
          column.primary[i] = found?.index ?? unknownPosition;
        }
        break;
      }
      case 'multi': {
        if (cell.optionIds.length > 0) {
          column.primary[i] = optionAt.get(cell.optionIds[0])?.index ?? unknownPosition;
          column.secondary[i] = cell.optionIds.length;
        }
        break;
      }
      case 'date': {
        const { value } = cell;
        column.primary[i] = instantOf(value, ctx.zone);
        column.secondary[i] = value.start.length > 10 ? 1 : 0;
        column.tertiary[i] = value.end === undefined ? Number.NEGATIVE_INFINITY : instantOf({ start: value.end, tz: value.tz }, ctx.zone);
        break;
      }
      case 'check':
        column.primary[i] = cell.value ? 1 : 0;
        break;
      default:
        break;
    }
  }
  return column;
}

function compareNumbers(a: number, b: number): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortRows(
  rows: readonly DatabaseRow[],
  columns: readonly SortColumn[],
  collator: Intl.Collator,
  viewId: string | undefined,
): DatabaseRow[] {
  const keys = rows.map((row) => keyIn(row, viewId));
  const order = rows.map((_, index) => index);
  order.sort((a, b) => {
    for (const column of columns) {
      const x = column.primary[a];
      const y = column.primary[b];
      if (x === null || y === null) {
        if (x !== y) {
          return x === null ? 1 : -1;
        }
        continue;
      }
      let result = 0;
      if (typeof x === 'string' && typeof y === 'string') {
        result = collator.compare(x, y);
      } else if (typeof x === 'number' && typeof y === 'number') {
        result = compareNumbers(x, y);
      }
      result ||= compareNumbers(column.secondary[a], column.secondary[b]) || compareNumbers(column.tertiary[a], column.tertiary[b]);
      if (result !== 0) {
        return column.desc ? -result : result;
      }
    }
    return compareKeyed(keys[a], rows[a].noteId, keys[b], rows[b].noteId);
  });
  return order.map((index) => rows[index]);
}

// ---- Groups ----------------------------------------------------------------------------------

interface GroupDraft {
  readonly key: string;
  readonly value: CellValue | null;
  readonly label?: string;
  readonly rows: DatabaseRow[];
}

function optionValue(property: Property, id: string): CellValue {
  return property.type === 'multi'
    ? { kind: 'multi', optionIds: [id] }
    : { kind: 'option', tag: property.type === 'status' ? 'status' : 'select', optionId: id };
}

function groupByOption(rows: readonly DatabaseRow[], property: Property): GroupDraft[] {
  const buckets = new Map<string, DatabaseRow[]>();
  const none: DatabaseRow[] = [];
  const add = (id: string, row: DatabaseRow) => {
    const bucket = buckets.get(id);
    if (bucket) {
      bucket.push(row);
    } else {
      buckets.set(id, [row]);
    }
  };
  for (const row of rows) {
    const cell = read(row, property);
    const ids =
      cell?.kind === 'option' ? [cell.optionId] : cell?.kind === 'multi' ? cell.optionIds : [];
    const real = ids.filter((id) => id !== '');
    if (real.length === 0) {
      none.push(row);
    }
    for (const id of real) {
      add(id, row);
    }
  }
  const options = optionsOf(property);
  const ranked = (list: SelectOption[]) =>
    property.type === 'status' ? [...list].sort((a, b) => statusRank(a) - statusRank(b)) : list;
  const live = ranked(options.filter((option) => option.deleted !== true));
  const deleted = ranked(options.filter((option) => option.deleted === true && buckets.has(option.id)));
  const known = new Set(options.map((option) => option.id));
  const orphans = [...buckets.keys()].filter((id) => !known.has(id));
  const groups: GroupDraft[] = [{ key: 'none', value: null, rows: none }];
  for (const id of [...live.map((o) => o.id), ...deleted.map((o) => o.id), ...orphans]) {
    groups.push({ key: `opt:${id}`, value: optionValue(property, id), rows: buckets.get(id) ?? [] });
  }
  return groups;
}

function groupByCheck(rows: readonly DatabaseRow[], property: Property): GroupDraft[] {
  const checked: DatabaseRow[] = [];
  const unchecked: DatabaseRow[] = [];
  for (const row of rows) {
    const cell = read(row, property);
    (cell?.kind === 'check' && cell.value ? checked : unchecked).push(row);
  }
  return [
    { key: 'check:true', value: { kind: 'check', value: true }, rows: checked },
    { key: 'check:false', value: { kind: 'check', value: false }, rows: unchecked },
  ];
}

const TEXT_GROUP_TYPES = new Set(['text', 'url', 'email', 'phone']);

/**
 * One group per distinct text or number, in ascending order, and one per month for a date. Rows with
 * no value come first, as they do for an option property.
 */
function groupByValue(
  rows: readonly DatabaseRow[],
  property: Property,
  ctx: { zone: string; locale: string },
): GroupDraft[] {
  const none: DatabaseRow[] = [];
  const buckets = new Map<string, { draft: GroupDraft; sort: string | number }>();
  const collator = new Intl.Collator(ctx.locale, { numeric: true, sensitivity: 'base' });
  const monthName = new Intl.DateTimeFormat(ctx.locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  for (const row of rows) {
    const cell = read(row, property);
    let found: { key: string; value: CellValue | null; label: string; sort: string | number } | null = null;
    if (cell?.kind === 'text' && cell.value.trim() !== '') {
      const value = cell.value.trim();
      found = { key: `text:${value}`, value: { kind: 'text', tag: cell.tag, value }, label: value, sort: value };
    } else if (cell?.kind === 'number') {
      found = { key: `num:${cell.value}`, value: { kind: 'number', value: cell.value }, label: formatNumberCell(cell.value, property.config, ctx.locale), sort: cell.value };
    } else if (cell?.kind === 'date') {
      const month = dayOf(instantOf(cell.value, ctx.zone), ctx.zone).slice(0, 7);
      found = { key: `month:${month}`, value: null, label: monthName.format(new Date(`${month}-01T00:00:00Z`)), sort: month };
    } else if (property.type === 'created' || property.type === 'edited') {
      const instant = readInstant(row, property.type);
      if (instant !== null) {
        const month = dayOf(instant, ctx.zone).slice(0, 7);
        found = { key: `month:${month}`, value: null, label: monthName.format(new Date(`${month}-01T00:00:00Z`)), sort: month };
      }
    }
    if (found === null) {
      none.push(row);
      continue;
    }
    const bucket = buckets.get(found.key);
    if (bucket) {
      bucket.draft.rows.push(row);
    } else {
      buckets.set(found.key, { draft: { key: found.key, value: found.value, label: found.label, rows: [row] }, sort: found.sort });
    }
  }
  const ordered = [...buckets.values()].sort((a, b) =>
    typeof a.sort === 'number' && typeof b.sort === 'number'
      ? compareNumbers(a.sort, b.sort)
      : collator.compare(String(a.sort), String(b.sort)),
  );
  return [{ key: 'none', value: null, rows: none }, ...ordered.map((entry) => entry.draft)];
}

// ---- Totals ----------------------------------------------------------------------------------

function totalsOf(
  rows: readonly DatabaseRow[],
  calcs: Readonly<Record<string, string>>,
  schema: DatabaseSchema,
): Record<string, number | null> {
  const totals: Record<string, number | null> = {};
  for (const [propertyId, calcId] of Object.entries(calcs)) {
    const property = propertyById(schema, propertyId);
    if (property) {
      totals[propertyId] = calculate(calcId, property, rows);
    }
  }
  return totals;
}

// ---- Run -------------------------------------------------------------------------------------

function elementId(element: SchemaElement<{ readonly id: string }>, index: number): string {
  if (element.kind === 'item') {
    return element.item.id;
  }
  const json = element.json;
  const id = typeof json === 'object' && json !== null && 'id' in json ? json.id : undefined;
  return typeof id === 'string' && id !== '' ? id : `#${index}`;
}

export function runView(input: RunViewInput): ViewResult {
  const { schema, view, zone } = input;
  const locale = resolveLocale(input.locale);
  const ctx = { zone, locale };

  const inactiveFilterIds: string[] = [];
  const predicates: RowPredicate[] = [];
  (view.filters ?? []).forEach((element: SchemaElement<ViewFilter>, index) => {
    const predicate =
      element.kind === 'item'
        ? compileFilter(element.item, usableProperty(schema, element.item.propertyId), ctx)
        : null;
    if (predicate) {
      predicates.push(predicate);
    } else {
      inactiveFilterIds.push(elementId(element, index));
    }
  });

  const inactiveSortIds: string[] = [];
  const sortSpecs: { property: Property; desc: boolean }[] = [];
  (view.sorts ?? []).forEach((element: SchemaElement<ViewSort>, index) => {
    const property = element.kind === 'item' ? usableProperty(schema, element.item.propertyId) : undefined;
    const direction = element.kind === 'item' ? element.item.direction : undefined;
    if (property && specOf(property.type)?.sortable && (direction === 'asc' || direction === 'desc')) {
      sortSpecs.push({ property, desc: direction === 'desc' });
    } else {
      inactiveSortIds.push(elementId(element, index));
    }
  });

  const live = input.rows.filter((row) => !row.held);

  let shownRows = live;
  if (input.search.trim() !== '') {
    const needle = foldText(input.search.trim(), locale);
    const visible = visiblePropertiesOf(view, schema).filter((property) => TEXT_LIKE.has(property.type ?? ''));
    const title = liveProperties(schema).find((property) => property.id === 'title');
    const properties = title ? [title, ...visible.filter((property) => property.id !== 'title')] : visible;
    const key = `${locale}|${properties.map((p) => `${p.id}:${p.type}:${JSON.stringify(p.config?.options ?? null)}`).join(',')}`;
    shownRows = shownRows.filter((row) => searchTextOf(row, properties, key, locale).includes(needle));
  }
  for (const predicate of predicates) {
    shownRows = shownRows.filter(predicate);
  }

  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
  const columns = sortSpecs.map(({ property, desc }) => buildColumn(shownRows, property, desc, ctx));
  const sorted = sortRows(shownRows, columns, collator, view.id);

  const groupProperty = groupPropertyOf(view, schema);
  const inactiveGroup = view.group !== undefined && groupProperty === undefined;
  let drafts: GroupDraft[];
  if (!groupProperty) {
    drafts = [{ key: 'all', value: null, rows: sorted }];
  } else if (groupProperty.type === 'check') {
    drafts = groupByCheck(sorted, groupProperty);
  } else if (groupProperty.type === 'number' || groupProperty.type === 'date' || groupProperty.type === 'created' || groupProperty.type === 'edited' || TEXT_GROUP_TYPES.has(groupProperty.type ?? '')) {
    drafts = groupByValue(sorted, groupProperty, ctx);
  } else {
    drafts = groupByOption(sorted, groupProperty);
  }
  if (groupProperty && (view.group?.hideEmpty ?? input.hideEmptyDefault)) {
    drafts = drafts.filter((draft) => draft.rows.length > 0);
  }

  const calcs = input.calcs ?? {};
  return {
    groups: drafts.map((draft) => ({ ...draft, calcs: totalsOf(draft.rows, calcs, schema) })),
    total: live.length,
    shown: shownRows.length,
    calcs: totalsOf(sorted, calcs, schema),
    inactiveFilterIds,
    inactiveSortIds,
    inactiveGroup,
  };
}
