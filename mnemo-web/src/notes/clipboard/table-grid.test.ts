// @vitest-environment jsdom
/**
 * The cell clipboard: serializing a rectangle to the grid formats a spreadsheet
 * reads, parsing those formats back, and the end to end paste that spreads a grid
 * across cells (growing the table), builds a table from a pasted HTML table, and
 * leaves ordinary tab text alone outside a table.
 */

import { describe, expect, it } from 'vitest';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';

import { createEditorSchema } from '../editor/schema';
import { invariantPipeline } from '../editor/pipeline/invariants';
import { cellCaretPos, normalizeRect, readRectLines, readRectText, rowCells, tableRows } from '../editor/table/model';
import { handleInternalPaste, richGrid } from './paste';
import { gridToHtml, gridToTsv, isMultiCell, linesToHtml, parseClipboardGrid } from './table-grid';

const { schema, registry } = createEditorSchema();

// --- builders ---------------------------------------------------------------

function line(text?: string): PMNode {
  return schema.nodes.line.create(null, text ? schema.text(text) : null);
}
function para(text?: string): PMNode {
  return schema.nodes.paragraph.create(null, line(text));
}
function cell(text?: string): PMNode {
  return schema.nodes.tableCell.create(null, line(text));
}
function tableRow(...cells: PMNode[]): PMNode {
  return schema.nodes.tableRow.create(null, [line(), ...cells]);
}
function table(...rows: PMNode[]): PMNode {
  return schema.nodes.table.create({ columnWidths: [] }, [line(), ...rows]);
}
function doc(...blocks: PMNode[]): PMNode {
  return schema.nodes.doc.create(null, blocks);
}

function transfer(types: Record<string, string>): DataTransfer {
  return { getData: (type: string) => types[type] ?? '' } as unknown as DataTransfer;
}

/** A minimal view whose state is reapplied on dispatch, enough for the paste path. */
function fakeView(document: PMNode, from: number): EditorView {
  const holder = {
    state: EditorState.create({
      schema,
      doc: document,
      selection: TextSelection.create(document, from),
      plugins: [invariantPipeline(registry)],
    }),
  };
  return {
    get state() {
      return holder.state;
    },
    dispatch(tr: Transaction) {
      holder.state = holder.state.apply(tr);
    },
    composing: false,
  } as unknown as EditorView;
}

function firstTable(document: PMNode): PMNode | null {
  let found: PMNode | null = null;
  document.descendants((node) => {
    if (found) return false;
    if (node.type.name === 'table') found = node;
    return !found;
  });
  return found;
}
function textGrid(t: PMNode): string[][] {
  return tableRows(t).map((row) => rowCells(row).map((c) => c.textContent));
}

// --- serialization ----------------------------------------------------------

describe('grid serialization', () => {
  it('writes tab separated text, flattening a cell break to a space', () => {
    expect(gridToTsv([['a', 'b'], ['c\nd', 'e']])).toBe('a\tb\nc d\te');
  });

  it('writes an HTML table, keeping a cell break as a <br> and escaping markup', () => {
    expect(gridToHtml([['a<b>', 'c\nd']])).toBe('<table><tbody><tr><td>a&lt;b&gt;</td><td>c<br>d</td></tr></tbody></table>');
  });

  it('counts a rectangle as multi-cell but a lone value as not', () => {
    expect(isMultiCell([['a', 'b']])).toBe(true);
    expect(isMultiCell([['a'], ['b']])).toBe(true);
    expect(isMultiCell([['a']])).toBe(false);
    expect(isMultiCell([])).toBe(false);
  });
});

