import { describe, expect, it } from 'vitest';

import type { DatabaseRow } from '../api';
import { type RunViewInput, runView, type ViewResult } from './engine';
import {
  BASE_PROPERTIES,
  check,
  date,
  makeRow,
  multi,
  num,
  OPTIONS,
  property,
  type RowSpec,
  schemaOf,
  select,
  status,
  text,
  viewOf,
} from './test-support';

function run(
  view: Record<string, unknown>,
  rows: readonly DatabaseRow[],
  extra: Partial<RunViewInput> = {},
  properties: unknown[] = BASE_PROPERTIES,
): ViewResult {
  const schema = schemaOf(view, properties);
  return runView({
    schema,
    view: viewOf(schema),
    rows,
    search: '',
    zone: 'UTC',
    locale: 'en',
    hideEmptyDefault: false,
    ...extra,
  });
}

const ids = (rows: readonly DatabaseRow[]) => rows.map((row) => row.noteId);
const allIds = (result: ViewResult) => ids(result.groups.flatMap((group) => group.rows));
const rowWith = (noteId: string, values: Record<string, unknown>, spec: RowSpec = {}) =>
  makeRow(noteId, { ...spec, values });
const sortBy = (propertyId: string, direction = 'asc', id = `s-${propertyId}`) => ({ id, propertyId, direction });

describe('the shape of a result', () => {
  it('returns one group named all for a view that does not group', () => {
    const result = run({}, [makeRow('a'), makeRow('b')]);

    expect(result.groups.map((group) => group.key)).toEqual(['all']);
    expect(result.groups[0].value).toBeNull();
    expect(ids(result.groups[0].rows)).toEqual(['a', 'b']);
    expect(result).toMatchObject({ total: 2, shown: 2, inactiveGroup: false, inactiveFilterIds: [], inactiveSortIds: [] });
  });

  it('returns an empty group for no rows', () => {
    const result = run({}, []);

    expect(result.groups).toHaveLength(1);
    expect(result).toMatchObject({ total: 0, shown: 0 });
  });

  it('never shows a held row and does not count it in the total', () => {
    const rows = [makeRow('a'), makeRow('b', { held: true }), makeRow('c')];
    const result = run({ group: { propertyId: 'ck' } }, rows, { calcs: { title: 'count_all' } });

    expect(allIds(result)).toEqual(['a', 'c']);
    expect(result.total).toBe(2);
    expect(result.calcs.title).toBe(2);
  });

  it('does not change its input and gives the same output twice', () => {
    const rows = [
      rowWith('a', { num: num(2), sel: select('a') }, { title: 'x' }),
      rowWith('b', { num: num(1), sel: select('b') }, { title: 'y' }),
    ];
    const before = JSON.stringify(rows);
    const view = {
      filters: [{ id: 'f', propertyId: 'num', condition: 'gt', value: 0 }],
      sorts: [sortBy('num')],
      group: { propertyId: 'sel' },
    };

    const first = run(view, rows, { calcs: { num: 'sum' } });
    const second = run(view, rows, { calcs: { num: 'sum' } });

    expect(second).toEqual(first);
    expect(JSON.stringify(rows)).toBe(before);
  });

  it('gives the same output whatever order the rows arrive in', () => {
    const rows = Array.from({ length: 30 }, (_, i) =>
      rowWith(
        `n${String(i).padStart(2, '0')}`,
        { num: num(i % 4), sel: select(['a', 'b', 'c'][i % 3]) },
        { sortKey: `k${i % 5}` },
      ),
    );
    const view = { sorts: [sortBy('num')], group: { propertyId: 'sel' } };

    expect(run(view, [...rows].reverse())).toEqual(run(view, rows));
  });
});

