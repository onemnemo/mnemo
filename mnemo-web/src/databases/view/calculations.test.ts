import { describe, expect, it } from 'vitest';

import { PROPERTY_TYPE_NAMES, PROPERTY_TYPES } from '../model/registry';
import { decodePropertyElement, type Property } from '../model/schema';
import { calculate } from './calculations';
import { check, makeRow, multi, num, OPTIONS, select, text } from './test-support';

function prop(type: string, options?: unknown[]): Property {
  const element = decodePropertyElement({ id: 'p', type, ...(options ? { config: { options } } : {}) });
  if (element.kind !== 'item') {
    throw new Error('Expected a property.');
  }
  return element.item;
}

const rowsOf = (...cells: (unknown | undefined)[]) =>
  cells.map((cell, index) => makeRow(`n${index}`, { values: cell === undefined ? {} : { p: cell } }));

describe('counts', () => {
  const p = prop('text');
  const rows = rowsOf(text('a'), text(''), undefined, text('b'));

  it('count_all counts every row', () => {
    expect(calculate('count_all', p, rows)).toBe(4);
    expect(calculate('count_all', p, [])).toBe(0);
  });

  it('counts empty and not empty cells, an empty string being empty', () => {
    expect(calculate('count_empty', p, rows)).toBe(2);
    expect(calculate('count_not_empty', p, rows)).toBe(2);
    expect(calculate('count_values', p, rows)).toBe(2);
  });

  it('percent_empty and percent_not_empty are fractions of the rows', () => {
    expect(calculate('percent_empty', p, rows)).toBe(0.5);
    expect(calculate('percent_not_empty', p, rows)).toBe(0.5);
  });

  it('percent of no rows is null and the counts are zero', () => {
    expect(calculate('percent_empty', p, [])).toBeNull();
    expect(calculate('percent_not_empty', p, [])).toBeNull();
    expect(calculate('count_empty', p, [])).toBe(0);
    expect(calculate('count_values', p, [])).toBe(0);
  });

  it('count_values counts each option of a multi cell', () => {
    const rowsOfMulti = rowsOf(multi('a', 'b'), multi('c'), multi(), undefined);

    expect(calculate('count_values', prop('multi', OPTIONS), rowsOfMulti)).toBe(3);
    expect(calculate('count_not_empty', prop('multi', OPTIONS), rowsOfMulti)).toBe(2);
  });

  it('counts a cell with only deleted options as empty', () => {
    const cells = rowsOf(multi('d'), multi('a', 'd'), multi('gone'));

    expect(calculate('count_empty', prop('multi', OPTIONS), cells)).toBe(2);
    expect(calculate('count_values', prop('multi', OPTIONS), cells)).toBe(1);
    expect(calculate('percent_empty', prop('select', OPTIONS), rowsOf(select('d'), select('a')))).toBe(0.5);
  });

  it('counts the title as empty when the row has no name', () => {
    const named = [makeRow('1', { title: 'x' }), makeRow('2', { title: '' })];

    expect(calculate('count_empty', prop('title'), named)).toBe(1);
  });

  it('counts a cell converted to the property type and a stale one as empty', () => {
    const stale = rowsOf(num(4), { t: 'check', v: true }, select('a'));

    expect(calculate('count_not_empty', prop('text', OPTIONS), stale)).toBe(2);
    expect(calculate('count_not_empty', prop('select', OPTIONS), stale)).toBe(1);
  });

  it('counts created and edited as empty only without a stamp', () => {
    const stamped = [makeRow('1'), makeRow('2', { createdAt: null }), makeRow('3', { createdAt: null, modifiedAt: null, updatedAt: undefined })];

    expect(calculate('count_empty', prop('created'), stamped)).toBe(2);
    expect(calculate('count_empty', prop('edited'), stamped)).toBe(0);
  });
});

