import { describe, expect, it } from 'vitest';
import { rowPositions } from './row-model';

describe('rowPositions', () => {
  it('counts siblings under the same parent across their nested rows', () => {
    expect(rowPositions([0, 1, 2, 1, 0, 1])).toEqual([
      { pos: 1, size: 2 },
      { pos: 1, size: 2 },
      { pos: 1, size: 1 },
      { pos: 2, size: 2 },
      { pos: 2, size: 2 },
      { pos: 1, size: 1 },
    ]);
  });
});