describe('sorting', () => {
  it('orders by (sortKey, noteId) by code unit when the view has no sort', () => {
    const rows = [
      makeRow('b', { sortKey: 'a' }),
      makeRow('a', { sortKey: 'b' }),
      makeRow('c', { sortKey: 'a' }),
      makeRow('Z', { sortKey: 'a' }),
    ];

    expect(allIds(run({}, rows))).toEqual(['Z', 'b', 'c', 'a']);
  });

  it('orders by the keys of the view itself, which also break sort ties', () => {
    const rows = [
      rowWith('a', { num: num(1) }, { sortKey: 'a', orders: { v: 'z' } }),
      rowWith('b', { num: num(1) }, { sortKey: 'b', orders: { other: '0' } }),
      rowWith('c', { num: num(0) }, { sortKey: 'c' }),
    ];

    expect(allIds(run({}, rows))).toEqual(['b', 'c', 'a']);
    expect(allIds(run({ sorts: [sortBy('num')] }, rows))).toEqual(['c', 'b', 'a']);
    expect(allIds(run({ group: { propertyId: 'num' } }, rows))).toEqual(['c', 'b', 'a']);
  });

  it('falls back to the row order for equal sort values, duplicate sort keys included', () => {
    const rows = [
      rowWith('d', { num: num(1) }, { sortKey: 'm' }),
      rowWith('c', { num: num(1) }, { sortKey: 'm' }),
      rowWith('b', { num: num(1) }, { sortKey: 'a' }),
      rowWith('a', { num: num(0) }, { sortKey: 'z' }),
    ];

    expect(allIds(run({ sorts: [sortBy('num')] }, rows))).toEqual(['a', 'b', 'c', 'd']);
    expect(allIds(run({ sorts: [sortBy('num', 'desc')] }, rows))).toEqual(['b', 'c', 'd', 'a']);
  });

  it('puts empty values last in both directions', () => {
    const rows = [rowWith('a', {}), rowWith('b', { num: num(2) }), rowWith('c', { num: num(0) }), rowWith('d', { num: num(1) })];

    expect(allIds(run({ sorts: [sortBy('num')] }, rows))).toEqual(['c', 'd', 'b', 'a']);
    expect(allIds(run({ sorts: [sortBy('num', 'desc')] }, rows))).toEqual(['b', 'd', 'c', 'a']);
  });

  it('applies sorts in order and lets a later one break ties', () => {
    const rows = [
      rowWith('a', { sel: select('b'), num: num(1) }),
      rowWith('b', { sel: select('a'), num: num(2) }),
      rowWith('c', { sel: select('a'), num: num(1) }),
      rowWith('d', { sel: select('b'), num: num(2) }),
    ];

    expect(allIds(run({ sorts: [sortBy('sel'), sortBy('num', 'desc')] }, rows))).toEqual(['b', 'c', 'd', 'a']);
  });

  it('sorts text with numbers in order, ignoring case, and an empty title last', () => {
    const rows = [
      makeRow('1', { title: 'item 10' }),
      makeRow('2', { title: 'Item 9' }),
      makeRow('3', { title: '' }),
      makeRow('4', { title: 'apple' }),
    ];

    expect(allIds(run({ sorts: [sortBy('title')] }, rows))).toEqual(['4', '2', '1', '3']);
  });

  it('sorts select by option position, not by name', () => {
    const rows = [
      rowWith('a', { sel: select('c') }),
      rowWith('b', { sel: select('a') }),
      rowWith('c', { sel: select('d') }),
      rowWith('d', { sel: select('b') }),
    ];

    expect(allIds(run({ sorts: [sortBy('sel')] }, rows))).toEqual(['b', 'd', 'a', 'c']);
  });

  it('sorts status by group, then by option position', () => {
    const rows = [
      rowWith('a', { st: status('s2') }),
      rowWith('b', { st: status('s3') }),
      rowWith('c', { st: status('s0') }),
      rowWith('d', { st: status('s1') }),
    ];

    expect(allIds(run({ sorts: [sortBy('st')] }, rows))).toEqual(['d', 'c', 'a', 'b']);
  });

  it('sorts multi by its first option, then by how many it holds', () => {
    const rows = [
      rowWith('a', { mu: multi('b') }),
      rowWith('b', { mu: multi('a', 'c') }),
      rowWith('c', { mu: multi('a') }),
      rowWith('d', { mu: multi() }),
    ];

    expect(allIds(run({ sorts: [sortBy('mu')] }, rows))).toEqual(['c', 'b', 'a', 'd']);
  });

  it('sorts check with unchecked first and a missing cell as unchecked', () => {
    const rows = [rowWith('a', { ck: check(true) }), rowWith('b', {}), rowWith('c', { ck: check(false) })];

    expect(allIds(run({ sorts: [sortBy('ck')] }, rows))).toEqual(['b', 'c', 'a']);
    expect(allIds(run({ sorts: [sortBy('ck', 'desc')] }, rows))).toEqual(['a', 'b', 'c']);
  });

  it('sorts dates by start, a whole day before a time, then by end', () => {
    const rows = [
      rowWith('a', { dt: date('2026-03-10T09:00') }),
      rowWith('b', { dt: date('2026-03-10', '2026-03-12') }),
      rowWith('c', { dt: date('2026-03-10') }),
      rowWith('d', { dt: date('2026-03-09') }),
      rowWith('e', {}),
    ];

    expect(allIds(run({ sorts: [sortBy('dt')] }, rows))).toEqual(['d', 'c', 'b', 'a', 'e']);
  });

  it('sorts a late timed cell against a whole day by the viewer zone', () => {
    const rows = [
      rowWith('timed', { dt: date('2026-03-10T23:30', undefined, 'UTC') }),
      rowWith('day', { dt: date('2026-03-11') }),
    ];
    const view = { sorts: [sortBy('dt')] };

    expect(allIds(run(view, rows, { zone: 'UTC' }))).toEqual(['timed', 'day']);
    expect(allIds(run(view, rows, { zone: 'Asia/Tokyo' }))).toEqual(['day', 'timed']);
  });

  it('sorts created and edited by exact milliseconds', () => {
    const rows = [
      makeRow('a', {
        createdAt: '2026-01-01T00:00:00.900Z',
        modifiedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.100Z',
      }),
      makeRow('b', {
        createdAt: '2026-01-01T00:00:00.100Z',
        modifiedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.700Z',
      }),
      makeRow('c', {
        createdAt: null,
        modifiedAt: '2026-01-01T00:00:00.300Z',
        updatedAt: '2026-01-01T00:00:00.200Z',
      }),
    ];

    expect(allIds(run({ sorts: [sortBy('cr')] }, rows))).toEqual(['b', 'a', 'c']);
    expect(allIds(run({ sorts: [sortBy('ed')] }, rows))).toEqual(['a', 'c', 'b']);
  });
});