describe('parseClipboardGrid', () => {
  it('reads an HTML table and flags it as from HTML', () => {
    const parsed = parseClipboardGrid(
      transfer({ 'text/html': '<table><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></table>' }),
    );
    expect(parsed).toEqual({ grid: [['a', 'b'], ['c', 'd']], fromHtml: true });
  });

  it('reads tab separated text and flags it as not from HTML', () => {
    const parsed = parseClipboardGrid(transfer({ 'text/plain': 'a\tb\nc\td' }));
    expect(parsed).toEqual({ grid: [['a', 'b'], ['c', 'd']], fromHtml: false });
  });

  it('turns a cell <br> back into a newline', () => {
    const parsed = parseClipboardGrid(transfer({ 'text/html': '<table><tr><td>x<br>y</td></tr></table>' }));
    expect(parsed?.grid).toEqual([['x\ny']]);
  });

  it('is nothing for plain text without a tab', () => {
    expect(parseClipboardGrid(transfer({ 'text/plain': 'just words' }))).toBeNull();
  });

  it('is nothing when the fragment carries prose around the table', () => {
    // The tab separated text of such a fragment is the article's own tabs, so it
    // is no grid either and the whole clipboard belongs to the HTML path.
    const parsed = parseClipboardGrid(
      transfer({
        'text/html': '<p>Intro.</p><table><tr><td>a</td><td>b</td></tr></table>',
        'text/plain': 'Intro.\na\tb',
      }),
    );
    expect(parsed).toBeNull();
  });

  it('is nothing for a layout table wrapping an article', () => {
    const parsed = parseClipboardGrid(
      transfer({
        'text/html':
          '<table><tr><td><h1>Title</h1><p>Body.</p></td><td><p>Aside.</p></td></tr></table>',
      }),
    );
    expect(parsed).toBeNull();
  });

  it('still reads a table a spreadsheet wraps in markup of its own', () => {
    const parsed = parseClipboardGrid(
      transfer({
        'text/html':
          '<meta charset="utf-8"><style>td{}</style><div><table><tr><td>a</td><td>b</td></tr></table></div>',
      }),
    );
    expect(parsed).toEqual({ grid: [['a', 'b']], fromHtml: true });
  });
});

// --- paste ------------------------------------------------------------------

describe('pasting a grid', () => {
  it('spreads a tab separated grid across cells from the caret', () => {
    const t = table(tableRow(cell(), cell()), tableRow(cell(), cell()));
    const document = doc(para('before'), t);
    const tablePos = document.child(0).nodeSize;
    const view = fakeView(document, cellCaretPos(t, tablePos, 0, 0, 'start')!);

    const handled = handleInternalPaste(view, transfer({ 'text/plain': 'X\tY\nZ\tW' }), registry);

    expect(handled).toBe(true);
    expect(textGrid(firstTable(view.state.doc)!)).toEqual([
      ['X', 'Y'],
      ['Z', 'W'],
    ]);
    // Untouched blocks around the table survive.
    expect(view.state.doc.child(0).textContent).toBe('before');
  });

  it('grows the table when the grid overflows past the caret cell', () => {
    const t = table(tableRow(cell('a'), cell('b')), tableRow(cell('c'), cell('d')));
    const document = doc(t);
    const view = fakeView(document, cellCaretPos(t, 0, 1, 1, 'start')!);

    const handled = handleInternalPaste(view, transfer({ 'text/plain': 'P\tQ\nR\tS' }), registry);

    expect(handled).toBe(true);
    expect(textGrid(firstTable(view.state.doc)!)).toEqual([
      ['a', 'b', ''],
      ['c', 'P', 'Q'],
      ['', 'R', 'S'],
    ]);
  });

  it('builds a new table from an HTML table pasted outside a table', () => {
    const document = doc(para(''));
    const view = fakeView(document, 2);

    const handled = handleInternalPaste(
      view,
      transfer({ 'text/html': '<table><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></table>' }),
      registry,
    );

    expect(handled).toBe(true);
    const built = firstTable(view.state.doc);
    expect(built).not.toBeNull();
    expect(textGrid(built!)).toEqual([
      ['A', 'B'],
      ['C', 'D'],
    ]);
  });

  it('leaves tab separated text outside a table as ordinary text', () => {
    const document = doc(para(''));
    const view = fakeView(document, 2);

    handleInternalPaste(view, transfer({ 'text/plain': 'a\tb\tc' }), registry);

    // No table was conjured from plain tab text; it stayed in the paragraph.
    expect(firstTable(view.state.doc)).toBeNull();
    expect(view.state.doc.textContent).toContain('a');
  });

  it('keeps the prose a web page put around its table', () => {
    const document = doc(para(''));
    const view = fakeView(document, 2);

    const handled = handleInternalPaste(
      view,
      transfer({
        'text/html':
          '<p>Intro paragraph.</p><table><tr><td>a</td><td>b</td></tr></table><p>Closing paragraph.</p>',
        'text/plain': 'Intro paragraph.\na\tb\nClosing paragraph.',
      }),
      registry,
    );

    expect(handled).toBe(true);
    const text = view.state.doc.textContent;
    expect(text).toContain('Intro paragraph.');
    expect(text).toContain('Closing paragraph.');
    // The table came through the HTML path as a table, not as loose cell text.
    expect(textGrid(firstTable(view.state.doc)!)).toEqual([['a', 'b']]);
  });

  it('keeps the article body when a page wraps it in a layout table', () => {
    const document = doc(para(''));
    const view = fakeView(document, 2);

    const handled = handleInternalPaste(
      view,
      transfer({
        'text/html':
          '<table><tr><td><h1>Title</h1><p>First body paragraph.</p></td><td><p>Sidebar.</p></td></tr></table>',
        'text/plain': 'Title\nFirst body paragraph.\tSidebar.',
      }),
      registry,
    );

    expect(handled).toBe(true);
    const types: string[] = [];
    view.state.doc.forEach((node) => types.push(node.type.name));
    // A heading in a cell is the page's structure, not a cell's text.
    expect(types).toContain('heading');
    expect(view.state.doc.textContent).toContain('First body paragraph.');
  });
});

