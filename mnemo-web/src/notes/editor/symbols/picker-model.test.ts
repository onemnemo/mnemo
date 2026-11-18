import { describe, expect, it } from 'vitest';

import { SYMBOL_CATALOG } from './catalog';
import { PICKER_COLUMNS, pickerSections, stepCell, type PickerSection } from './picker-model';

function section(key: PickerSection['key'], count: number): PickerSection {
  return { key, labelKey: key, items: SYMBOL_CATALOG.slice(0, count) };
}

describe('pickerSections', () => {
  it('lists every group in order and leaves Recent out when nothing is remembered', () => {
    const keys = pickerSections('', []).map((s) => s.key);
    expect(keys).toEqual(['greek', 'operators', 'relations', 'arrows', 'fractions', 'currency', 'typography']);
  });

  it('puts what was remembered first under Recent', () => {
    const sections = pickerSections('', ['pi', 'alpha']);
    expect(sections[0]?.key).toBe('recent');
    expect(sections[0]?.items.map((e) => e.name)).toEqual(['pi', 'alpha']);
  });

  it('skips a remembered name that no longer exists', () => {
    expect(pickerSections('', ['nope'])[0]?.key).toBe('greek');
  });

  it('is one ranked section while a query is typed', () => {
    const sections = pickerSections('omega', ['pi']);
    expect(sections.map((s) => s.key)).toEqual(['results']);
    expect(sections[0]?.items[0]?.name).toBe('omega');
  });

  it('is empty for a query nothing answers to', () => {
    expect(pickerSections('qqqqqq', [])).toEqual([]);
  });
});

describe('stepCell', () => {
  const sections = [section('greek', 20), section('operators', 5)];

  it('moves a cell left and right inside the ends', () => {
    expect(stepCell(sections, 3, 'right')).toBe(4);
    expect(stepCell(sections, 3, 'left')).toBe(2);
    expect(stepCell(sections, 0, 'left')).toBe(0);
    expect(stepCell(sections, 24, 'right')).toBe(24);
  });

  it('moves down by a row of nine', () => {
    expect(stepCell(sections, 2, 'down')).toBe(2 + PICKER_COLUMNS);
    expect(stepCell(sections, 2 + PICKER_COLUMNS, 'up')).toBe(2);
  });

  it('goes to the last cell when the row below is shorter than the column', () => {
    expect(stepCell(sections, 14, 'down')).toBe(19);
  });

  it('carries the column into the next section from the last row', () => {
    expect(stepCell(sections, 19, 'down')).toBe(20 + 1);
    expect(stepCell(sections, 18, 'down')).toBe(20);
    expect(stepCell(sections, 20 + 3, 'up')).toBe(19);
    expect(stepCell(sections, 20, 'up')).toBe(18);
  });

  it('stays put at the top and the bottom', () => {
    expect(stepCell(sections, 1, 'up')).toBe(1);
    expect(stepCell(sections, 23, 'down')).toBe(23);
  });

  it('answers -1 when there is nothing to walk', () => {
    expect(stepCell([], 0, 'down')).toBe(-1);
  });
});