describe('search and filters', () => {
  it('searches the title and visible text cells, ignoring case but not accents', () => {
    const rows = [
      makeRow('a', { title: 'Café' }),
      rowWith('b', { txt: text('a CAFÉ note') }),
      rowWith('c', { txt: text('cafe') }),
      makeRow('d', { title: 'tea' }),
    ];

    const result = run({}, rows, { search: 'café' });

    expect(allIds(result)).toEqual(['a', 'b']);
    expect(result).toMatchObject({ total: 4, shown: 2 });
  });

  it('does not search a hidden column or a column that is not text', () => {
    const rows = [rowWith('a', { txt: text('needle') }), rowWith('b', { num: num(1234) }, { title: 'x' })];

    expect(allIds(run({ visible: ['title'] }, rows, { search: 'needle' }))).toEqual([]);
    expect(allIds(run({ visible: ['title', 'txt', 'num'] }, rows, { search: 'needle' }))).toEqual(['a']);
    expect(allIds(run({ visible: ['title', 'txt', 'num'] }, rows, { search: '1234' }))).toEqual([]);
  });

  it('searches the title when the view hides it, and ignores a search of only spaces', () => {
    const rows = [makeRow('a', { title: 'needle' }), rowWith('b', { txt: text('needle') }), makeRow('c', { title: 'x' })];

    expect(allIds(run({ visible: ['txt'] }, rows, { search: 'needle' }))).toEqual(['a', 'b']);
    expect(allIds(run({}, rows, { search: '  ' }))).toEqual(['a', 'b', 'c']);
    expect(allIds(run({}, rows, { search: ' needle ' }))).toEqual(['a', 'b']);
  });

  it('does not match across two cells and searches again when the visible columns change', () => {
    const row = rowWith('a', { txt: text('bar') }, { title: 'foo' });

    expect(allIds(run({}, [row], { search: 'foobar' }))).toEqual([]);
    expect(allIds(run({ visible: ['title'] }, [row], { search: 'bar' }))).toEqual([]);
    expect(allIds(run({ visible: ['title', 'txt'] }, [row], { search: 'bar' }))).toEqual(['a']);
  });

  it('joins filters with and', () => {
    const rows = [
      rowWith('a', { num: num(5), ck: check(true) }),
      rowWith('b', { num: num(5), ck: check(false) }),
      rowWith('c', { num: num(1), ck: check(true) }),
    ];
    const filters = [
      { id: 'f1', propertyId: 'num', condition: 'gt', value: 2 },
      { id: 'f2', propertyId: 'ck', condition: 'is', value: true },
    ];

    const result = run({ filters }, rows);

    expect(allIds(result)).toEqual(['a']);
    expect(result).toMatchObject({ total: 3, shown: 1 });
  });

  it('filters a converted cell as its new type', () => {
    const properties = [property('title', 'title'), property('txt', 'number')];
    const rows = [rowWith('a', { txt: text('12') }), rowWith('b', { txt: text('x') })];

    const result = run({ filters: [{ id: 'f', propertyId: 'txt', condition: 'gt', value: 5 }] }, rows, {}, properties);

    expect(allIds(result)).toEqual(['a']);
  });

  it('filters dates by the viewer day across a daylight saving change in Oslo', () => {
    const rows = [
      rowWith('before', { dt: date('2026-03-28T23:30', undefined, 'UTC') }),
      rowWith('late', { dt: date('2026-03-29T22:30', undefined, 'UTC') }),
      rowWith('range', { dt: date('2026-03-29', '2026-04-05') }),
    ];
    const on = (day: string) => ({ filters: [{ id: 'f', propertyId: 'dt', condition: 'is', value: { start: day } }] });

    expect(allIds(run(on('2026-03-29'), rows, { zone: 'Europe/Oslo' }))).toEqual(['before', 'range']);
    expect(allIds(run(on('2026-03-30'), rows, { zone: 'Europe/Oslo' }))).toEqual(['late']);
    expect(allIds(run(on('2026-03-29'), rows, { zone: 'UTC' }))).toEqual(['late', 'range']);
  });

  it('puts a range cell under after by its start day', () => {
    const rows = [
      rowWith('range', { dt: date('2026-03-10', '2026-03-20') }),
      rowWith('later', { dt: date('2026-03-13') }),
    ];
    const after = { filters: [{ id: 'f', propertyId: 'dt', condition: 'after', value: { start: '2026-03-12' } }] };

    expect(allIds(run(after, rows))).toEqual(['later']);
  });
});

