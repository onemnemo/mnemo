export const INSERT_BAND = 0.25;

/** The snap band never shrinks below this so a one line row still has three bands. */
export const MIN_SNAP_BAND = 4;

export const DROP_LINE_HEIGHT = 2;

export interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface BlockRow {
  index: number;
  top: number;
  bottom: number;
}

export interface ReorderTarget {
  insertIndex: number;
  moveTo: number;
  line: Box;
}

export interface ResolveReorderInput {
  rows: readonly BlockRow[];
  blockCount: number;
  sourceIndex: number | null;
  sourceEndIndex?: number;
  pointerY: number;
  left: number;
  width: number;
  previousInsertIndex: number | null;
}

export function insertIndexAt(input: ResolveReorderInput): number {
  const { rows, blockCount, pointerY, previousInsertIndex } = input;
  if (rows.length === 0) return blockCount;

  const first = rows[0];
  const last = rows[rows.length - 1];
  if (pointerY < first.top) return first.index;
  if (pointerY >= last.bottom) return blockCount;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const next = rows[i + 1];
    // Border boxes leave a margin gap so each row extends down to the next row.
    const rangeBottom = next ? next.top : row.bottom;
    if (pointerY < row.top || pointerY >= rangeBottom) continue;

    const height = row.bottom - row.top;
    const band = Math.max(MIN_SNAP_BAND, height * INSERT_BAND);
    const before = row.index;
    const after = row.index + 1;

    if (pointerY >= row.bottom - band) return after;
    if (pointerY < row.top + band) return before;

    if (previousInsertIndex === before || previousInsertIndex === after) return previousInsertIndex;
    return pointerY < (row.top + row.bottom) / 2 ? before : after;
  }

  return blockCount;
}

export function lineYFor(input: ResolveReorderInput, insertIndex: number): number | null {
  const { rows } = input;
  if (rows.length === 0) return null;

  const at = rows.find((row) => row.index === insertIndex);
  if (at) return at.top;
  const before = rows.find((row) => row.index === insertIndex - 1);
  if (before) return before.bottom;

  const first = rows[0];
  const last = rows[rows.length - 1];
  if (insertIndex <= first.index) return first.top;
  if (insertIndex > last.index) return last.bottom;
  return null;
}

export function resolveBlockReorder(input: ResolveReorderInput): ReorderTarget | null {
  // A nested block has two gaps on one top level block so only a same level move is skipped.
  if (input.blockCount <= 1 && input.sourceIndex !== null) return null;

  const insertIndex = insertIndexAt(input);
  const sourceEnd = input.sourceEndIndex ?? input.sourceIndex;
  if (
    input.sourceIndex !== null &&
    sourceEnd !== null &&
    insertIndex >= input.sourceIndex &&
    insertIndex <= sourceEnd + 1
  ) {
    return null;
  }

  const lineY = lineYFor(input, insertIndex);
  if (lineY === null) return null;

  const moveTo =
    input.sourceIndex !== null && sourceEnd !== null && input.sourceIndex < insertIndex
      ? insertIndex - (sourceEnd - input.sourceIndex + 1)
      : insertIndex;
  return {
    insertIndex,
    moveTo,
    line: {
      top: lineY - DROP_LINE_HEIGHT / 2,
      left: input.left,
      width: input.width,
      height: DROP_LINE_HEIGHT,
    },
  };
}
