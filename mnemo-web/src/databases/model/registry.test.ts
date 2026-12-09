import { describe, expect, it } from 'vitest';

import { hasIcon } from '@/components/icon/icon-registry';

import { type CellValue, decodeCell, encodeCell } from './cell';
import { isDrawn } from '../layout/layouts';
import vectors from './fixtures/value-vectors.json';
import {
  convert,
  PROPERTY_TYPE_NAMES,
  PROPERTY_TYPES,
  read,
  readInstant,
  type ReadableRow,
  specOf,
  STATUS_GROUP_NAMES,
} from './registry';
import { decodePropertyElement, type Property } from './schema';

/** Shares its tables with `ValueVectorTests.cs`. */
describe('type vectors', () => {
  it.each(vectors.types)('$type', ({ type, valueTag, known }) => {
    expect(specOf(type) !== null).toBe(known);
    expect(specOf(type)?.valueTag ?? null).toBe(valueTag);
  });

  it('lists exactly the known types', () => {
    expect([...PROPERTY_TYPE_NAMES].sort()).toEqual(vectors.types.filter((v) => v.known).map((v) => v.type).sort());
  });
});

describe('layout and status group vectors', () => {
  it.each(vectors.layouts)('layout $name', ({ name, known }) => {
    expect(isDrawn(name)).toBe(known);
  });

  it.each(vectors.statusGroups)('status group $name', ({ name, known }) => {
    expect((STATUS_GROUP_NAMES as readonly string[]).includes(name)).toBe(known);
  });
});

function optionsOf(options: unknown) {
  if (options === undefined) {
    return undefined;
  }
  const element = decodePropertyElement({ id: 'p', config: { options } });
  return element.kind === 'item' ? element.item.config?.options : undefined;
}

describe('conversion vectors', () => {
  it.each(vectors.conversions)('$name', ({ cell, toType, options, expected }) => {
    const converted = convert(decodeCell(cell), toType, optionsOf(options));

    expect(converted === null ? null : encodeCell(converted)).toEqual(expected);
  });

  it('covers every target type', () => {
    const targets = new Set(vectors.conversions.map((vector) => vector.toType));
    for (const type of PROPERTY_TYPE_NAMES) {
      expect(targets.has(type)).toBe(true);
    }
  });
});

describe('PROPERTY_TYPES', () => {
  it('has one entry per type, keyed by its own name', () => {
    for (const type of PROPERTY_TYPE_NAMES) {
      expect(PROPERTY_TYPES[type].type).toBe(type);
    }
  });

  it('groups on every type but the title, and sorts on every type', () => {
    const groupable = PROPERTY_TYPE_NAMES.filter((type) => PROPERTY_TYPES[type].groupable);

    expect(groupable.sort()).toEqual(PROPERTY_TYPE_NAMES.filter((type) => type !== 'title').sort());
    expect(PROPERTY_TYPE_NAMES.every((type) => PROPERTY_TYPES[type].sortable)).toBe(true);
  });

  it('gives each type an icon, a label key and a first condition and calculation', () => {
    for (const type of PROPERTY_TYPE_NAMES) {
      const spec = PROPERTY_TYPES[type];
      expect(hasIcon(spec.icon)).toBe(true);
      expect(spec.labelKey).toBe(`DatabasePropertyType${type.charAt(0).toUpperCase()}${type.slice(1)}`);
      expect(spec.conditions.length).toBeGreaterThan(0);
      expect(spec.calculations[0]).toBe('count_all');
    }
  });

  it('offers the conditions of its kind of value', () => {
    expect(PROPERTY_TYPES.number.conditions.slice(0, 2)).toEqual(['is', 'is_not']);
    expect(PROPERTY_TYPES.multi.conditions[0]).toBe('contains');
    expect(PROPERTY_TYPES.check.conditions).toEqual(['is', 'is_not']);
    expect(PROPERTY_TYPES.created.conditions).toContain('between');
    expect(PROPERTY_TYPES.url.conditions).toEqual(PROPERTY_TYPES.text.conditions);
  });

  it('offers sums only on numbers and checked counts only on checks', () => {
    expect(PROPERTY_TYPES.number.calculations).toContain('median');
    expect(PROPERTY_TYPES.text.calculations).not.toContain('sum');
    expect(PROPERTY_TYPES.check.calculations).toEqual(['count_all', 'checked', 'unchecked', 'percent_checked']);
  });

  it('knows no spec for an unknown type', () => {
    expect(specOf('rollup')).toBeNull();
    expect(specOf(undefined)).toBeNull();
  });
});