describe('inactive reports', () => {
  it('lists a filter that does nothing and keeps every row', () => {
    const filters = [
      { id: 'f1', propertyId: 'num', condition: 'gt' },
      { id: 'f2', propertyId: 'gone', condition: 'is_empty' },
      { id: 'f3', propertyId: 'txt', condition: 'gt', value: 1 },
      { id: 'f4', propertyId: 'num', condition: 'gt', value: 2 },
      { id: 'f5', condition: 'is_empty' },
      { id: 'f6', propertyId: 'old', condition: 'is_empty' },
      { id: 'f7', propertyId: 'what', condition: 'is_empty' },
    ];
    const properties = [...BASE_PROPERTIES, { ...property('old', 'text'), deleted: true }, property('what', 'rollup')];
    const rows = [rowWith('a', { num: num(1) }), rowWith('b', { num: num(5) })];

    const result = run({ filters }, rows, {}, properties);

    expect(result.inactiveFilterIds).toEqual(['f1', 'f2', 'f3', 'f5', 'f6', 'f7']);
    expect(allIds(result)).toEqual(['b']);
  });

  it('lists a raw filter by its id, or by its position without one', () => {
    const result = run({ filters: [{ id: 'f1', propertyId: 1 }, { propertyId: 'num' }, 'x'] }, [makeRow('a')]);

    expect(result.inactiveFilterIds).toEqual(['f1', '#1', '#2']);
    expect(result.shown).toBe(1);
  });

  it('lists a sort with an unknown direction, a missing or deleted property or a raw element', () => {
    const sorts = [
      sortBy('num', 'sideways', 's1'),
      sortBy('gone', 'asc', 's2'),
      sortBy('old', 'asc', 's3'),
      { id: 's4', propertyId: 'num' },
      { id: 's5', propertyId: 7 },
      sortBy('num', 'desc', 's6'),
    ];
    const properties = [...BASE_PROPERTIES, { ...property('old', 'text'), deleted: true }];
    const rows = [rowWith('a', { num: num(1) }), rowWith('b', { num: num(2) })];

    const result = run({ sorts }, rows, {}, properties);

    expect(result.inactiveSortIds).toEqual(['s1', 's2', 's3', 's4', 's5']);
    expect(allIds(result)).toEqual(['b', 'a']);
  });

  it('reports a group on the title, a deleted or a missing property', () => {
    const properties = [...BASE_PROPERTIES, { ...property('old', 'select', OPTIONS), deleted: true }];
    for (const propertyId of ['title', 'old', 'gone']) {
      const result = run({ group: { propertyId } }, [makeRow('a')], {}, properties);

      expect(result.inactiveGroup).toBe(true);
      expect(result.groups.map((group) => group.key)).toEqual(['all']);
    }
  });

  it('reports nothing for a view with no group', () => {
    expect(run({ group: null }, []).inactiveGroup).toBe(false);
  });
});

