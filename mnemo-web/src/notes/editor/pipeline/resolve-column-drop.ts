import type { Point } from '@/lib/dnd/usePointerDrag';

import { resolveBlockReorder, type BlockRow, type ReorderTarget } from './resolve-block-reorder';
import type { ListNestTarget } from './resolve-list-nest';
import type { SplitTarget } from './resolve-block-split';

export interface Lane {
  cellPos: number;
  cellSid: string;
  blockCount: number;
  left: number;
  width: number;
  rows: readonly BlockRow[];
}

export interface ColumnRow {
  pos: number;
  depth: number;
  top: number;
  bottom: number;
  left: number;
  width: number;
  lanes: readonly Lane[];
}

export interface DragSource {
  pos: number;
  end: number;
  cellPos: number | null;
  cellIndex: number | null;
}

export interface GapTarget extends ReorderTarget {
  kind: 'gap';
}

export interface CellTarget extends ReorderTarget {
  kind: 'cell';
  cellPos: number;
  cellSid: string;
}

export type BlockDropTarget = GapTarget | CellTarget | SplitTarget | ListNestTarget;

export interface PreviousSlot {
  cellPos: number | null;
  insertIndex: number;
}

export interface ResolveColumnDropInput {
  rows: readonly ColumnRow[];
  pointer: Point;
  source: DragSource;
  previous: PreviousSlot | null;
}

export type ColumnDrop = CellTarget | { kind: 'stay' };

export function stickyIndex(previous: PreviousSlot | null, cellPos: number | null): number | null {
  return previous && previous.cellPos === cellPos ? previous.insertIndex : null;
}

export function sameBlockDropTarget(a: BlockDropTarget | null, b: BlockDropTarget | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind === 'split') {
    return b.kind === 'split' && a.pos === b.pos && a.side === b.side && a.line.top === b.line.top;
  }
  if (b.kind === 'split') return false;
  if (a.kind === 'list-nest') {
    return b.kind === 'list-nest' && a.pos === b.pos && a.line.top === b.line.top;
  }
  if (b.kind === 'list-nest') return false;
  if (a.kind !== b.kind || a.insertIndex !== b.insertIndex || a.line.top !== b.line.top) return false;
  return a.kind === 'cell' && b.kind === 'cell' ? a.cellPos === b.cellPos : true;
}

function containsPointer(row: ColumnRow, pointer: Point): boolean {
  return (
    pointer.y >= row.top &&
    pointer.y < row.bottom &&
    pointer.x >= row.left &&
    pointer.x < row.left + row.width
  );
}

function insideSource(row: ColumnRow, source: DragSource): boolean {
  return row.pos >= source.pos && row.pos < source.end;
}

function laneAt(row: ColumnRow, x: number): Lane | null {
  let nearest: Lane | null = null;
  let nearestDistance = Infinity;
  for (const lane of row.lanes) {
    const right = lane.left + lane.width;
    const distance = x < lane.left ? lane.left - x : x >= right ? x - right : 0;
    if (distance < nearestDistance) {
      nearest = lane;
      nearestDistance = distance;
    }
  }
  return nearest;
}

function slotIn(lane: Lane, input: ResolveColumnDropInput): ColumnDrop {
  const { source, pointer, previous } = input;
  const target = resolveBlockReorder({
    rows: lane.rows,
    blockCount: lane.blockCount,
    sourceIndex: source.cellPos === lane.cellPos ? source.cellIndex : null,
    pointerY: pointer.y,
    left: lane.left,
    width: lane.width,
    previousInsertIndex: stickyIndex(previous, lane.cellPos),
  });
  if (!target) return { kind: 'stay' };
  return { kind: 'cell', cellPos: lane.cellPos, cellSid: lane.cellSid, ...target };
}

export function resolveColumnDrop(input: ResolveColumnDropInput): ColumnDrop | null {
  const { pointer, source } = input;
  let innermost: ColumnRow | null = null;
  for (const row of input.rows) {
    if (!containsPointer(row, pointer) || insideSource(row, source)) continue;
    if (!innermost || row.depth > innermost.depth) innermost = row;
  }
  if (!innermost) return null;
  const lane = laneAt(innermost, pointer.x);
  return lane ? slotIn(lane, input) : null;
}