const row = (overrides: Partial<ReadableRow> = {}): ReadableRow => ({
  title: 'Dune',
  createdAt: '2026-01-02T03:04:05.678+00:00',
  modifiedAt: '2026-02-03T10:00:00+00:00',
  updatedAt: '2026-02-03T09:00:00+00:00',
  values: {},
  ...overrides,
});

const property = (type: string, config?: unknown): Property => {
  const element = decodePropertyElement({ id: 'p', type, ...(config === undefined ? {} : { config }) });
  if (element.kind !== 'item') {
    throw new Error('Expected a property.');
  }
  return element.item;
};

const text = (value: string): CellValue => ({ kind: 'text', tag: 'text', value });

describe('read', () => {
  it('reads the title as a text cell, empty or not', () => {
    expect(read(row(), property('title'))).toEqual(text('Dune'));
    expect(read(row({ title: '' }), property('title'))).toEqual(text(''));
  });

  it('reads the stored cell when it has the type\'s tag', () => {
    const stored = text('hi');

    expect(read(row({ values: { p: stored } }), property('text'))).toBe(stored);
    expect(read(row(), property('text'))).toBeNull();
  });

  it('reads a cell left by another type through convert', () => {
    const opts = { options: [{ id: 'o1', name: 'Red' }] };

    expect(read(row({ values: { p: { kind: 'option', tag: 'select', optionId: 'o1' } } }), property('text', opts))).toEqual(
      text('Red'),
    );
    expect(read(row({ values: { p: { kind: 'check', value: true } } }), property('number'))).toBeNull();
  });

  it('reads a raw cell and an unknown type as empty', () => {
    expect(read(row({ values: { p: { kind: 'raw', json: 1 } } }), property('text'))).toBeNull();
    expect(read(row({ values: { p: text('x') } }), property('rollup'))).toBeNull();
  });

  it('reads created as a UTC minute and empty when the note is not on this device', () => {
    expect(read(row(), property('created'))).toEqual({
      kind: 'date',
      value: { start: '2026-01-02T03:04', tz: 'UTC' },
    });
    expect(read(row({ createdAt: null }), property('created'))).toBeNull();
  });

  it('reads edited as the later of the note edit and the cell edit', () => {
    expect(read(row(), property('edited'))).toEqual({ kind: 'date', value: { start: '2026-02-03T10:00', tz: 'UTC' } });
    expect(
      read(row({ updatedAt: '2026-03-01T00:00:00.500+00:00' }), property('edited')),
    ).toEqual({ kind: 'date', value: { start: '2026-03-01T00:00', tz: 'UTC' } });
  });
});

describe('readInstant', () => {
  it('gives the exact milliseconds of created', () => {
    expect(readInstant(row(), 'created')).toBe(Date.parse('2026-01-02T03:04:05.678Z'));
  });

  it('takes the later of modifiedAt and updatedAt for edited, in milliseconds', () => {
    const later = row({ updatedAt: '2026-02-03T10:00:00.250+00:00' });

    expect(readInstant(later, 'edited')).toBe(Date.parse('2026-02-03T10:00:00.250Z'));
    expect(readInstant(row(), 'edited')).toBe(Date.parse('2026-02-03T10:00:00Z'));
  });

  it('compares stamps of different offsets as instants, not as text', () => {
    const mixed = row({ modifiedAt: '2026-02-03T11:00:00+02:00', updatedAt: '2026-02-03T09:30:00+00:00' });

    expect(readInstant(mixed, 'edited')).toBe(Date.parse('2026-02-03T09:30:00Z'));
  });

  it('falls back to the stamp it has, and is null with none or for another type', () => {
    expect(readInstant(row({ modifiedAt: null }), 'edited')).toBe(Date.parse('2026-02-03T09:00:00Z'));
    expect(readInstant(row({ modifiedAt: null, updatedAt: null }), 'edited')).toBeNull();
    expect(readInstant(row(), 'text')).toBeNull();
  });
});