describe('groups of plain values', () => {
  it('groups text by its exact value, no value first', () => {
    const rows = [
      rowWith('a', { txt: text('b') }),
      rowWith('b', {}),
      rowWith('c', { txt: text('a') }),
      rowWith('d', { txt: text('b') }),
    ];
    const result = run({ group: { propertyId: 'txt' } }, rows);

    expect(result.groups.map((group) => [group.key, group.label, ids(group.rows)])).toEqual([
      ['none', undefined, ['b']],
      ['text:a', 'a', ['c']],
      ['text:b', 'b', ['a', 'd']],
    ]);
    expect(result.groups[1].value).toEqual({ kind: 'text', tag: 'text', value: 'a' });
  });

  it('groups numbers by value in ascending order', () => {
    const result = run({ group: { propertyId: 'num' } }, [rowWith('a', { num: num(10) }), rowWith('b', { num: num(2) }), rowWith('c', { num: num(10) })]);

    expect(result.groups.map((group) => [group.key, group.label, ids(group.rows)])).toEqual([
      ['none', undefined, []],
      ['num:2', '2', ['b']],
      ['num:10', '10', ['a', 'c']],
    ]);
  });

  it('writes the number of a group as its cells do', () => {
    const priced = [property('title', 'title'), { ...property('num', 'number'), config: { format: 'separators', decimals: 2 } }];
    const label = (properties?: unknown[]) =>
      run({ group: { propertyId: 'num' } }, [rowWith('a', { num: num(0.1 + 0.2) })], { locale: 'de' }, properties).groups.at(-1);

    expect(label()).toMatchObject({ key: 'num:0.30000000000000004', label: '0.3' });
    expect(label(priced)).toMatchObject({ key: 'num:0.30000000000000004', label: '0,30' });
  });

  it('groups dates by month, oldest first, in the viewer zone', () => {
    const result = run({ group: { propertyId: 'dt' } }, [
      rowWith('a', { dt: date('2026-12-05') }),
      rowWith('b', { dt: date('2026-02-20') }),
      rowWith('c', { dt: date('2026-12-31') }),
    ]);

    expect(result.groups.map((group) => [group.key, group.label, ids(group.rows)])).toEqual([
      ['none', undefined, []],
      ['month:2026-02', 'February 2026', ['b']],
      ['month:2026-12', 'December 2026', ['a', 'c']],
    ]);
  });

  it('hides empty groups when asked', () => {
    const result = run({ group: { propertyId: 'num' } }, [rowWith('a', { num: num(1) })], { hideEmptyDefault: true });
    expect(result.groups.map((group) => group.key)).toEqual(['num:1']);
  });
});

