import type { Node as PMNode, Schema } from 'prosemirror-model';

export const TABLE_COL_W = 180;
// Below this a column is too narrow to aim at so resizing stops here.
export const TABLE_MIN_COL_W = 72;
// Pasted tables with this many columns fill the page width.
const FIT_COLS_MIN = 5;
const FIT_COLS_MAX = 10;

export interface Rect {
  readonly r0: number;
  readonly c0: number;
  readonly r1: number;
  readonly c1: number;
}

export const normalizeRect = (rect: Rect): Rect => ({
  r0: Math.min(rect.r0, rect.r1),
  r1: Math.max(rect.r0, rect.r1),
  c0: Math.min(rect.c0, rect.c1),
  c1: Math.max(rect.c0, rect.c1),
});

export const isSingleCell = (rect: Rect): boolean => rect.r0 === rect.r1 && rect.c0 === rect.c1;

export const rectHolds = (rect: Rect | null, row: number, col: number): boolean =>
  rect !== null && row >= rect.r0 && row <= rect.r1 && col >= rect.c0 && col <= rect.c1;

function afterLine(node: PMNode): PMNode[] {
  const out: PMNode[] = [];
  node.forEach((child, _offset, index) => {
    if (index === 0 && (child.type.name === 'line' || child.type.name === 'codeLine')) return;
    out.push(child);
  });
  return out;
}

export const tableRows = (table: PMNode): PMNode[] => afterLine(table);
export const rowCells = (row: PMNode): PMNode[] => afterLine(row);

/** The widest row. A ragged table still reports a usable column count. */
export function columnCount(table: PMNode): number {
  let widest = 0;
  for (const row of tableRows(table)) widest = Math.max(widest, rowCells(row).length);
  return widest;
}

// A paste or an older note can leave the stored widths out of step with the rows.
export function columnWidths(table: PMNode): number[] {
  const stored = Array.isArray(table.attrs.columnWidths) ? (table.attrs.columnWidths as unknown[]) : [];
  const count = columnCount(table);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const value = stored[i];
    out.push(typeof value === 'number' && value >= TABLE_MIN_COL_W ? value : TABLE_COL_W);
  }
  return out;
}

function alignFlags(stored: unknown, count: number): boolean[] {
  const arr = Array.isArray(stored) ? stored : [];
  const out: boolean[] = [];
  for (let i = 0; i < count; i++) out.push(arr[i] === true);
  return out;
}

export function headerRowsOf(table: PMNode): boolean[] {
  return alignFlags(table.attrs.headerRows, tableRows(table).length);
}

export function headerColumnsOf(table: PMNode): boolean[] {
  return alignFlags(table.attrs.headerColumns, columnCount(table));
}

export const rowRect = (table: PMNode, row: number): Rect => ({
  r0: row,
  r1: row,
  c0: 0,
  c1: Math.max(0, columnCount(table) - 1),
});

export const colRect = (table: PMNode, col: number): Rect => ({
  r0: 0,
  r1: Math.max(0, tableRows(table).length - 1),
  c0: col,
  c1: col,
});

export function cellCaretPos(
  table: PMNode,
  tablePos: number,
  row: number,
  col: number,
  edge: 'start' | 'end' = 'start',
): number | null {
  const rows = tableRows(table);
  const target = rows[row];
  if (!target) return null;

  let at = tablePos + 1 + (table.firstChild?.nodeSize ?? 2);
  for (let r = 0; r < row; r++) at += rows[r].nodeSize;

  const cells = rowCells(target);
  const cell = cells[col];
  if (!cell) return null;
  let cellAt = at + 1 + (target.firstChild?.nodeSize ?? 2);
  for (let c = 0; c < col; c++) cellAt += cells[c].nodeSize;

  const start = cellAt + 2;
  return edge === 'start' ? start : start + (cell.firstChild?.content.size ?? 0);
}

export function cellAtPos(
  table: PMNode,
  tablePos: number,
  pos: number,
): { row: number; col: number } | null {
  const rows = tableRows(table);
  let at = tablePos + 1 + (table.firstChild?.nodeSize ?? 2);
  for (let row = 0; row < rows.length; row++) {
    const rowNode = rows[row];
    if (pos < at || pos > at + rowNode.nodeSize) {
      at += rowNode.nodeSize;
      continue;
    }
    const cells = rowCells(rowNode);
    let cellAt = at + 1 + (rowNode.firstChild?.nodeSize ?? 2);
    for (let col = 0; col < cells.length; col++) {
      const cell = cells[col];
      if (pos >= cellAt && pos <= cellAt + cell.nodeSize) return { row, col };
      cellAt += cell.nodeSize;
    }
    return null;
  }
  return null;
}