// --- marks in cells ---------------------------------------------------------

describe('copying cells and pasting them back', () => {
  const bold = schema.marks.strong;
  const italic = schema.marks.em;

  function richCell(...parts: [string, readonly import('prosemirror-model').Mark[]][]): PMNode {
    return schema.nodes.tableCell.create(
      null,
      schema.nodes.line.create(null, parts.map(([text, marks]) => schema.text(text, marks))),
    );
  }

  /** What a copy of `rect` of `source` puts on the clipboard. */
  function copied(source: PMNode, rect: { r0: number; c0: number; r1: number; c1: number }): DataTransfer {
    const box = normalizeRect(rect);
    return transfer({
      'text/plain': gridToTsv(readRectText(source, box)),
      'text/html': linesToHtml(readRectLines(source, box)),
    });
  }

  const source = () =>
    table(
      tableRow(richCell(['one ', []], ['bold', [bold.create()]]), richCell(['two', [italic.create()]])),
      tableRow(cell('three'), cell('four')),
    );

  it('writes the marks into the HTML cells and plain words into the text', () => {
    const data = copied(source(), { r0: 0, c0: 0, r1: 0, c1: 1 });
    expect(data.getData('text/html')).toContain('<strong>bold</strong>');
    expect(data.getData('text/html')).toContain('<em>two</em>');
    expect(data.getData('text/plain')).toBe('one bold\ttwo');
  });

  it('keeps the marks when a 2 by 2 block is pasted into another table', () => {
    const data = copied(source(), { r0: 0, c0: 0, r1: 1, c1: 1 });
    const target = table(tableRow(cell(), cell(), cell()), tableRow(cell(), cell(), cell()), tableRow(cell(), cell(), cell()));
    const document = doc(target);
    const view = fakeView(document, cellCaretPos(target, 0, 1, 1, 'start')!);

    expect(handleInternalPaste(view, data, registry)).toBe(true);

    const pasted = firstTable(view.state.doc)!;
    expect(textGrid(pasted)).toEqual([
      ['', '', ''],
      ['', 'one bold', 'two'],
      ['', 'three', 'four'],
    ]);
    const marked = rowCells(tableRows(pasted)[1])[1].firstChild!;
    expect(marked.child(1).marks.map((mark) => mark.type.name)).toEqual(['strong']);
    expect(rowCells(tableRows(pasted)[1])[2].firstChild!.child(0).marks.map((mark) => mark.type.name)).toEqual(['em']);
  });

  it('adds the rows and columns a paste runs past the edge into', () => {
    const data = copied(source(), { r0: 0, c0: 0, r1: 1, c1: 1 });
    const target = table(tableRow(cell('x'), cell('y')), tableRow(cell('z'), cell('w')));
    const view = fakeView(doc(target), cellCaretPos(target, 0, 1, 1, 'start')!);

    handleInternalPaste(view, data, registry);

    expect(textGrid(firstTable(view.state.doc)!)).toEqual([
      ['x', 'y', ''],
      ['z', 'one bold', 'two'],
      ['', 'three', 'four'],
    ]);
  });

  it('pastes a row of cells over a row, overwriting what is there', () => {
    const data = copied(source(), { r0: 1, c0: 0, r1: 1, c1: 1 });
    const target = table(tableRow(cell('a'), cell('b')), tableRow(cell('c'), cell('d')));
    const view = fakeView(doc(target), cellCaretPos(target, 0, 0, 0, 'start')!);

    handleInternalPaste(view, data, registry);

    expect(textGrid(firstTable(view.state.doc)!)).toEqual([
      ['three', 'four'],
      ['c', 'd'],
    ]);
  });

  it('pastes a column of cells down a column', () => {
    const data = copied(source(), { r0: 0, c0: 1, r1: 1, c1: 1 });
    const target = table(tableRow(cell('a'), cell('b')), tableRow(cell('c'), cell('d')));
    const view = fakeView(doc(target), cellCaretPos(target, 0, 0, 1, 'start')!);

    // A column copies as a grid of one cell per row, tab separated text has no tabs, so it comes as HTML.
    handleInternalPaste(view, data, registry);

    expect(textGrid(firstTable(view.state.doc)!)).toEqual([
      ['a', 'two'],
      ['c', 'four'],
    ]);
  });

  it('pastes spreadsheet text starting at the caret cell', () => {
    const target = table(tableRow(cell('a'), cell('b')), tableRow(cell('c'), cell('d')));
    const view = fakeView(doc(target), cellCaretPos(target, 0, 1, 0, 'start')!);

    handleInternalPaste(view, transfer({ 'text/plain': '1\t2\n3\t4' }), registry);

    expect(textGrid(firstTable(view.state.doc)!)).toEqual([
      ['a', 'b'],
      ['1', '2'],
      ['3', '4'],
    ]);
  });

  it('fills a pasted block as one undoable change', () => {
    const data = copied(source(), { r0: 0, c0: 0, r1: 1, c1: 1 });
    const target = table(tableRow(cell(), cell()), tableRow(cell(), cell()));
    const view = fakeView(doc(target), cellCaretPos(target, 0, 0, 0, 'start')!);
    const dispatched: Transaction[] = [];
    const original = view.dispatch.bind(view);
    view.dispatch = (tr: Transaction) => {
      dispatched.push(tr);
      original(tr);
    };

    handleInternalPaste(view, data, registry);

    expect(dispatched).toHaveLength(1);
  });
});