describe('groups', () => {
  const rows = [
    rowWith('a', { sel: select('b') }),
    rowWith('b', { sel: select('a') }),
    rowWith('c', {}),
    rowWith('d', { sel: select('d') }),
    rowWith('e', { sel: select('zz') }),
    rowWith('f', { sel: select('a') }),
  ];

  it('puts no value first, then live options in order, then deleted and unknown options rows still hold', () => {
    const result = run({ group: { propertyId: 'sel' } }, rows);

    expect(result.groups.map((group) => [group.key, ids(group.rows)])).toEqual([
      ['none', ['c']],
      ['opt:a', ['b', 'f']],
      ['opt:b', ['a']],
      ['opt:c', []],
      ['opt:d', ['d']],
      ['opt:zz', ['e']],
    ]);
    expect(result.groups[1].value).toEqual({ kind: 'option', tag: 'select', optionId: 'a' });
    expect(result.groups[0].value).toBeNull();
  });

  it('leaves out a deleted option no row holds', () => {
    const result = run({ group: { propertyId: 'sel' } }, [rowWith('a', { sel: select('a') })]);

    expect(result.groups.map((group) => group.key)).toEqual(['none', 'opt:a', 'opt:b', 'opt:c']);
  });

  it('hides empty groups when the view says so, or else by the caller default', () => {
    const group = (hideEmpty?: boolean) => ({ propertyId: 'sel', ...(hideEmpty === undefined ? {} : { hideEmpty }) });
    const keys = (result: ViewResult) => result.groups.map((g) => g.key);
    const nonEmpty = ['none', 'opt:a', 'opt:b', 'opt:d', 'opt:zz'];

    expect(keys(run({ group: group(true) }, rows))).toEqual(nonEmpty);
    expect(keys(run({ group: group() }, rows, { hideEmptyDefault: true }))).toEqual(nonEmpty);
    expect(keys(run({ group: group(false) }, rows, { hideEmptyDefault: true }))).toHaveLength(6);
    expect(keys(run({ group: group() }, rows))).toHaveLength(6);
  });

  it('hides a group the filters emptied', () => {
    const filters = [{ id: 'f', propertyId: 'sel', condition: 'is', value: ['a'] }];

    const hidden = run({ filters, group: { propertyId: 'sel', hideEmpty: true } }, rows);
    const shown = run({ filters, group: { propertyId: 'sel', hideEmpty: false } }, rows);

    expect(hidden.groups.map((g) => g.key)).toEqual(['opt:a']);
    expect(shown.groups.map((g) => g.key)).toEqual(['none', 'opt:a', 'opt:b', 'opt:c']);
  });

  it('orders status groups by todo, doing, done, then option order', () => {
    const result = run({ group: { propertyId: 'st' } }, [
      rowWith('a', { st: status('s3') }),
      rowWith('b', { st: status('s0') }),
      rowWith('c', { st: status('s1') }),
    ]);

    expect(result.groups.map((group) => group.key)).toEqual(['none', 'opt:s1', 'opt:s0', 'opt:s2', 'opt:s3']);
    expect(result.groups[1].value).toEqual({ kind: 'option', tag: 'status', optionId: 's1' });
  });

  it('puts a multi row in each of its groups and counts it once as shown', () => {
    const result = run({ group: { propertyId: 'mu' } }, [
      rowWith('a', { mu: multi('a', 'b') }),
      rowWith('b', { mu: multi('b') }),
      rowWith('c', { mu: multi() }),
    ]);

    expect(result.groups.map((group) => [group.key, ids(group.rows)])).toEqual([
      ['none', ['c']],
      ['opt:a', ['a']],
      ['opt:b', ['a', 'b']],
      ['opt:c', []],
    ]);
    expect(result.groups[1].value).toEqual({ kind: 'multi', optionIds: ['a'] });
    expect(result.shown).toBe(3);
  });

  it('groups check as checked, then unchecked', () => {
    const result = run({ group: { propertyId: 'ck' } }, [rowWith('a', {}), rowWith('b', { ck: check(true) })]);

    expect(result.groups.map((group) => [group.key, ids(group.rows)])).toEqual([
      ['check:true', ['b']],
      ['check:false', ['a']],
    ]);
    expect(result.groups[0].value).toEqual({ kind: 'check', value: true });
  });

  it('groups by a cell read as its converted value', () => {
    const properties = [property('title', 'title'), property('sel', 'select', OPTIONS)];
    const result = run(
      { group: { propertyId: 'sel' } },
      [rowWith('a', { sel: text('Blue') }), rowWith('b', { sel: num(3) })],
      {},
      properties,
    );

    expect(result.groups.map((group) => [group.key, ids(group.rows)])).toEqual([
      ['none', ['b']],
      ['opt:a', []],
      ['opt:b', ['a']],
      ['opt:c', []],
    ]);
  });

  it('sorts inside each group', () => {
    const result = run({ sorts: [sortBy('num', 'desc')], group: { propertyId: 'sel', hideEmpty: true } }, [
      rowWith('a', { sel: select('a'), num: num(1) }),
      rowWith('b', { sel: select('b'), num: num(9) }),
      rowWith('c', { sel: select('a'), num: num(3) }),
    ]);

    expect(result.groups.map((group) => ids(group.rows))).toEqual([['c', 'a'], ['b']]);
  });
});

describe('calculations', () => {
  it('runs per group and for the whole view, counting a multi row once overall', () => {
    const rows = [
      rowWith('a', { mu: multi('a', 'b'), num: num(1) }),
      rowWith('b', { mu: multi('b'), num: num(4) }),
      rowWith('c', { mu: multi(), num: num(10) }),
    ];

    const result = run({ group: { propertyId: 'mu', hideEmpty: true } }, rows, {
      calcs: { num: 'sum', title: 'count_all' },
    });

    expect(result.groups.map((group) => [group.key, group.calcs.num, group.calcs.title])).toEqual([
      ['none', 10, 1],
      ['opt:a', 1, 1],
      ['opt:b', 5, 2],
    ]);
    expect(result.calcs).toEqual({ num: 15, title: 3 });
  });

  it('totals only the rows left after the filters', () => {
    const filters = [{ id: 'f', propertyId: 'num', condition: 'gt', value: 2 }];
    const rows = [rowWith('a', { num: num(1) }), rowWith('b', { num: num(5) }), rowWith('c', { num: num(7) })];

    expect(run({ filters }, rows, { calcs: { num: 'average' } }).calcs.num).toBe(6);
  });

  it('gives null for a calculation the type does not offer and skips an unknown property', () => {
    const result = run({}, [makeRow('a')], { calcs: { txt: 'sum', nothing: 'count_all' } });

    expect(result.calcs).toEqual({ txt: null });
  });
});

// ---- A generated case against a plain reference ---------------------------------------------

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS = ['apple', 'Apple', 'café', 'cafe', 'item 2', 'item 10', 'Zebra', 'ärlig', '', 'banana split', 'item 1'];
const OPTION_IDS = ['a', 'b', 'c', 'd'];