export function emptyCell(schema: Schema): PMNode {
  return schema.nodes.tableCell.create(null, schema.nodes.line.create());
}

export function buildRow(schema: Schema, cells: PMNode[]): PMNode {
  return schema.nodes.tableRow.create(null, [schema.nodes.line.create(), ...cells]);
}

function rebuild(table: PMNode, rows: PMNode[], attrs?: Record<string, unknown>): PMNode {
  const line = table.firstChild;
  return table.type.create(
    attrs ? { ...table.attrs, ...attrs } : table.attrs,
    [line && line.type.name === 'line' ? line : table.type.schema.nodes.line.create(), ...rows],
  );
}

function withCells(row: PMNode, cells: PMNode[]): PMNode {
  const line = row.firstChild;
  return row.type.create(row.attrs, [
    line && line.type.name === 'line' ? line : row.type.schema.nodes.line.create(),
    ...cells,
  ]);
}

export function createTable(schema: Schema, rows = 3, cols = 3): PMNode {
  const body = Array.from({ length: rows }, () =>
    buildRow(
      schema,
      Array.from({ length: cols }, () => emptyCell(schema)),
    ),
  );
  return schema.nodes.table.create(
    { columnWidths: Array.from({ length: cols }, () => TABLE_COL_W) },
    [schema.nodes.line.create(), ...body],
  );
}

export function insertRows(table: PMNode, at: number, count = 1): PMNode {
  const schema = table.type.schema;
  const cols = columnCount(table);
  const rows = tableRows(table);
  const flags = headerRowsOf(table);
  const made = Array.from({ length: count }, () =>
    buildRow(
      schema,
      Array.from({ length: cols }, () => emptyCell(schema)),
    ),
  );
  const index = Math.max(0, Math.min(at, rows.length));
  rows.splice(index, 0, ...made);
  flags.splice(index, 0, ...Array.from({ length: count }, () => false));
  return rebuild(table, rows, { headerRows: flags });
}

export function insertCols(table: PMNode, at: number, count = 1): PMNode {
  const schema = table.type.schema;
  const widths = columnWidths(table);
  const flags = headerColumnsOf(table);
  const index = Math.max(0, Math.min(at, widths.length));
  widths.splice(index, 0, ...Array.from({ length: count }, () => TABLE_COL_W));
  flags.splice(index, 0, ...Array.from({ length: count }, () => false));
  const rows = tableRows(table).map((row) => {
    const cells = rowCells(row);
    cells.splice(index, 0, ...Array.from({ length: count }, () => emptyCell(schema)));
    return withCells(row, cells);
  });
  return rebuild(table, rows, { columnWidths: widths, headerColumns: flags });
}

// The server mints a new sid on the next commit.
function withoutIdentity(node: PMNode): PMNode {
  return node.type.create({ ...node.attrs, id: '', sid: '' }, node.content, node.marks);
}

export function duplicateRow(table: PMNode, at: number): PMNode {
  const rows = tableRows(table);
  const source = rows[at];
  if (!source) return table;
  const copy = withCells(
    withoutIdentity(source),
    rowCells(source).map((cell) => withoutIdentity(cell)),
  );
  rows.splice(at + 1, 0, copy);
  const flags = headerRowsOf(table);
  flags.splice(at + 1, 0, flags[at] === true);
  return rebuild(table, rows, { headerRows: flags });
}

export function duplicateCol(table: PMNode, at: number): PMNode {
  const widths = columnWidths(table);
  if (at < 0 || at >= widths.length) return table;
  widths.splice(at + 1, 0, widths[at]);
  const flags = headerColumnsOf(table);
  flags.splice(at + 1, 0, flags[at] === true);
  const rows = tableRows(table).map((row) => {
    const cells = rowCells(row);
    const source = cells[at];
    cells.splice(at + 1, 0, source ? withoutIdentity(source) : emptyCell(table.type.schema));
    return withCells(row, cells);
  });
  return rebuild(table, rows, { columnWidths: widths, headerColumns: flags });
}

