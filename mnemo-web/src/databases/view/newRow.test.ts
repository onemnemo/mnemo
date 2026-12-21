import { describe, expect, it } from 'vitest';

import { emptyAfterConversion, newRowCells, newRowClear } from './newRow';
import { BASE_PROPERTIES, check, date, makeRow, multi, num, OPTIONS, property, schemaOf, select, text, viewOf } from './test-support';
import { propertyById } from '../model/schema';

function cellsFor(view: Record<string, unknown>, groupKey: string, properties: unknown[] = BASE_PROPERTIES) {
  const schema = schemaOf(view, properties);
  return newRowCells(viewOf(schema), schema, groupKey);
}

const filter = (propertyId: string, condition: string, value: unknown, id = `f-${propertyId}`) => ({
  id,
  propertyId,
  condition,
  value,
});

describe('newRowCells', () => {
  it('gives a grouped multi the group option and the contains option', () => {
    const view = { group: { propertyId: 'mu' }, filters: [filter('mu', 'contains', ['c'])] };

    expect(cellsFor(view, 'opt:a').mu).toEqual({ kind: 'multi', optionIds: ['a', 'c'] });
    expect(cellsFor(view, 'opt:c').mu).toEqual({ kind: 'multi', optionIds: ['c'] });
  });

  it('gives a row added to a text or number group that value', () => {
    expect(cellsFor({ group: { propertyId: 'txt' } }, 'text:Draft').txt).toEqual({ kind: 'text', tag: 'text', value: 'Draft' });
    expect(cellsFor({ group: { propertyId: 'num' } }, 'num:7').num).toEqual({ kind: 'number', value: 7 });
    expect(cellsFor({ group: { propertyId: 'num' } }, 'none')).toEqual({});
    expect(cellsFor({ group: { propertyId: 'dt' } }, 'month:2026-12').dt).toEqual({ kind: 'date', value: { start: '2026-12-01' } });
  });

  it('starts empty for a view with no filters or group', () => {
    expect(cellsFor({}, 'all')).toEqual({});
  });

  it('takes a single option, a checkbox and a text from is filters', () => {
    const cells = cellsFor(
      {
        filters: [
          filter('sel', 'is', ['b']),
          filter('ck', 'is', true),
          filter('txt', 'is', 'Draft'),
          filter('st', 'is', ['s2']),
          filter('mu', 'contains', ['c']),
        ],
      },
      'all',
    );

    expect(cells).toEqual({
      sel: { kind: 'option', tag: 'select', optionId: 'b' },
      ck: { kind: 'check', value: true },
      txt: { kind: 'text', tag: 'text', value: 'Draft' },
      st: { kind: 'option', tag: 'status', optionId: 's2' },
      mu: { kind: 'multi', optionIds: ['c'] },
    });
  });

  it('ignores filters that name more than one value, other conditions and inactive filters', () => {
    const cells = cellsFor(
      {
        filters: [
          filter('sel', 'is', ['a', 'b']),
          filter('sel', 'is_not', ['a'], 'f2'),
          filter('ck', 'is_not', true),
          filter('num', 'is', 3),
          filter('txt', 'contains', 'x'),
          filter('title', 'is', 'x'),
          filter('mu', 'does_not_contain', ['a']),
          filter('gone', 'is', ['a']),
          filter('st', 'is', ['nope']),
          filter('txt', 'is', ''),
        ],
      },
      'all',
    );

    expect(cells).toEqual({});
  });

  it('does not take a deleted option', () => {
    expect(cellsFor({ filters: [filter('sel', 'is', ['d'])] }, 'all')).toEqual({});
  });

  it('lets the first of two filters on one property win', () => {
    const cells = cellsFor({ filters: [filter('sel', 'is', ['a'], 'f1'), filter('sel', 'is', ['b'], 'f2')] }, 'all');

    expect(cells.sel).toEqual({ kind: 'option', tag: 'select', optionId: 'a' });
  });

  it('takes the group the row was added in, ahead of a filter on the same property', () => {
    const view = { group: { propertyId: 'sel' }, filters: [filter('sel', 'is', ['a']), filter('ck', 'is', true)] };

    expect(cellsFor(view, 'opt:b')).toEqual({
      sel: { kind: 'option', tag: 'select', optionId: 'b' },
      ck: { kind: 'check', value: true },
    });
  });

  it('takes nothing from the no value group, the all group or a group that is not live', () => {
    const view = { group: { propertyId: 'sel' } };

    expect(cellsFor(view, 'none')).toEqual({});
    expect(cellsFor(view, 'all')).toEqual({});
    expect(cellsFor(view, 'opt:d')).toEqual({});
    expect(cellsFor(view, 'opt:zz')).toEqual({});
  });

  it('takes a status, a multi and a check group', () => {
    expect(cellsFor({ group: { propertyId: 'st' } }, 'opt:s1')).toEqual({ st: { kind: 'option', tag: 'status', optionId: 's1' } });
    expect(cellsFor({ group: { propertyId: 'mu' } }, 'opt:a')).toEqual({ mu: { kind: 'multi', optionIds: ['a'] } });
    expect(cellsFor({ group: { propertyId: 'ck' } }, 'check:false')).toEqual({ ck: { kind: 'check', value: false } });
  });

  it('takes nothing from a group that cannot apply', () => {
    expect(cellsFor({ group: { propertyId: 'txt' } }, 'opt:a')).toEqual({});
  });
});