function generate(count: number, seed: number): DatabaseRow[] {
  const next = random(seed);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)];
  const day = (offset: number) => new Date(Date.UTC(2026, 2, 1) + offset * 86_400_000).toISOString().slice(0, 10);
  const stamp = (n: number) => new Date(Date.UTC(2026, 0, 1) + n).toISOString();
  return Array.from({ length: count }, (_, i) => {
    const values: Record<string, unknown> = {};
    if (next() < 0.8) values.txt = text(pick(WORDS));
    if (next() < 0.8) values.num = num(Math.floor(next() * 40) - 10);
    if (next() < 0.8) values.sel = select(pick(OPTION_IDS));
    if (next() < 0.7) values.mu = multi(...OPTION_IDS.filter(() => next() < 0.3));
    if (next() < 0.5) values.ck = check(next() < 0.5);
    if (next() < 0.85) {
      const start = Math.floor(next() * 50);
      const form = next();
      if (form < 0.5) {
        values.dt = date(day(start));
      } else if (form < 0.7) {
        values.dt = date(day(start), day(start + 1 + Math.floor(next() * 5)));
      } else {
        values.dt = date(`${day(start)}T${pick(['00:30', '09:00', '22:30', '23:45'])}`, undefined, pick([undefined, 'UTC', 'Asia/Tokyo']));
      }
    }
    return makeRow(`n${String(i).padStart(5, '0')}`, {
      title: pick(WORDS),
      sortKey: `k${Math.floor(next() * 300)}`,
      held: next() < 0.05,
      values,
      createdAt: next() < 0.9 ? stamp(Math.floor(next() * 1e9)) : null,
      modifiedAt: stamp(Math.floor(next() * 1e9)),
      updatedAt: stamp(Math.floor(next() * 1e9)),
    });
  });
}

