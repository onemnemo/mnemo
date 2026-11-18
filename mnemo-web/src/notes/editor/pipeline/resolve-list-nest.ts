/**
 * Where a list item dragged to the right of another item's text would nest: the item
 * before the gap the pointer picks becomes its parent, and the drop line steps in one
 * indent to say so. Null leaves the drop to the ordinary reorder.
 *
 * Only a list item nests, and only under a list item on the page. The gap is the one the
 * reorder would pick, but it is read before that resolver's no-op suppression, since
 * nesting an item under the one just above it is a real move from the slot it already has.
 *
 * Pure: it takes the rows the caller has measured and returns numbers.
 */

import type { Point } from '@/lib/dnd/usePointerDrag';

import {
  DROP_LINE_HEIGHT,
  insertIndexAt,
  lineYFor,
  type Box,
  type ResolveReorderInput,
} from './resolve-block-reorder';

/** How far one level of nesting steps the line in, matching the list's own indent. */
export const NEST_INDENT = 24;

/** How far past the start of an item's text the pointer must be before the drop nests. */
export const NEST_THRESHOLD = 16;

/** A top-level list item on screen. */
export interface ListRow {
  index: number;
  pos: number;
  sid: string;
  /** Where the item's own text starts, past its marker. */
  textLeft: number;
}

export interface ListNestTarget {
  kind: 'list-nest';
  /** Position and identity of the item the dragged one lands under. */
  pos: number;
  sid: string;
  /** The gap the dragged item sits at in the page's order, for comparing targets. */
  insertIndex: number;
  line: Box;
}

export interface ResolveListNestInput {
  /** The same measurement the reorder resolver reads, so both agree on the gap. */
  reorder: ResolveReorderInput;
  listRows: readonly ListRow[];
  pointer: Point;
  source: {
    isListItem: boolean;
    /** Top-level index of the dragged block, or null for a nested one. */
    index: number | null;
    /** Position of the item holding a nested source, so it is not nested into its own parent. */
    parentPos: number | null;
    /** More than one block travelling: a run does not nest. */
    isRun: boolean;
  };
}

export function resolveListNest(input: ResolveListNestInput): ListNestTarget | null {
  const { reorder, listRows, pointer, source } = input;
  if (!source.isListItem || source.isRun || reorder.rows.length === 0) return null;

  const gap = insertIndexAt(reorder);
  const parent = listRows.find((row) => row.index === gap - 1);
  if (!parent) return null;
  if (source.index === parent.index) return null;
  if (source.parentPos === parent.pos) return null;
  if (pointer.x < parent.textLeft + NEST_THRESHOLD) return null;

  const lineY = lineYFor(reorder, gap);
  if (lineY === null) return null;
  return {
    kind: 'list-nest',
    pos: parent.pos,
    sid: parent.sid,
    insertIndex: gap,
    line: {
      top: lineY - DROP_LINE_HEIGHT / 2,
      left: reorder.left + NEST_INDENT,
      width: Math.max(0, reorder.width - NEST_INDENT),
      height: DROP_LINE_HEIGHT,
    },
  };
}