describe('number calculations', () => {
  const p = prop('number');

  it('sum, average, min, max and range', () => {
    const rows = rowsOf(num(2), num(8), undefined, num(5));

    expect(calculate('sum', p, rows)).toBe(15);
    expect(calculate('average', p, rows)).toBe(5);
    expect(calculate('min', p, rows)).toBe(2);
    expect(calculate('max', p, rows)).toBe(8);
    expect(calculate('range', p, rows)).toBe(6);
  });

  it('median of an odd count is the middle value', () => {
    expect(calculate('median', p, rowsOf(num(9), num(1), num(5)))).toBe(5);
  });

  it('median of an even count is the mean of the middle two', () => {
    expect(calculate('median', p, rowsOf(num(4), num(1), num(3), num(10)))).toBe(3.5);
  });

  it('is null with no numbers, and a zero is a number', () => {
    for (const id of ['sum', 'average', 'median', 'min', 'max', 'range']) {
      expect(calculate(id, p, [])).toBeNull();
      expect(calculate(id, p, rowsOf(undefined, text('x')))).toBeNull();
    }
    expect(calculate('sum', p, rowsOf(num(0)))).toBe(0);
    expect(calculate('min', p, rowsOf(num(-3), num(0)))).toBe(-3);
  });

  it('answers 0 for a total that is only what rounding left over', () => {
    const p = prop('number');
    const rows = rowsOf(num(0.1), num(0.2), num(-0.3));
    expect(calculate('sum', p, rows)).toBe(0);
    expect(calculate('average', p, rows)).toBe(0);
    expect(calculate('sum', p, rowsOf(num(1e13), num(-1e13), num(1)))).toBe(1);
    expect(calculate('sum', p, rowsOf(num(3e-11)))).toBe(3e-11);
  });

  it('reads a text cell that holds a number', () => {
    expect(calculate('sum', p, rowsOf(text('1.5'), text('2'), text('x')))).toBe(3.5);
  });
});

describe('check calculations', () => {
  const p = prop('check');
  const rows = rowsOf(check(true), check(false), undefined, check(true));

  it('checked, unchecked and percent_checked', () => {
    expect(calculate('checked', p, rows)).toBe(2);
    expect(calculate('unchecked', p, rows)).toBe(2);
    expect(calculate('percent_checked', p, rows)).toBe(0.5);
    expect(calculate('count_all', p, rows)).toBe(4);
  });

  it('is zero and null with no rows', () => {
    expect(calculate('checked', p, [])).toBe(0);
    expect(calculate('unchecked', p, [])).toBe(0);
    expect(calculate('percent_checked', p, [])).toBeNull();
  });
});

describe('what a type offers', () => {
  it('returns null for an id the type does not offer, an unknown id and an unknown type', () => {
    expect(calculate('sum', prop('text'), rowsOf(text('1')))).toBeNull();
    expect(calculate('checked', prop('number'), rowsOf(num(1)))).toBeNull();
    expect(calculate('count_empty', prop('check'), rowsOf(check(true)))).toBeNull();
    expect(calculate('count_unique', prop('text'), rowsOf(text('1')))).toBeNull();
    expect(calculate('count_all', prop('rollup'), rowsOf(text('1')))).toBeNull();
    expect(calculate('count_all', { ...prop('text'), deleted: true }, rowsOf(text('1')))).toBeNull();
  });

  it('answers every calculation a type offers on every type, and nothing else', () => {
    const rows = rowsOf(num(1), text('x'), check(true), select('a'), multi('a'));
    for (const type of PROPERTY_TYPE_NAMES) {
      for (const id of PROPERTY_TYPES[type].calculations) {
        const result = calculate(id, prop(type, OPTIONS), rows);

        expect(result === null || Number.isFinite(result)).toBe(true);
        expect(['sum', 'average', 'median', 'min', 'max', 'range'].includes(id) ? true : result !== null).toBe(true);
      }
    }
  });
});