const ZONE = 'Europe/Oslo';
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** What the reference checks against: plain loops over the stored cells, no decorate step. */
describe('against a plain reference', () => {
  const rows = generate(2000, 7);
  const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

  const dateOf = (row: DatabaseRow) => (row.values.dt?.kind === 'date' ? row.values.dt.value : null);
  const textOf = (row: DatabaseRow) => (row.values.txt?.kind === 'text' ? row.values.txt.value : '');
  const numOf = (row: DatabaseRow) => (row.values.num?.kind === 'number' ? row.values.num.value : null);
  const selOf = (row: DatabaseRow) => (row.values.sel?.kind === 'option' ? row.values.sel.optionId : null);
  const multiOf = (row: DatabaseRow) => (row.values.mu?.kind === 'multi' ? row.values.mu.optionIds : []);
  const createdOf = (row: DatabaseRow) => (row.createdAt === null ? null : Date.parse(row.createdAt));

  /** Finds the instant of a wall time by trying every quarter-hour offset until the zone reads it back. */
  function wallTime(value: { start: string; tz?: string }): { day: string; instant: number } | null {
    const zone = value.tz ?? ZONE;
    const asUtc = Date.parse(`${value.start}:00Z`);
    const format = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    for (let minutes = -14 * 60; minutes <= 14 * 60; minutes += 15) {
      const instant = asUtc - minutes * 60_000;
      const parts = format.formatToParts(new Date(instant));
      const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
      if (`${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}` === value.start) {
        return { day: dayFormat.format(new Date(instant)), instant };
      }
    }
    return null;
  }

  function dayOfDate(row: DatabaseRow): string | null {
    const value = dateOf(row);
    if (value === null) return null;
    return value.start.length === 10 ? value.start : (wallTime(value)?.day ?? null);
  }

  const instants = new Map<string, number>();

  /** Start instant, then a whole day before a timed value, then the end (none first). */
  function compareDates(x: NonNullable<ReturnType<typeof dateOf>>, y: NonNullable<ReturnType<typeof dateOf>>): number {
    const at = (text: string, tz: string | undefined) => {
      const key = `${text}|${text.length === 10 ? '' : (tz ?? '')}`;
      let instant = instants.get(key);
      if (instant === undefined) {
        instant = wallTime({ start: text.length === 10 ? `${text}T00:00` : text, tz: text.length === 10 ? undefined : tz })?.instant ?? 0;
        instants.set(key, instant);
      }
      return instant;
    };
    const endOf = (v: typeof x) => (v.end === undefined ? Number.NEGATIVE_INFINITY : at(v.end, v.tz));
    return (
      at(x.start, x.tz) - at(y.start, y.tz) ||
      Number(x.start.length > 10) - Number(y.start.length > 10) ||
      (endOf(x) === endOf(y) ? 0 : endOf(x) < endOf(y) ? -1 : 1)
    );
  }

  const fold = (s: string) => s.normalize('NFC').toLowerCase();
  const nullsLast =
    <T>(compare: (a: T, b: T) => number, desc: boolean) =>
    (a: T | null, b: T | null) => {
      if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
      return desc ? -compare(a, b) : compare(a, b);
    };
  const ascending = (a: number, b: number) => a - b;

  function reference(config: {
    search: string;
    filter: (row: DatabaseRow) => boolean;
    sorts: ((a: DatabaseRow, b: DatabaseRow) => number)[];
    groupBy: 'sel' | 'mu';
    hideEmpty: boolean;
  }) {
    const live = rows.filter((row) => !row.held);
    const kept = live.filter(
      (row) =>
        (config.search === '' || fold(`${row.title}\n${textOf(row)}`).includes(fold(config.search))) && config.filter(row),
    );
    const ordered = [...kept].sort((a, b) => {
      for (const compare of config.sorts) {
        const result = compare(a, b);
        if (result !== 0) return result;
      }
      if (a.sortKey !== b.sortKey) return a.sortKey < b.sortKey ? -1 : 1;
      return a.noteId < b.noteId ? -1 : a.noteId > b.noteId ? 1 : 0;
    });
    const keysOf = (row: DatabaseRow): string[] => {
      const held = config.groupBy === 'sel' ? [selOf(row)].filter((id) => id !== null) : multiOf(row);
      return held.length === 0 ? ['none'] : held.map((id) => `opt:${id}`);
    };
    const keys = ['none', 'opt:a', 'opt:b', 'opt:c', ...(ordered.some((row) => keysOf(row).includes('opt:d')) ? ['opt:d'] : [])];
    const groups = keys.map((key) => ({
      key,
      ids: ordered.filter((row) => keysOf(row).includes(key)).map((row) => row.noteId),
    }));
    return {
      total: live.length,
      shown: kept.length,
      groups: config.hideEmpty ? groups.filter((group) => group.ids.length > 0) : groups,
    };
  }

  it('matches on search, three filters, two sorts and a select group', () => {
    const view = {
      filters: [
        { id: 'f1', propertyId: 'num', condition: 'gt', value: 0 },
        { id: 'f2', propertyId: 'sel', condition: 'is_not', value: ['b'] },
        { id: 'f3', propertyId: 'dt', condition: 'on_or_after', value: { start: '2026-03-10' } },
      ],
      sorts: [sortBy('txt', 'desc'), sortBy('num')],
      group: { propertyId: 'sel', hideEmpty: false },
    };
    const byText = nullsLast<string>((a, b) => collator.compare(a, b), true);
    const byNumber = nullsLast<number>(ascending, false);

    const actual = run(view, rows, { search: 'a', zone: ZONE });
    const expected = reference({
      search: 'a',
      filter: (row) => {
        const n = numOf(row);
        const day = dayOfDate(row);
        return n !== null && n > 0 && selOf(row) !== 'b' && day !== null && day >= '2026-03-10';
      },
      sorts: [
        (a, b) => byText(textOf(a) === '' ? null : textOf(a), textOf(b) === '' ? null : textOf(b)),
        (a, b) => byNumber(numOf(a), numOf(b)),
      ],
      groupBy: 'sel',
      hideEmpty: false,
    });

    expect(actual.groups.map((group) => ({ key: group.key, ids: ids(group.rows) }))).toEqual(expected.groups);
    expect([actual.total, actual.shown]).toEqual([expected.total, expected.shown]);
    expect(expected.shown).toBeGreaterThan(50);
  });

  it('matches on a date sort, a created sort and a multi group with empty groups hidden', () => {
    const view = {
      filters: [{ id: 'f1', propertyId: 'mu', condition: 'does_not_contain', value: ['c'] }],
      sorts: [sortBy('dt'), sortBy('cr', 'desc')],
      group: { propertyId: 'mu', hideEmpty: true },
    };
    const byCreated = nullsLast<number>(ascending, true);

    const actual = run(view, rows, { zone: ZONE });
    const expected = reference({
      search: '',
      filter: (row) => !multiOf(row).includes('c'),
      sorts: [
        (a, b) => {
          const x = dateOf(a);
          const y = dateOf(b);
          if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
          return compareDates(x, y);
        },
        (a, b) => byCreated(createdOf(a), createdOf(b)),
      ],
      groupBy: 'mu',
      hideEmpty: true,
    });

    expect(actual.groups.map((group) => ({ key: group.key, ids: ids(group.rows) }))).toEqual(expected.groups);
    expect([actual.total, actual.shown]).toEqual([expected.total, expected.shown]);
    expect(expected.groups.length).toBeGreaterThan(2);
  });
});