export function removeRow(table: PMNode, at: number): PMNode {
  const rows = tableRows(table);
  if (rows.length <= 1 || at < 0 || at >= rows.length) return table;
  return rebuild(
    table,
    rows.filter((_row, index) => index !== at),
    { headerRows: headerRowsOf(table).filter((_flag, index) => index !== at) },
  );
}

export function removeCol(table: PMNode, at: number): PMNode {
  const widths = columnWidths(table);
  if (widths.length <= 1 || at < 0 || at >= widths.length) return table;
  return rebuild(
    table,
    tableRows(table).map((row) =>
      withCells(
        row,
        rowCells(row).filter((_cell, index) => index !== at),
      ),
    ),
    {
      columnWidths: widths.filter((_width, index) => index !== at),
      headerColumns: headerColumnsOf(table).filter((_flag, index) => index !== at),
    },
  );
}

export function trimRows(table: PMNode, count: number): PMNode {
  const rows = tableRows(table);
  const keep = Math.max(1, rows.length - count);
  return rebuild(table, rows.slice(0, keep), { headerRows: headerRowsOf(table).slice(0, keep) });
}

export function trimCols(table: PMNode, count: number): PMNode {
  const widths = columnWidths(table);
  const keep = Math.max(1, widths.length - count);
  return rebuild(
    table,
    tableRows(table).map((row) => withCells(row, rowCells(row).slice(0, keep))),
    { columnWidths: widths.slice(0, keep), headerColumns: headerColumnsOf(table).slice(0, keep) },
  );
}

function shift<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(from < to ? to - 1 : to, 0, item);
  return next;
}

export function moveRow(table: PMNode, from: number, to: number): PMNode {
  return rebuild(table, shift(tableRows(table), from, to), {
    headerRows: shift(headerRowsOf(table), from, to),
  });
}

export function moveCol(table: PMNode, from: number, to: number): PMNode {
  return rebuild(
    table,
    tableRows(table).map((row) => withCells(row, shift(rowCells(row), from, to))),
    {
      columnWidths: shift(columnWidths(table), from, to),
      headerColumns: shift(headerColumnsOf(table), from, to),
    },
  );
}

export function toggleRowHeader(table: PMNode, at: number): PMNode {
  const flags = headerRowsOf(table);
  if (at < 0 || at >= flags.length) return table;
  flags[at] = !flags[at];
  return rebuild(table, tableRows(table), { headerRows: flags });
}

export function toggleColumnHeader(table: PMNode, at: number): PMNode {
  const flags = headerColumnsOf(table);
  if (at < 0 || at >= flags.length) return table;
  flags[at] = !flags[at];
  return rebuild(table, tableRows(table), { headerColumns: flags });
}

export const landedAt = (from: number, to: number): number => (to > from ? to - 1 : to);

export const movesAnything = (from: number, to: number): boolean => to !== from && to !== from + 1;

export function fillRect(table: PMNode, rect: Rect, fill: string): PMNode {
  const box = normalizeRect(rect);
  return rebuild(
    table,
    tableRows(table).map((row, r) => {
      if (r < box.r0 || r > box.r1) return row;
      return withCells(
        row,
        rowCells(row).map((cell, c) =>
          c < box.c0 || c > box.c1 ? cell : cell.type.create({ ...cell.attrs, fill }, cell.content),
        ),
      );
    }),
  );
}

export function clearRect(table: PMNode, rect: Rect): PMNode {
  const schema = table.type.schema;
  const box = normalizeRect(rect);
  return rebuild(
    table,
    tableRows(table).map((row, r) => {
      if (r < box.r0 || r > box.r1) return row;
      return withCells(
        row,
        rowCells(row).map((cell, c) =>
          c < box.c0 || c > box.c1 ? cell : cell.type.create(cell.attrs, schema.nodes.line.create()),
        ),
      );
    }),
  );
}

export function setColumnWidth(table: PMNode, at: number, width: number): PMNode {
  const widths = columnWidths(table);
  if (at < 0 || at >= widths.length) return table;
  widths[at] = Math.max(TABLE_MIN_COL_W, Math.round(width));
  return rebuild(table, tableRows(table), { columnWidths: widths, fullWidth: false });
}

const KEY_STEP_PX = 16;
const KEY_STEP_FINE_PX = 4;

