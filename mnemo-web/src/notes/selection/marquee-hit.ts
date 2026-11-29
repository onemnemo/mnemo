import type { Node as PMNode } from 'prosemirror-model';

import type { BlockRegistry } from '../editor/registry/build';
import { containerBlockNames } from '../editor/blocks/shared';
import { walkBlocks } from '../editor/projection/document';

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface BandRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export function bandFrom(a: Point, b: Point): BandRect {
  return {
    left: Math.min(a.x, b.x),
    top: Math.min(a.y, b.y),
    right: Math.max(a.x, b.x),
    bottom: Math.max(a.y, b.y),
  };
}

export function rectsIntersect(a: BandRect, b: BandRect): boolean {
  return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
}

/** `bottomOf` must be non-decreasing in index. Document flow guarantees that. */
export function firstRowTouching(count: number, bottomOf: (index: number) => number, y: number): number {
  let lo = 0;
  let hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bottomOf(mid) >= y) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

export function lastRowTouching(count: number, topOf: (index: number) => number, y: number): number {
  let lo = -1;
  let hi = count - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (topOf(mid) <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export interface MarqueeCellChild {
  readonly pos: number;
  readonly sids: readonly string[];
}

export interface MarqueeRow {
  readonly pos: number;
  readonly sids: readonly string[];
  readonly cellChildren: readonly MarqueeCellChild[] | null;
}

/** Keyed by document identity because a ProseMirror document is immutable. */
const rowCache = new WeakMap<PMNode, readonly MarqueeRow[]>();

export function marqueeRows(doc: PMNode, registry: BlockRegistry): readonly MarqueeRow[] {
  const cached = rowCache.get(doc);
  if (cached) return cached;

  const entries = walkBlocks(doc, registry);
  const selectable = entries.filter(
    (entry) => entry.sid !== '' && !containerBlockNames.has(entry.node.type.name),
  );
  // Lookups only move forward because `selectable` is in document order.
  const sidsFrom = (start: number, from: number, to: number): { sids: string[]; next: number } => {
    let index = start;
    while (index < selectable.length && selectable[index].pos < from) index++;
    const sids: string[] = [];
    let end = index;
    while (end < selectable.length && selectable[end].pos < to) sids.push(selectable[end++].sid);
    return { sids, next: end };
  };

  const rows: MarqueeRow[] = [];
  let offset = 0;
  let rowStart = 0;
  doc.forEach((child) => {
    const pos = offset;
    offset += child.nodeSize;

    let cellChildren: MarqueeCellChild[] | null = null;
    if (child.type.name === 'twoColumn') {
      const cells: MarqueeCellChild[] = [];
      let cellStart = rowStart;
      const collect = (row: PMNode, rowPos: number) => {
        let inRow = rowPos + 1;
        row.forEach((cell) => {
          const cellPos = inRow;
          inRow += cell.nodeSize;
          if (cell.type.name !== 'columnGroup') return;
          let inCell = cellPos + 1;
          cell.forEach((grand) => {
            const grandPos = inCell;
            inCell += grand.nodeSize;
            if (!registry.byNodeName.has(grand.type.name)) return;
            if (grand.type.name === 'twoColumn') collect(grand, grandPos);
            else {
              const range = sidsFrom(cellStart, grandPos, grandPos + grand.nodeSize);
              cellStart = range.next;
              cells.push({ pos: grandPos, sids: range.sids });
            }
          });
        });
      };
      collect(child, pos);
      cellChildren = cells;
    }

    const own = sidsFrom(rowStart, pos, pos + child.nodeSize);
    rowStart = own.next;
    rows.push({ pos, sids: own.sids, cellChildren });
  });

  rowCache.set(doc, rows);
  return rows;
}
