import { describe, expect, it } from 'vitest';

import {
  compareDateValues,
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

/** `ValueVectorTests.cs` uses the same vectors. */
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