describe('newRowClear', () => {
  const clearFor = (view: Record<string, unknown>, groupKey: string) => {
    const schema = schemaOf(view);
    return newRowClear(viewOf(schema), schema, groupKey, newRowCells(viewOf(schema), schema, groupKey));
  };

  it('leaves the status empty for a row added to the no status group', () => {
    expect(clearFor({ group: { propertyId: 'st' } }, 'none')).toEqual(['st']);
    expect(clearFor({ group: { propertyId: 'st' } }, 'opt:s1')).toEqual([]);
  });

  it('leaves the status empty under an is empty filter, and nothing for other types', () => {
    expect(clearFor({ filters: [filter('st', 'is_empty', null)] }, 'all')).toEqual(['st']);
    expect(clearFor({ filters: [filter('sel', 'is_empty', null)] }, 'all')).toEqual([]);
    expect(clearFor({ group: { propertyId: 'sel' } }, 'none')).toEqual([]);
    expect(clearFor({}, 'all')).toEqual([]);
  });

  it('does not clear a status a filter sets', () => {
    expect(clearFor({ group: { propertyId: 'st' }, filters: [filter('st', 'is', ['s2'])] }, 'none')).toEqual([]);
  });
});

describe('emptyAfterConversion', () => {
  const schema = schemaOf({}, [property('title', 'title'), property('p', 'select', OPTIONS)]);
  const p = propertyById(schema, 'p');
  if (!p) {
    throw new Error('Expected property p.');
  }
  const rowOf = (noteId: string, cell?: unknown) => makeRow(noteId, { values: cell === undefined ? {} : { p: cell } });

  it('counts the cells that show a value now and none after', () => {
    const rows = [rowOf('a', select('a')), rowOf('b', select('d')), rowOf('c'), rowOf('d', select('b'))];

    expect(emptyAfterConversion(rows, p, 'number')).toBe(3);
    expect(emptyAfterConversion(rows, p, 'text')).toBe(1);
    expect(emptyAfterConversion(rows, p, 'multi')).toBe(1);
  });

  it('leaves out rows in the trash', () => {
    const rows = [rowOf('a', select('a')), makeRow('b', { held: true, values: { p: select('b') } })];

    expect(emptyAfterConversion(rows, p, 'number')).toBe(1);
  });

  it('counts text, number and date values as kept on a change to an option type', () => {
    const textual = schemaOf({}, [property('title', 'title'), property('t', 'text')]);
    const t = propertyById(textual, 't');
    if (!t) {
      throw new Error('Expected property t.');
    }
    const rows = [
      makeRow('a', { values: { t: text('Red') } }),
      makeRow('b', { values: { t: num(4) } }),
      makeRow('c', { values: { t: date('2026-12-05') } }),
      makeRow('d', { values: { t: text('x'.repeat(201)) } }),
    ];

    expect(emptyAfterConversion(rows, t, 'select')).toBe(1);
    expect(emptyAfterConversion(rows.slice(0, 3), t, 'select')).toBe(0);
    expect(emptyAfterConversion(rows, t, 'status')).toBe(1);
    expect(emptyAfterConversion(rows, t, 'multi')).toBe(1);
  });

  it('counts a date with an end or a time zone, which an option name cannot hold', () => {
    const dates = { ...p, type: 'date' };
    const rows = [
      rowOf('a', date('2026-12-05')),
      rowOf('b', date('2026-12-05', '2026-12-07')),
      rowOf('c', date('2026-12-05T09:30', undefined, 'Europe/Oslo')),
    ];

    expect(emptyAfterConversion(rows, dates, 'select')).toBe(2);
    expect(emptyAfterConversion(rows, dates, 'text')).toBe(0);
  });

  it('is zero for the same type and for an unknown current type', () => {
    expect(emptyAfterConversion([rowOf('a', select('a'))], p, 'select')).toBe(0);
    expect(emptyAfterConversion([rowOf('a', select('a'))], { ...p, type: 'rollup' }, 'text')).toBe(0);
  });

  it('does not count a cell that already shows empty', () => {
    const stale = [rowOf('a', num(4)), rowOf('b', check(true)), rowOf('c', text(''))];

    expect(emptyAfterConversion(stale, p, 'number')).toBe(0);
  });

  it('counts a text cell that does not read as the new type', () => {
    const textProperty = { ...p, type: 'text' };
    const rows = [rowOf('a', text('12')), rowOf('b', text('twelve')), rowOf('c', text(''))];

    expect(emptyAfterConversion(rows, textProperty, 'number')).toBe(1);
    expect(emptyAfterConversion(rows, textProperty, 'check')).toBe(2);
  });

  it('counts a multi cell that holds no live option', () => {
    const multiProperty = { ...p, type: 'multi' };
    const rows = [rowOf('a', multi('d')), rowOf('b', multi('a', 'd')), rowOf('c', multi('a'))];

    expect(emptyAfterConversion(rows, multiProperty, 'select')).toBe(1);
  });
});
