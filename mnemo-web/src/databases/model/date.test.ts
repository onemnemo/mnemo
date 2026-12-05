import { describe, expect, it } from 'vitest';

import {
  compareDateValues,
  dayOf,
  encodeDateValue,
  formatInstant,
  instantOf,
  isValidDateValue,
  MAX_INSTANT,
  MIN_INSTANT,
  parseDateValue,
} from './date';
import vectors from './fixtures/value-vectors.json';

function parsed(json: unknown) {
  const value = parseDateValue(json);
  if (!value) {
    throw new Error('Expected a valid date value.');
  }
  return value;
}

/** Shares its table with `ValueVectorTests.cs`. */
describe('date vectors', () => {
  it.each(vectors.dates)('is valid or not as the vector says: $name', ({ json, valid }) => {
    const value = parseDateValue(json);

    expect(value !== null).toBe(valid);
    if (value) {
      expect(isValidDateValue(value)).toBe(true);
    }
  });

  it.each(vectors.dateOrder)('orders as the vector says: $name', ({ a, b, zone, expected }) => {
    expect(Math.sign(compareDateValues(parsed(a), parsed(b), zone))).toBe(expected);
    expect(Math.sign(compareDateValues(parsed(b), parsed(a), zone))).toBe(expected === 0 ? 0 : -expected);
  });

  it.each(vectors.instants)('starts at the vector instant: $name', ({ value, zone, utc }) => {
    expect(formatInstant(instantOf(parsed(value), zone))).toBe(utc);
  });
});

describe('parseDateValue', () => {
  it('keeps unknown keys and writes them back after the known ones', () => {
    const value = parsed({ future: [1], start: '2026-01-01' });

    expect(value.extra).toEqual({ future: [1] });
    expect(Object.keys(encodeDateValue(value))).toEqual(['start', 'future']);
  });

  it('writes start, end and tz in that order', () => {
    const value = parsed({ tz: 'Europe/Oslo', end: '2026-01-02T10:00', start: '2026-01-01T09:00' });

    expect(Object.keys(encodeDateValue(value))).toEqual(['start', 'end', 'tz']);
  });

  it('checks a value built in code', () => {
    expect(isValidDateValue({ start: '2026-01-01', tz: 'Europe/Oslo' })).toBe(false);
    expect(isValidDateValue({ start: '2026-01-02', end: '2026-01-01' })).toBe(false);
    expect(isValidDateValue({ start: '2026-01-01T10:00', tz: 'Europe/Oslo' })).toBe(true);
  });
});

describe('instants', () => {
  it('clamps to the first and last instant of years 0001 to 9999', () => {
    expect(instantOf({ start: '0001-01-01' }, 'Etc/GMT-14')).toBe(MIN_INSTANT);
    expect(instantOf({ start: '9999-12-31T23:59', tz: 'Etc/GMT+12' }, 'UTC')).toBe(MAX_INSTANT);
  });

  it('refuses to resolve text that is not a date', () => {
    expect(() => instantOf({ start: 'tomorrow' }, 'UTC')).toThrow();
  });
});

describe('dayOf', () => {
  const at = (iso: string) => Date.parse(iso);

  it('gives the day in the zone, not in UTC', () => {
    expect(dayOf(at('2026-01-01T15:30:00Z'), 'Asia/Tokyo')).toBe('2026-01-02');
    expect(dayOf(at('2026-01-01T15:30:00Z'), 'UTC')).toBe('2026-01-01');
    expect(dayOf(at('2026-01-01T00:30:00Z'), 'America/New_York')).toBe('2025-12-31');
  });

  it('follows the offset change on a daylight saving day', () => {
    expect(dayOf(at('2026-03-28T22:59:59Z'), 'Europe/Oslo')).toBe('2026-03-28');
    expect(dayOf(at('2026-03-28T23:00:00Z'), 'Europe/Oslo')).toBe('2026-03-29');
    expect(dayOf(at('2026-10-24T21:59:59Z'), 'Europe/Oslo')).toBe('2026-10-24');
    expect(dayOf(at('2026-10-24T22:00:00Z'), 'Europe/Oslo')).toBe('2026-10-25');
    expect(dayOf(at('2026-10-25T22:59:59Z'), 'Europe/Oslo')).toBe('2026-10-25');
    expect(dayOf(at('2026-10-25T23:00:00Z'), 'Europe/Oslo')).toBe('2026-10-26');
  });

  it('counts a zone it does not know as UTC', () => {
    expect(dayOf(at('2026-01-01T23:30:00Z'), 'Not/AZone')).toBe('2026-01-01');
  });

  it('stays inside years 0001 to 9999', () => {
    expect(dayOf(MIN_INSTANT, 'America/New_York')).toBe('0001-01-01');
    expect(dayOf(MAX_INSTANT, 'Asia/Tokyo')).toBe('9999-12-31');
  });
});

describe('zone offsets read from the cache', () => {
  it('give the same instants as the first read, on and around a change day, in either order', () => {
    const wall = (start: string) => ({ start, tz: 'Europe/Oslo' });
    const read = () =>
      ['2026-03-29T03:30', '2026-03-29T01:30', '2026-03-29T02:30', '2026-03-30T00:00', '2026-03-28T23:59'].map((start) =>
        formatInstant(instantOf(wall(start), 'UTC')),
      );

    const first = read();
    expect(first).toEqual([
      '2026-03-29T01:30:00.000Z',
      '2026-03-29T00:30:00.000Z',
      '2026-03-29T01:30:00.000Z',
      '2026-03-29T22:00:00.000Z',
      '2026-03-28T22:59:00.000Z',
    ]);
    expect(read()).toEqual(first);
  });
});