export function steppedColumnWidth(key: string, fine: boolean, width: number): number | null {
  if (key === 'Home') return TABLE_MIN_COL_W;
  const dir = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
  if (dir === 0) return null;
  return Math.max(TABLE_MIN_COL_W, Math.round(width) + dir * (fine ? KEY_STEP_FINE_PX : KEY_STEP_PX));
}

export function squareUp(table: PMNode): PMNode | null {
  const schema = table.type.schema;
  const cols = columnCount(table);
  if (cols === 0) return null;
  let changed = false;
  const rows = tableRows(table).map((row) => {
    const cells = rowCells(row);
    if (cells.length === cols) return row;
    changed = true;
    const next = cells.slice(0, cols);
    while (next.length < cols) next.push(emptyCell(schema));
    return withCells(row, next);
  });
  const widths = columnWidths(table);
  const stored = table.attrs.columnWidths;
  const widthsDiffer = !Array.isArray(stored) || stored.length !== widths.length;
  // Header flags are not repaired here since readers pad and trim them on read.
  if (!changed && !widthsDiffer) return null;
  return rebuild(table, rows, { columnWidths: widths });
}

export type GridValue = string | PMNode;

function cellLine(schema: Schema, value: GridValue): PMNode {
  if (typeof value !== 'string') return value;
  return schema.nodes.line.create(null, value.length > 0 ? schema.text(value) : null);
}

export function readRectLines(table: PMNode, rect: Rect): PMNode[][] {
  const schema = table.type.schema;
  const box = normalizeRect(rect);
  const rows = tableRows(table);
  const out: PMNode[][] = [];
  for (let r = box.r0; r <= box.r1; r++) {
    const cells = rows[r] ? rowCells(rows[r]) : [];
    const line: PMNode[] = [];
    for (let c = box.c0; c <= box.c1; c++) {
      const first = cells[c]?.firstChild;
      line.push(first && first.type.name === 'line' ? first : schema.nodes.line.create());
    }
    out.push(line);
  }
  return out;
}

export function readRectText(table: PMNode, rect: Rect): string[][] {
  const box = normalizeRect(rect);
  const rows = tableRows(table);
  const out: string[][] = [];
  for (let r = box.r0; r <= box.r1; r++) {
    const cells = rows[r] ? rowCells(rows[r]) : [];
    const line: string[] = [];
    for (let c = box.c0; c <= box.c1; c++) line.push(cells[c]?.textContent ?? '');
    out.push(line);
  }
  return out;
}

export function writeCells(
  table: PMNode,
  at: { row: number; col: number },
  grid: readonly (readonly GridValue[])[],
): PMNode {
  const height = grid.length;
  const width = grid.reduce((widest, row) => Math.max(widest, row.length), 0);
  if (height === 0 || width === 0) return table;
  const schema = table.type.schema;

  let next = table;
  const missingRows = at.row + height - tableRows(next).length;
  if (missingRows > 0) next = insertRows(next, tableRows(next).length, missingRows);
  const missingCols = at.col + width - columnCount(next);
  if (missingCols > 0) next = insertCols(next, columnCount(next), missingCols);

  const rows = tableRows(next).map((row, r) => {
    if (r < at.row || r >= at.row + height) return row;
    const values = grid[r - at.row];
    const cells = rowCells(row).map((cell, c) => {
      if (c < at.col || c >= at.col + width) return cell;
      const value = values[c - at.col];
      return value === undefined ? cell : cell.type.create(cell.attrs, cellLine(schema, value));
    });
    return withCells(row, cells);
  });
  return rebuild(next, rows);
}

export function gridToTable(schema: Schema, grid: readonly (readonly GridValue[])[]): PMNode {
  const width = grid.reduce((widest, row) => Math.max(widest, row.length), 0);
  if (grid.length === 0 || width === 0) return createTable(schema, 1, 1);
  const body = grid.map((values) =>
    buildRow(
      schema,
      Array.from({ length: width }, (_unused, c) =>
        schema.nodes.tableCell.create(null, cellLine(schema, values[c] ?? '')),
      ),
    ),
  );
  return schema.nodes.table.create(
    { columnWidths: Array.from({ length: width }, () => TABLE_COL_W), fullWidth: width >= FIT_COLS_MIN && width <= FIT_COLS_MAX },
    [schema.nodes.line.create(), ...body],
  );
}
