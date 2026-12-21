/** Builders the view tests share. Not imported by app code. */

import type { DatabaseRow } from '../api';
import { decodeCell } from '../model/cell';
import { type DatabaseSchema, decodeSchema, type View, viewById } from '../model/schema';

export const OPTIONS = [
  { id: 'a', name: 'Red' },
  { id: 'b', name: 'Blue' },
  { id: 'c', name: 'Green' },
  { id: 'd', name: 'Old', deleted: true },
];

export const STATUS_OPTIONS = [
  { id: 's1', name: 'Later', group: 'todo' },
  { id: 's2', name: 'Doing', group: 'doing' },
  { id: 's3', name: 'Done', group: 'done' },
  { id: 's0', name: 'Soon', group: 'todo' },
];

export function property(id: string, type: string, options?: unknown[]): Record<string, unknown> {
  return { id, name: id, type, ...(options ? { config: { options } } : {}) };
}

export const BASE_PROPERTIES = [
  property('title', 'title'),
  property('txt', 'text'),
  property('num', 'number'),
  property('sel', 'select', OPTIONS),
  property('st', 'status', STATUS_OPTIONS),
  property('mu', 'multi', OPTIONS),
  property('dt', 'date'),
  property('ck', 'check'),
  property('cr', 'created'),
  property('ed', 'edited'),
];

export function schemaOf(view: Record<string, unknown> = {}, properties: unknown[] = BASE_PROPERTIES): DatabaseSchema {
  return decodeSchema({ properties, views: [{ id: 'v', layout: 'table', ...view }] });
}

export function viewOf(schema: DatabaseSchema): View {
  const view = viewById(schema, 'v');
  if (!view) {
    throw new Error('Expected view v.');
  }
  return view;
}

export interface RowSpec {
  title?: string;
  sortKey?: string;
  orders?: Record<string, string>;
  values?: Record<string, unknown>;
  held?: boolean;
  createdAt?: string | null;
  modifiedAt?: string | null;
  updatedAt?: string;
}

export function makeRow(noteId: string, spec: RowSpec = {}): DatabaseRow {
  const values: DatabaseRow['values'] = Object.fromEntries(
    Object.entries(spec.values ?? {}).map(([id, json]) => [id, decodeCell(json)]),
  );
  return {
    noteId,
    title: spec.title ?? '',
    emoji: null,
    createdAt: spec.createdAt === undefined ? '2026-01-01T00:00:00.000Z' : spec.createdAt,
    modifiedAt: spec.modifiedAt === undefined ? '2026-01-01T00:00:00.000Z' : spec.modifiedAt,
    updatedAt: spec.updatedAt ?? '2026-01-01T00:00:00.000Z',
    sortKey: spec.sortKey ?? noteId,
    orders: spec.orders ?? {},
    values,
    held: spec.held ?? false,
  };
}

export const text = (v: string) => ({ t: 'text', v });
export const num = (v: number) => ({ t: 'number', v });
export const select = (v: string) => ({ t: 'select', v });
export const status = (v: string) => ({ t: 'status', v });
export const multi = (...v: string[]) => ({ t: 'multi', v });
export const check = (v: boolean) => ({ t: 'check', v });
export const date = (start: string, end?: string, tz?: string) => ({
  t: 'date',
  v: { start, ...(end ? { end } : {}), ...(tz ? { tz } : {}) },
});
