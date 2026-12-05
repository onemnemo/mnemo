/**
 * What a new row starts with, and how many cells a type change would empty. Pure: no React, no clock.
 */

import type { DatabaseRow, WritableCell } from '../api';
import { convert, read, specOf } from '../model/registry';
import { isEmptyCell } from '../model/cell';
import { type DatabaseSchema, type Property, propertyById, type View } from '../model/schema';
import { compileFilter } from './conditions';
import { groupPropertyOf } from './engine';

/** Only whether a filter is active matters here, and that does not depend on zone or locale. */
const VALIDITY_CONTEXT = { zone: 'UTC', locale: 'en' };

function optionIsLive(property: Property, id: string): boolean {
  return (property.config?.options ?? []).some(
    (element) => element.kind === 'item' && element.item.id === id && element.item.deleted !== true,
  );
}

function cellForOption(property: Property, id: string): WritableCell | null {
  if (!optionIsLive(property, id)) {
    return null;
  }
  switch (property.type) {
    case 'select':
      return { kind: 'option', tag: 'select', optionId: id };
    case 'status':
      return { kind: 'option', tag: 'status', optionId: id };
    case 'multi':
      return { kind: 'multi', optionIds: [id] };
    default:
      return null;
  }
}

function cellFromFilter(property: Property, condition: string, value: unknown): WritableCell | null {
  switch (property.type) {
    case 'select':
    case 'status':
      return condition === 'is' && Array.isArray(value) && value.length === 1 && typeof value[0] === 'string'
        ? cellForOption(property, value[0])
        : null;
    case 'multi':
      return condition === 'contains' && Array.isArray(value) && value.length === 1 && typeof value[0] === 'string'
        ? cellForOption(property, value[0])
        : null;
    case 'check':
      return condition === 'is' && typeof value === 'boolean' ? { kind: 'check', value } : null;
    case 'text':
    case 'url':
    case 'email':
    case 'phone':
      return condition === 'is' && typeof value === 'string' && value !== ''
        ? { kind: 'text', tag: property.type, value }
        : null;
    default:
      return null;
  }
}

function cellFromGroup(property: Property, groupKey: string): WritableCell | null {
  if (property.type === 'check') {
    return groupKey === 'check:true' || groupKey === 'check:false'
      ? { kind: 'check', value: groupKey === 'check:true' }
      : null;
  }
  return groupKey.startsWith('opt:') ? cellForOption(property, groupKey.slice(4)) : null;
}

/**
 * The cells a row added to this view starts with, so it does not vanish at once: one for each active
 * `is` filter on a select, status, check or text property (`contains` for a multi) that names a single
 * value, then one from the group the row was added in, which wins over a filter on the same property
 * except on a multi, where it takes both options.
 * Of two filters on one property the first wins. `groupKey` is a key from `runView`.
 */
export function newRowCells(view: View, schema: DatabaseSchema, groupKey: string): Record<string, WritableCell> {
  const cells: Record<string, WritableCell> = {};
  for (const element of view.filters ?? []) {
    if (element.kind !== 'item' || element.item.propertyId === undefined || element.item.condition === undefined) {
      continue;
    }
    const { propertyId, condition } = element.item;
    const property = propertyById(schema, propertyId);
    if (!property || property.deleted === true || propertyId in cells) {
      continue;
    }
    if (!compileFilter(element.item, property, VALIDITY_CONTEXT)) {
      continue;
    }
    const cell = cellFromFilter(property, condition, element.item.value);
    if (cell) {
      cells[propertyId] = cell;
    }
  }
  const groupProperty = groupPropertyOf(view, schema);
  if (groupProperty) {
    const cell = cellFromGroup(groupProperty, groupKey);
    if (cell) {
      const filtered = cells[groupProperty.id];
      cells[groupProperty.id] =
        cell.kind === 'multi' && filtered?.kind === 'multi'
          ? { kind: 'multi', optionIds: [...new Set([...cell.optionIds, ...filtered.optionIds])] }
          : cell;
    }
  }
  return cells;
}

/**
 * How many rows show a value in this property now and would show none after it changes to `toType`.
 * A cell that already shows empty is not counted, even if the new type could read it.
 */
export function emptyAfterConversion(rows: readonly DatabaseRow[], property: Property, toType: string): number {
  if (specOf(property.type) === null || property.type === toType) {
    return 0;
  }
  let count = 0;
  for (const row of rows) {
    const stored = row.values[property.id];
    if (stored === undefined) {
      continue;
    }
    const now = read(row, property);
    if (now === null || isEmptyCell(now)) {
      continue;
    }
    const after = convert(stored, toType, property.config?.options);
    if (after === null || isEmptyCell(after)) {
      count += 1;
    }
  }
  return count;
}
