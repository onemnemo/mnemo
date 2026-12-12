import { describe, expect, it } from 'vitest';

import type { NoteSummaryDto } from '@/api/types';

import { buildOverviewRows, filterAndSort, recentRows } from './overview-model';

function note(id: string, over: Partial<NoteSummaryDto> = {}): NoteSummaryDto {
  return {
    id, sid: id, ver: 1, title: id, folderId: null, parentNoteId: null, order: 0, isFavorite: false,
    createdAt: '2026-01-01T00:00:00Z', modifiedAt: '2026-01-01T00:00:00Z', emoji: null, cover: null, coverCrop: null, tags: [],
    ...over,
  };
}

describe('overview rows', () => {
  it('names the root ancestor folder for a subpage and survives a parent cycle', () => {
    const rows = buildOverviewRows(
      [note('a', { folderId: 'f' }), note('b', { parentNoteId: 'a' }), note('x', { parentNoteId: 'y' }), note('y', { parentNoteId: 'x' })],
      [{ id: 'f', name: 'Folder', parentId: null, order: 0 }],
      'Untitled',
    );
    expect(rows.map((row) => row.folderName)).toEqual(['Folder', 'Folder', '', '']);
  });

  it('sorts by name with numbers in order and keeps newest first by default', () => {
    const rows = buildOverviewRows(
      [note('p10', { modifiedAt: '2026-01-03T00:00:00Z' }), note('p2', { modifiedAt: '2026-01-02T00:00:00Z' }), note('', { modifiedAt: 'bad' })],
      [],
      'Untitled',
    );
    expect(filterAndSort(rows, '', 'name').map((row) => row.title)).toEqual(['p2', 'p10', 'Untitled']);
    expect(filterAndSort(rows, '', 'edited').map((row) => row.title)).toEqual(['p10', 'p2', 'Untitled']);
    expect(filterAndSort(rows, ' P1 ', 'edited').map((row) => row.title)).toEqual(['p10']);
  });

  it('picks the newest few without sorting the list', () => {
    const rows = buildOverviewRows(
      [1, 5, 3, 9, 7].map((day) => note(`d${day}`, { modifiedAt: `2026-01-0${day}T00:00:00Z` })),
      [],
      'Untitled',
    );
    expect(recentRows(rows, 3).map((row) => row.id)).toEqual(['d9', 'd7', 'd5']);
    expect(recentRows(rows.slice(0, 2), 3)).toHaveLength(2);
  });

  it('leaves out database rows and keeps a note under one', () => {
    const rows = buildOverviewRows(
      [note('host', { folderId: 'f' }), note('row', { parentNoteId: 'host', databaseId: 'db' }), note('sub', { parentNoteId: 'row' })],
      [{ id: 'f', name: 'Folder', parentId: null, order: 0 }],
      'Untitled',
    );
    expect(rows.map((row) => [row.id, row.folderName])).toEqual([['host', 'Folder'], ['sub', 'Folder']]);
  });
});
