import type { Point } from '@/lib/dnd/usePointerDrag';

import {
  DROP_LINE_HEIGHT,
  insertIndexAt,
  lineYFor,
  type Box,
  type ResolveReorderInput,
} from './resolve-block-reorder';

export const NEST_INDENT = 24;

/** Pixels past the start of the item text before a drop nests. */
export const NEST_THRESHOLD = 16;

export interface ListRow {
  index: number;
  pos: number;
  sid: string;
  textLeft: number;
}

export interface ListNestTarget {
  kind: 'list-nest';
  pos: number;
  sid: string;
  insertIndex: number;
  line: Box;
}

export interface ResolveListNestInput {
  reorder: ResolveReorderInput;
  listRows: readonly ListRow[];
  pointer: Point;
  source: {
    isListItem: boolean;
    index: number | null;
    parentPos: number | null;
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