describe('what a marked HTML paste lets through', () => {
  const two = '<table><tr><td>a</td><td>b</td></tr></table>';

  it('drops javascript: links and event handler attributes but keeps the words', () => {
    const html =
      '<table><tr><td><a href="javascript:alert(1)" onclick="x()">bad</a></td>' +
      '<td><b onmouseover="y()">fine</b></td></tr></table>';
    const target = table(tableRow(cell(), cell()));
    const view = fakeView(doc(target), cellCaretPos(target, 0, 0, 0, 'start')!);

    handleInternalPaste(view, transfer({ 'text/html': html }), registry);

    const pasted = firstTable(view.state.doc)!;
    expect(textGrid(pasted)).toEqual([['bad', 'fine']]);
    const json = JSON.stringify(pasted.toJSON());
    expect(json).not.toContain('javascript');
    expect(json).not.toContain('onclick');
    expect(json).not.toContain('onmouseover');
  });

  it('falls back to the plain grid when the HTML does not read back at the same shape', () => {
    const plain = [['x']];
    expect(richGrid(schema, two, plain)).toBe(plain);
    expect(richGrid(schema, '<p>no table here</p>', plain)).toBe(plain);
  });

  it('reads the HTML cells when the shape matches', () => {
    const rich = richGrid(schema, two, [['a', 'b']]);
    expect(rich).toHaveLength(1);
    expect(typeof rich[0][0]).not.toBe('string');
  });

  it('still builds a table from marked HTML pasted outside one', () => {
    const view = fakeView(doc(para('')), 2);
    handleInternalPaste(view, transfer({ 'text/html': '<table><tr><td><b>A</b></td><td>B</td></tr></table>' }), registry);
    expect(textGrid(firstTable(view.state.doc)!)).toEqual([['A', 'B']]);
  });

  it('leaves tab separated text alone when the caret is in a table but not in a cell', () => {
    const target = table(tableRow(cell('a'), cell('b')));
    const view = fakeView(doc(target), 1);
    const tab = String.fromCharCode(9);

    handleInternalPaste(view, transfer({ 'text/plain': `1${tab}2` }), registry);

    // Not spread over cells: the paste took the ordinary text path, tab and all.
    const cells = firstTable(view.state.doc) ? textGrid(firstTable(view.state.doc)!).flat() : [];
    expect(cells).not.toContain('1');
    expect(cells).not.toContain('2');
    expect(view.state.doc.textContent).toContain(`1${tab}2`);
  });
});
