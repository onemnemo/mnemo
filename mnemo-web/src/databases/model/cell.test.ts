import { describe, expect, it } from 'vitest';

import { decodeCell, encodeCell, formatNumber, isEmptyCell, stringifyCell } from './cell';
import vectors from './fixtures/value-vectors.json';

/** Shares its table with `ValueVectorTests.cs`. */
describe('cell vectors', () => {
  it.each(vectors.cells)('$name', (vector) => {
    const { json, valid, canonical } = vector;
    const cell = decodeCell(JSON.parse(json));

    expect(cell.kind !== 'raw').toBe(valid);
    if (canonical === null) {
      return;
    }
    const text = stringifyCell(cell);
    if ('hostOnly' in vector && vector.hostOnly) {
      expect(decodeCell(JSON.parse(text))).toEqual(cell);
      expect(decodeCell(JSON.parse(canonical))).toEqual(cell);
      return;
    }
    expect(text).toBe(canonical);
    expect(stringifyCell(decodeCell(JSON.parse(text)))).toBe(text);
  });
});

describe('decodeCell', () => {
  it('reads each tag as its own kind', () => {
    expect(decodeCell({ t: 'phone', v: '1' })).toEqual({ kind: 'text', tag: 'phone', value: '1' });
    expect(decodeCell({ t: 'number', v: 1 })).toEqual({ kind: 'number', value: 1 });
    expect(decodeCell({ t: 'status', v: 'a' })).toEqual({ kind: 'option', tag: 'status', optionId: 'a' });
    expect(decodeCell({ t: 'multi', v: ['a', 'b'] })).toEqual({ kind: 'multi', optionIds: ['a', 'b'] });
    expect(decodeCell({ t: 'check', v: true })).toEqual({ kind: 'check', value: true });
    expect(decodeCell({ t: 'ref', v: ['n'] })).toEqual({ kind: 'ref', noteIds: ['n'] });
    expect(decodeCell({ t: 'date', v: { start: '2026-01-01' } })).toEqual({
      kind: 'date',
      value: { start: '2026-01-01' },
    });
  });

  it('keeps a cell it cannot read as the exact object it was given', () => {
    const json = { t: 'formula', v: { expr: 'a+b' } };
    const cell = decodeCell(json);

    expect(cell).toEqual({ kind: 'raw', json });
    expect(encodeCell(cell)).toBe(json);
  });

  it('keeps unknown keys beside t and v and inside a date', () => {
    const json = { t: 'date', v: { start: '2026-01-01', later: { a: 1 } }, flag: true };

    expect(encodeCell(decodeCell(json))).toEqual(json);
  });

  it('treats a number no double can hold as raw', () => {
    expect(decodeCell({ t: 'number', v: Infinity }).kind).toBe('raw');
    expect(decodeCell({ t: 'number', v: Number.NaN }).kind).toBe('raw');
  });

  it('reads an empty value as valid and writes it back as read', () => {
    for (const json of [
      { t: 'text', v: '' },
      { t: 'multi', v: [] },
      { t: 'check', v: false },
      { t: 'select', v: '' },
    ]) {
      const cell = decodeCell(json);

      expect(cell.kind).not.toBe('raw');
      expect(isEmptyCell(cell)).toBe(true);
      expect(encodeCell(cell)).toEqual(json);
    }
  });

  it('does not call a number or a checked box empty', () => {
    expect(isEmptyCell(decodeCell({ t: 'number', v: 0 }))).toBe(false);
    expect(isEmptyCell(decodeCell({ t: 'check', v: true }))).toBe(false);
  });
});

describe('formatNumber', () => {
  it.each([
    [0, '0'],
    [-0, '0'],
    [1, '1'],
    [-1.5, '-1.5'],
    [1e21, '1e+21'],
    [1e20, '100000000000000000000'],
    [1.5e-7, '1.5e-7'],
    [1e-6, '0.000001'],
    [9007199254740992, '9007199254740992'],
    [5e-324, '5e-324'],
    [Number.MAX_VALUE, '1.7976931348623157e+308'],
    [0.1 + 0.2, '0.30000000000000004'],
  ])('writes %s as %s', (value, text) => {
    expect(formatNumber(value)).toBe(text);
  });

  it('refuses a number that is not finite', () => {
    expect(() => formatNumber(Infinity)).toThrow(RangeError);
    expect(() => formatNumber(Number.NaN)).toThrow(RangeError);
  });
});
