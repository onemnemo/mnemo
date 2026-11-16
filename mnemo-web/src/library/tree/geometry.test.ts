import { describe, expect, it } from 'vitest';
import type { LibraryFolder } from '../types';
import {
  resolveTreeDrop,
  type MeasuredRow,
  type TreeDragHandle,
} from './geometry';

function folder(over: Partial<LibraryFolder> & { id: string }): LibraryFolder {
  return { name: over.id, parentId: null, order: 0, ...over };
}
const noteHandle = (id: string): TreeDragHandle => ({ key: `note:${id}`, kind: 'note', id, label: id });
const folderHandle = (id: string): TreeDragHandle => ({ key: `folder:${id}`, kind: 'folder', id, label: id });

function row(over: Partial<MeasuredRow> & { id: string; kind: 'folder' | 'note' | 'child'; top: number }): MeasuredRow {
  return {
    key: `${over.kind}:${over.id}`,
    depth: over.depth ?? 0,
    folderId: over.folderId ?? (over.kind === 'folder' ? over.id : null),
    box: { top: over.top, left: 0, width: 200, height: 20 },
    ...over,
  } as MeasuredRow;
}
const surface = { top: 0, left: 0, width: 200, height: 400 };

describe('resolveTreeDrop', () => {
  const folders = [folder({ id: 'f1' }), folder({ id: 'f2' })];

  it('nests a note into a folder hovered near its middle', () => {
    const rows = [row({ id: 'f1', kind: 'folder', top: 0 }), row({ id: 'f2', kind: 'folder', top: 20 })];
    const target = resolveTreeDrop({ pointer: { x: 10, y: 10 }, rows, surface, source: noteHandle('n'), folders });
    expect(target).toMatchObject({ mode: 'into', parentId: 'f1' });
  });

  it('reorders a note above another note in the top half', () => {
    const rows = [row({ id: 'a', kind: 'note', top: 0, folderId: null }), row({ id: 'b', kind: 'note', top: 20, folderId: null })];
    const target = resolveTreeDrop({ pointer: { x: 10, y: 22 }, rows, surface, source: noteHandle('a'), folders });
    expect(target).toMatchObject({ mode: 'above', parentId: null, refId: 'b' });
  });

  it('nests a folder into another over its middle band', () => {
    const rows = [row({ id: 'f1', kind: 'folder', top: 0 }), row({ id: 'f2', kind: 'folder', top: 20 })];
    const target = resolveTreeDrop({ pointer: { x: 10, y: 30 }, rows, surface, source: folderHandle('f1'), folders });
    expect(target).toMatchObject({ mode: 'into', parentId: 'f2' });
  });

  it('reorders a folder above another in the top quarter', () => {
    const rows = [row({ id: 'f1', kind: 'folder', top: 0 }), row({ id: 'f2', kind: 'folder', top: 20 })];
    const target = resolveTreeDrop({ pointer: { x: 10, y: 22 }, rows, surface, source: folderHandle('f1'), folders });
    expect(target).toMatchObject({ mode: 'above', refId: 'f2' });
  });

  it('reads a drop over no row as the root', () => {
    const rows = [row({ id: 'f1', kind: 'folder', top: 0 })];
    const target = resolveTreeDrop({ pointer: { x: 10, y: 300 }, rows, surface, source: noteHandle('n'), folders });
    expect(target).toMatchObject({ mode: 'root', parentId: null });
  });

  it('reads a drop off the surface as nothing', () => {
    const rows = [row({ id: 'f1', kind: 'folder', top: 0 })];
    expect(resolveTreeDrop({ pointer: { x: 10, y: 900 }, rows, surface, source: noteHandle('n'), folders })).toBeNull();
  });

  it('refuses to nest a folder into its own subtree', () => {
    const nested = [folder({ id: 'parent' }), folder({ id: 'kid', parentId: 'parent' })];
    const rows = [row({ id: 'parent', kind: 'folder', top: 0, depth: 0 }), row({ id: 'kid', kind: 'folder', top: 20, depth: 1 })];
    // Dragging parent onto the middle of kid would strand the subtree.
    const target = resolveTreeDrop({ pointer: { x: 10, y: 30 }, rows, surface, source: folderHandle('parent'), folders: nested });
    expect(target).toBeNull();
  });

  it('refuses every drop over a child page row', () => {
    const rows = [
      row({ id: 'p', kind: 'note', top: 0 }),
      row({ id: 'c', kind: 'child', top: 20, depth: 1 }),
    ];
    for (const source of [noteHandle('n'), folderHandle('f1')]) {
      for (const y of [22, 30, 38]) {
        expect(resolveTreeDrop({ pointer: { x: 10, y }, rows, surface, source, folders })).toBeNull();
      }
    }
  });

  it('draws the line below a parent after its open children', () => {
    const rows = [
      row({ id: 'p', kind: 'note', top: 0 }),
      row({ id: 'c1', kind: 'child', top: 20, depth: 1 }),
      row({ id: 'c2', kind: 'child', top: 40, depth: 1 }),
      row({ id: 'q', kind: 'note', top: 60 }),
    ];
    const target = resolveTreeDrop({ pointer: { x: 10, y: 15 }, rows, surface, source: noteHandle('q'), folders });
    expect(target).toMatchObject({ mode: 'below', refId: 'p' });
    expect(target?.line?.top).toBe(59);
  });

  it('draws a dropped deck below the last page of the folder, not at the page row it is over', () => {
    const rows = [
      row({ id: 'p1', kind: 'note', top: 0, folderId: null, itemKind: 'note' }),
      row({ id: 'p2', kind: 'note', top: 20, folderId: null, itemKind: 'note' }),
      row({ id: 'm1', kind: 'note', top: 40, folderId: null, itemKind: 'map' }),
    ];
    const deck: TreeDragHandle = { key: 'deck:x', kind: 'note', itemKind: 'deck', id: 'x', label: 'x' };
    const target = resolveTreeDrop({ pointer: { x: 10, y: 5 }, rows, surface, source: deck, folders });
    expect(target).toMatchObject({ mode: 'below', refId: 'p2' });
    expect(target?.line?.top).toBe(39);
  });

  it('draws a dropped page above the first deck when the folder holds no page', () => {
    const rows = [
      row({ id: 'd1', kind: 'note', top: 0, folderId: null, itemKind: 'deck' }),
      row({ id: 'd2', kind: 'note', top: 20, folderId: null, itemKind: 'deck' }),
    ];
    const page: TreeDragHandle = { key: 'note:x', kind: 'note', itemKind: 'note', id: 'x', label: 'x' };
    const target = resolveTreeDrop({ pointer: { x: 10, y: 25 }, rows, surface, source: page, folders });
    expect(target).toMatchObject({ mode: 'above', refId: 'd1' });
    expect(target?.line?.top).toBe(-1);
  });
});

describe('resolveTreeDrop landing among a kind', () => {
  const folders = [folder({ id: 'f1' })];
  const deckHandle: TreeDragHandle = { key: 'deck:d', kind: 'note', id: 'd', label: 'd', itemKind: 'deck' };
  const item = (id: string, itemKind: 'note' | 'deck', top: number) =>
    row({ id, kind: 'note', top, folderId: 'f1', itemKind, depth: 1 });

  it('lands after the last page of the folder when that page is not drawn', () => {
    const full = [
      row({ id: 'f1', kind: 'folder', top: 0 }),
      ...['p1', 'p2', 'p3', 'p4'].map((id, index) => item(id, 'note', 20 + index * 20)),
    ];
    const drawn = [full[0], full[1], full[2]];
    const target = resolveTreeDrop({
      pointer: { x: 10, y: 25 },
      rows: drawn,
      surface,
      source: deckHandle,
      folders,
      fullRows: () => full,
    });
    expect(target).toMatchObject({ mode: 'below', parentId: 'f1', refId: 'p4' });
  });
});
