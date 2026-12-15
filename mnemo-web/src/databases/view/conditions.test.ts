import { describe, expect, it } from 'vitest';

import { decodeCell } from '../model/cell';
import type { ReadableRow } from '../model/registry';
import { decodePropertyElement, type Property, type ViewFilter } from '../model/schema';
import { compileFilter } from './conditions';
import cases from './fixtures/filter-cases.json';

interface Case {
  name: string;
  type: string;
  condition: string;
  value?: unknown;
  cell?: unknown;
  title?: string;
  options?: unknown;
  zone?: string;
  locale?: string;
  stamps?: { createdAt?: string | null; modifiedAt?: string | null; updatedAt?: string | null };
  result: boolean | 'inactive';
}

function propertyOf(type: string, options: unknown): Property {
  const element = decodePropertyElement({ id: 'p', type, ...(options === undefined ? {} : { config: { options } }) });
  if (element.kind !== 'item') {
    throw new Error('Expected a property.');
  }
  return element.item;
}

function rowOf(entry: Case): ReadableRow {
  return {
    title: entry.title ?? '',
    createdAt: '2026-01-01T00:00:00Z',
    modifiedAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...entry.stamps,
    values: entry.cell === undefined ? {} : { p: decodeCell(entry.cell) },
  };
}

describe('filter cases', () => {
  it.each((cases.cases as Case[]).map((entry) => [entry.name, entry] as const))('%s', (_name, entry) => {
    const filter: ViewFilter = {
      id: 'f',
      propertyId: 'p',
      condition: entry.condition,
      ...('value' in entry ? { value: entry.value } : {}),
    };

    const predicate = compileFilter(filter, propertyOf(entry.type, entry.options), {
      zone: entry.zone ?? 'UTC',
      locale: entry.locale ?? 'en',
    });

    if (entry.result === 'inactive') {
      expect(predicate).toBeNull();
    } else {
      expect(predicate).not.toBeNull();
      expect(predicate?.(rowOf(entry))).toBe(entry.result);
    }
  });

  it('has a case for every condition of every type', () => {
    const seen = new Set((cases.cases as Case[]).map((entry) => `${entry.type}:${entry.condition}`));
    const missing = [
      ['text', ['contains', 'does_not_contain', 'is', 'is_not', 'starts_with', 'ends_with', 'is_empty', 'is_not_empty']],
      ['number', ['is', 'is_not', 'gt', 'lt', 'gte', 'lte', 'is_empty', 'is_not_empty']],
      ['select', ['is', 'is_not', 'is_empty', 'is_not_empty']],
      ['status', ['is', 'is_not']],
      ['multi', ['contains', 'does_not_contain', 'is_empty', 'is_not_empty']],
      ['date', ['is', 'before', 'after', 'on_or_before', 'on_or_after', 'between', 'is_empty', 'is_not_empty']],
      ['check', ['is', 'is_not']],
    ].flatMap(([type, conditions]) => (conditions as string[]).map((condition) => `${type}:${condition}`)).filter(
      (key) => !seen.has(key),
    );

    expect(missing).toEqual([]);
  });
});

describe('compileFilter', () => {
  const ctx = { zone: 'UTC', locale: 'en' };
  const filter: ViewFilter = { id: 'f', propertyId: 'p', condition: 'is_empty' };

  it('is inactive without a property, for a deleted property and without a condition', () => {
    expect(compileFilter(filter, undefined, ctx)).toBeNull();
    expect(compileFilter(filter, { ...propertyOf('text', undefined), deleted: true }, ctx)).toBeNull();
    expect(compileFilter({ id: 'f', propertyId: 'p' }, propertyOf('text', undefined), ctx)).toBeNull();
  });

  it('survives a locale tag that is not valid', () => {
    const predicate = compileFilter(
      { id: 'f', propertyId: 'p', condition: 'contains', value: 'A' },
      propertyOf('text', undefined),
      { zone: 'UTC', locale: 'not a locale' },
    );

    expect(predicate?.({ ...rowOf({ name: '', type: 'text', condition: '', result: true, cell: { t: 'text', v: 'abc' } }) })).toBe(true);
  });
});
