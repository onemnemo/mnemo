// @vitest-environment jsdom

/**
 * The block keys, driven through a mounted view with the real editable plugin stack so the
 * order they sit in is part of what is proved: Escape reaches them only when nothing above
 * wants it, and Shift+Up keeps its native meaning until blocks are marked.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';
import { undo } from 'prosemirror-history';

import { buildNoteEditState } from '../../edit/build-edit-state';
import { dispatchFind, getFindState } from '../../find/find-plugin';
import { getBlockSelection, setBlockSelection } from '../../selection/block-selection-plugin';
import { selectSingle } from '../../selection/block-selection';
import { useKeybindStore } from '@/keybinds/store';
import type { Keybind } from '@/keybinds/types';
import { block, resetFixtureIds, span } from '../mapper/fixtures';
import { toggleFormat } from '../marks/commands';
import { EditorState } from 'prosemirror-state';
import { editorSchema } from '../schema';
import { labelPlugins } from '@/mindmap/edit/label-plugins';
import { blockKeyAction } from './block-keys';

const views: EditorView[] = [];

beforeEach(() => {
  resetFixtureIds();
  useKeybindStore.getState().setKeybinds([]);
});

afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

type Blocks = Parameters<typeof buildNoteEditState>[0];

function mount(blocks: Blocks = names()): EditorView {
  const built = buildNoteEditState(blocks);
  if (!built.ok) throw new Error('fixture did not build');
  const container = document.createElement('div');
  document.body.appendChild(container);
  const view = new EditorView(container, { state: built.state });
  views.push(view);
  return view;
}

function names(): Blocks {
  return ['alpha', 'beta', 'gamma', 'delta'].map((text) => block('Text', [span(text)]));
}

function press(view: EditorView, init: KeyboardEventInit): boolean {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  return view.someProp('handleKeyDown', (f) => f(view, event)) === true;
}

const esc = { key: 'Escape' };
const shiftUp = { key: 'ArrowUp', shiftKey: true };
const shiftDown = { key: 'ArrowDown', shiftKey: true };
const moveUp = { key: 'ArrowUp', shiftKey: true, ctrlKey: true };
const moveDown = { key: 'ArrowDown', shiftKey: true, ctrlKey: true };
const dup = { key: 'd', ctrlKey: true };

function texts(view: EditorView): string[] {
  const out: string[] = [];
  view.state.doc.forEach((node) => out.push(node.textContent));
  return out;
}

function sidAt(view: EditorView, index: number): string {
  return String(view.state.doc.child(index).attrs.sid);
}

function startOf(view: EditorView, index: number): number {
  let pos = 0;
  for (let i = 0; i < index; i++) pos += view.state.doc.child(i).nodeSize;
  return pos;
}

function caretIn(view: EditorView, index: number, offset = 1): void {
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, startOf(view, index) + 2 + offset)));
}

function mark(view: EditorView, from: number, to = from): void {
  const selected = new Set<string>();
  for (let i = from; i <= to; i++) selected.add(sidAt(view, i));
  setBlockSelection(view, { selected, anchorSid: sidAt(view, from) });
}

function marked(view: EditorView): string[] {
  const set = getBlockSelection(view.state).selected;
  return texts(view).filter((_, i) => set.has(sidAt(view, i)));
}

describe('Escape from a caret', () => {
  it('marks the caret block', () => {
    const view = mount();
    caretIn(view, 1);
    expect(press(view, esc)).toBe(true);
    expect(marked(view)).toEqual(['beta']);
  });

  it('then clears the mark on the next press', () => {
    const view = mount();
    caretIn(view, 1);
    press(view, esc);
    expect(press(view, esc)).toBe(true);
    expect(getBlockSelection(view.state).selected.size).toBe(0);
  });

  it('leaves a text range to collapse first', () => {
    const view = mount();
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2, 4)));
    expect(press(view, esc)).toBe(true);
    expect(view.state.selection.empty).toBe(true);
    expect(getBlockSelection(view.state).selected.size).toBe(0);
  });

  it('closes find before it marks anything', () => {
    const view = mount();
    caretIn(view, 1);
    dispatchFind(view, { type: 'open' });
    expect(press(view, esc)).toBe(true);
    expect(getFindState(view.state).open).toBe(false);
    expect(getBlockSelection(view.state).selected.size).toBe(0);
    press(view, esc);
    expect(marked(view)).toEqual(['beta']);
  });

  it('leaves an armed script to its own Escape first', () => {
    const view = mount();
    caretIn(view, 1);
    toggleFormat('superscript')(view.state, view.dispatch);
    expect(press(view, esc)).toBe(true);
    expect(getBlockSelection(view.state).selected.size).toBe(0);
    expect(press(view, esc)).toBe(true);
    expect(marked(view)).toEqual(['beta']);
  });

  it('leaves an open slash menu to close first', () => {
    const view = mount();
    caretIn(view, 1, 0);
    const { from, to } = view.state.selection;
    const handled = view.someProp('handleTextInput', (f) => f(view, from, to, '/', () => view.state.tr));
    if (!handled) view.dispatch(view.state.tr.insertText('/', from, to));
    const menu = document.querySelector('.notes-slash-menu');
    expect(menu?.hasAttribute('data-hidden')).toBe(false);
    expect(press(view, esc)).toBe(true);
    expect(menu?.hasAttribute('data-hidden')).toBe(true);
    expect(getBlockSelection(view.state).selected.size).toBe(0);
  });

  it('marks a list item with the items nested under it', () => {
    const view = mount([
      block('BulletList', [span('parent')], { kind: 'empty' }, {
        children: [block('BulletList', [span('child')])],
      }),
      block('Text', [span('after')]),
    ]);
    caretIn(view, 0);
    press(view, esc);
    expect(getBlockSelection(view.state).selected.size).toBe(2);
  });

  it('is not an edit', () => {
    const view = mount();
    caretIn(view, 0);
    const before = view.state.doc;
    press(view, esc);
    expect(view.state.doc).toBe(before);
  });
});

describe('Shift+Up and Shift+Down', () => {
  it('leave text selection alone while no block is marked', () => {
    const view = mount();
    caretIn(view, 1);
    expect(press(view, shiftUp)).toBe(false);
    expect(press(view, shiftDown)).toBe(false);
    expect(getBlockSelection(view.state).selected.size).toBe(0);
  });

  it('extend the run from its anchor and shrink it back', () => {
    const view = mount();
    mark(view, 1);
    press(view, shiftDown);
    expect(marked(view)).toEqual(['beta', 'gamma']);
    press(view, shiftDown);
    expect(marked(view)).toEqual(['beta', 'gamma', 'delta']);
    press(view, shiftUp);
    expect(marked(view)).toEqual(['beta', 'gamma']);
    press(view, shiftUp);
    expect(marked(view)).toEqual(['beta']);
  });

  it('extend upward past the anchor', () => {
    const view = mount();
    mark(view, 2);
    press(view, shiftUp);
    press(view, shiftUp);
    expect(marked(view)).toEqual(['alpha', 'beta', 'gamma']);
    press(view, shiftDown);
    expect(marked(view)).toEqual(['beta', 'gamma']);
  });

  it('stop at the ends of the note and still swallow the key', () => {
    const view = mount();
    mark(view, 0);
    expect(press(view, shiftUp)).toBe(true);
    expect(marked(view)).toEqual(['alpha']);
    mark(view, 3);
    expect(press(view, shiftDown)).toBe(true);
    expect(marked(view)).toEqual(['delta']);
  });

  it('never edit the document', () => {
    const view = mount();
    mark(view, 1);
    const before = view.state.doc;
    press(view, shiftDown);
    expect(view.state.doc).toBe(before);
  });
});

describe('moving blocks', () => {
  it('moves a marked block down and keeps it marked', () => {
    const view = mount();
    mark(view, 1);
    expect(press(view, moveDown)).toBe(true);
    expect(texts(view)).toEqual(['alpha', 'gamma', 'beta', 'delta']);
    expect(marked(view)).toEqual(['beta']);
  });

  it('moves a marked run as one block of work', () => {
    const view = mount();
    mark(view, 1, 2);
    press(view, moveUp);
    expect(texts(view)).toEqual(['beta', 'gamma', 'alpha', 'delta']);
    expect(marked(view)).toEqual(['beta', 'gamma']);
    press(view, moveDown);
    press(view, moveDown);
    expect(texts(view)).toEqual(['alpha', 'delta', 'beta', 'gamma']);
    expect(marked(view)).toEqual(['beta', 'gamma']);
  });

  it('undoes a run move in one step', () => {
    const view = mount();
    mark(view, 1, 2);
    press(view, moveUp);
    undo(view.state, view.dispatch);
    expect(texts(view)).toEqual(['alpha', 'beta', 'gamma', 'delta']);
  });

  it('keeps every sid on the moved blocks', () => {
    const view = mount();
    const sids = [sidAt(view, 1), sidAt(view, 2)];
    mark(view, 1, 2);
    press(view, moveDown);
    expect([sidAt(view, 2), sidAt(view, 3)]).toEqual(sids);
  });

  it('does nothing at the end of the note and still swallows the key', () => {
    const view = mount();
    mark(view, 0);
    expect(press(view, moveUp)).toBe(true);
    expect(texts(view)).toEqual(['alpha', 'beta', 'gamma', 'delta']);
  });

  it('refuses blocks that are not neighbours', () => {
    const view = mount();
    setBlockSelection(view, { selected: new Set([sidAt(view, 0), sidAt(view, 2)]), anchorSid: sidAt(view, 0) });
    expect(press(view, moveDown)).toBe(true);
    expect(texts(view)).toEqual(['alpha', 'beta', 'gamma', 'delta']);
  });

  it('moves the caret block from a plain caret and keeps the caret in it', () => {
    const view = mount();
    caretIn(view, 1, 2);
    press(view, moveDown);
    expect(texts(view)).toEqual(['alpha', 'gamma', 'beta', 'delta']);
    const $head = view.state.selection.$head;
    expect($head.parent.textContent).toBe('beta');
    expect($head.parentOffset).toBe(2);
    expect(getBlockSelection(view.state).selected.size).toBe(0);
  });

  it('carries the children of a list item along', () => {
    const view = mount([
      block('Text', [span('first')]),
      block('BulletList', [span('parent')], { kind: 'empty' }, {
        children: [block('BulletList', [span('child')])],
      }),
    ]);
    caretIn(view, 1);
    press(view, moveUp);
    expect(view.state.doc.child(0).textContent).toBe('parentchild');
    expect(view.state.doc.child(1).textContent).toBe('first');
  });
});

describe('Ctrl+D', () => {
  it('duplicates the caret block with new identity and leaves the caret', () => {
    const view = mount();
    caretIn(view, 1);
    const caret = view.state.selection.from;
    expect(press(view, dup)).toBe(true);
    expect(texts(view)).toEqual(['alpha', 'beta', 'beta', 'gamma', 'delta']);
    expect(sidAt(view, 1)).not.toBe(sidAt(view, 2));
    expect(sidAt(view, 2)).not.toBe('');
    expect(view.state.selection.from).toBe(caret);
  });

  it('duplicates a marked run and marks the copies', () => {
    const view = mount();
    mark(view, 1, 2);
    press(view, dup);
    expect(texts(view)).toEqual(['alpha', 'beta', 'gamma', 'beta', 'gamma', 'delta']);
    const set = getBlockSelection(view.state).selected;
    expect([3, 4].every((i) => set.has(sidAt(view, i)))).toBe(true);
    expect(set.size).toBe(2);
  });

  it('is one undo step', () => {
    const view = mount();
    mark(view, 1, 2);
    press(view, dup);
    undo(view.state, view.dispatch);
    expect(texts(view)).toEqual(['alpha', 'beta', 'gamma', 'delta']);
  });
});

describe('Delete and Enter on a marked block', () => {
  it('still delete and return to text', () => {
    const view = mount();
    mark(view, 1);
    press(view, { key: 'Enter' });
    expect(getBlockSelection(view.state).selected.size).toBe(0);
    expect(view.state.selection.$head.parent.textContent).toBe('beta');
    setBlockSelection(view, selectSingle(sidAt(view, 1)));
    press(view, { key: 'Delete' });
    expect(texts(view)).toEqual(['alpha', 'gamma', 'delta']);
  });
});

function bind(actionId: string, chord: string, enabled = true): Keybind {
  return {
    actionId,
    namespace: 'editor',
    scope: 'Local',
    module: 'editor',
    enabled,
    bindings: [{ kind: 'Chord', chord }],
  } as unknown as Keybind;
}

describe('rebinding', () => {
  it('answers to the chord the catalog holds, not the default', () => {
    useKeybindStore.getState().setKeybinds([bind('editor.block.duplicate', 'Primary+Shift+D')]);
    const view = mount();
    caretIn(view, 0);
    expect(press(view, dup)).toBe(false);
    expect(press(view, { key: 'D', ctrlKey: true, shiftKey: true })).toBe(true);
    expect(texts(view)).toHaveLength(5);
  });

  it('is off when the catalog turns the row off', () => {
    useKeybindStore.getState().setKeybinds([bind('editor.block.duplicate', 'Primary+D', false)]);
    const view = mount();
    caretIn(view, 0);
    expect(press(view, dup)).toBe(false);
  });

  it('falls back to the default for a row the catalog lacks', () => {
    useKeybindStore.getState().setKeybinds([bind('editor.bold', 'Primary+B')]);
    expect(blockKeyAction(new KeyboardEvent('keydown', { key: 'd', ctrlKey: true }))).toBe('editor.block.duplicate');
  });
});

describe('the mindmap label editor', () => {
  it('has none of these keys', () => {
    const { schema, registry, inline } = editorSchema();
    const line = schema.nodes.line.create(null, schema.text('label'));
    const doc = schema.nodes.doc.create(null, schema.nodes.paragraph.create(null, line));
    let abandoned = 0;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView(container, {
      state: EditorState.create({
        schema,
        doc,
        plugins: labelPlugins(registry, inline, { finish: () => undefined, abandon: () => (abandoned += 1) }),
      }),
    });
    views.push(view);
    expect(press(view, dup)).toBe(false);
    expect(press(view, moveDown)).toBe(false);
    expect(press(view, shiftDown)).toBe(false);
    expect(view.state.doc.eq(doc)).toBe(true);
    expect(press(view, esc)).toBe(true);
    expect(abandoned).toBe(1);
    expect(getBlockSelection(view.state).selected.size).toBe(0);
  });
});

function caretInText(view: EditorView, text: string, offset = 1): void {
  let at = -1;
  view.state.doc.descendants((node, pos) => {
    if (at < 0 && node.isText && node.text === text) at = pos + offset;
  });
  if (at < 0) throw new Error(`no text ${text}`);
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
}

function allSids(view: EditorView): string[] {
  const out: string[] = [];
  view.state.doc.descendants((node) => {
    if (node.attrs.sid) out.push(String(node.attrs.sid));
  });
  return out;
}

/** The text of each block in a column cell of the first two-column row. */
function cellTexts(view: EditorView, cell: number, layout = 1): string[] {
  const row = view.state.doc.child(layout);
  const cells: PMNode[] = [];
  row.forEach((child) => {
    if (child.type.name === 'columnGroup') cells.push(child);
  });
  const out: string[] = [];
  cells[cell].forEach((child) => {
    if (child.type.name !== 'line') out.push(child.textContent);
  });
  return out;
}

describe('where the keys apply', () => {
  const table = () =>
    block('Table', [span('')], { kind: 'table', columnWidths: [180], headerRows: [], headerColumns: [], fullWidth: false }, {
      children: [
        block('TableRow', [span('')], { kind: 'empty' }, {
          children: [block('TableCell', [span('cell')], { kind: 'tableCell', fill: '' })],
        }),
      ],
    });

  it('ignores a press while an input method is composing', () => {
    const view = mount();
    caretIn(view, 1);
    expect(press(view, { ...esc, isComposing: true })).toBe(false);
    expect(press(view, { ...dup, isComposing: true })).toBe(false);
    expect(texts(view)).toEqual(['alpha', 'beta', 'gamma', 'delta']);
  });

  it('treats a caret in a table cell as being in the table', () => {
    const view = mount([block('Text', [span('above')]), table()]);
    caretInText(view, 'cell');
    press(view, moveUp);
    expect(view.state.doc.child(0).type.name).toBe('table');
    const before = allSids(view);
    press(view, dup);
    expect(view.state.doc.childCount).toBe(3);
    expect(new Set(allSids(view)).size).toBe(allSids(view).length);
    expect(allSids(view).length).toBeGreaterThan(before.length);
  });

  it('marks the whole table from a cell', () => {
    const view = mount([block('Text', [span('above')]), table()]);
    caretInText(view, 'cell');
    expect(press(view, esc)).toBe(true);
    expect(getBlockSelection(view.state).selected.size).toBe(1);
  });

  it('moves a block inside its column lane and never out of it', () => {
    const lane = (...items: string[]) =>
      block('ColumnGroup', [span('')], { kind: 'empty' }, { children: items.map((text) => block('Text', [span(text)])) });
    const view = mount([
      block('Text', [span('top')]),
      block('TwoColumn', [span('')], { kind: 'twoColumn', splitRatio: 0.5 }, {
        children: [lane('l1', 'l2'), lane('r1')],
      }),
    ]);
    caretInText(view, 'l1');
    press(view, moveDown);
    expect(cellTexts(view, 0)).toEqual(['l2', 'l1']);
    expect(view.state.doc.child(0).textContent).toBe('top');
    caretInText(view, 'r1');
    press(view, moveUp);
    expect(cellTexts(view, 1)).toEqual(['r1']);
  });

  it('duplicates a block inside its column lane', () => {
    const view = mount([
      block('TwoColumn', [span('')], { kind: 'twoColumn', splitRatio: 0.5 }, {
        children: [
          block('ColumnGroup', [span('')], { kind: 'empty' }, { children: [block('Text', [span('l1')])] }),
          block('ColumnGroup', [span('')], { kind: 'empty' }, { children: [block('Text', [span('r1')])] }),
        ],
      }),
    ]);
    caretInText(view, 'l1');
    press(view, dup);
    expect(cellTexts(view, 0, 0)).toEqual(['l1', 'l1']);
    expect(view.state.doc.childCount).toBe(1);
  });

  it('acts on a code block from inside its source', () => {
    const view = mount([
      block('Text', [span('above')]),
      block('Code', [span('let a = 1;')], { kind: 'code', language: 'typescript', source: 'let a = 1;' }),
    ]);
    caretInText(view, 'let a = 1;', 3);
    press(view, dup);
    expect(view.state.doc.childCount).toBe(3);
    expect(view.state.doc.child(2).type.name).toBe('codeBlock');
    press(view, moveUp);
    expect(view.state.doc.child(0).type.name).toBe('codeBlock');
  });

  it('gives the children of a duplicated list item identities of their own', () => {
    const view = mount([
      block('BulletList', [span('parent')], { kind: 'empty' }, { children: [block('BulletList', [span('child')])] }),
    ]);
    const before = new Set(allSids(view));
    caretIn(view, 0);
    press(view, dup);
    const after = allSids(view);
    expect(after).toHaveLength(4);
    expect(new Set(after).size).toBe(4);
    expect(after.filter((sid) => before.has(sid))).toHaveLength(2);
    expect(after.every((sid) => sid !== '')).toBe(true);
  });
});

describe('a text range across sibling blocks', () => {
  function selectAcross(view: EditorView, from: number, to: number): void {
    const a = startOf(view, from) + 3;
    const b = startOf(view, to) + 3;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, a, b)));
  }

  it('moves every block it covers and keeps the range', () => {
    const view = mount();
    selectAcross(view, 1, 2);
    expect(press(view, moveDown)).toBe(true);
    expect(texts(view)).toEqual(['alpha', 'delta', 'beta', 'gamma']);
    const { $from, $to } = view.state.selection;
    expect([$from.parent.textContent, $to.parent.textContent]).toEqual(['beta', 'gamma']);
    expect([$from.parentOffset, $to.parentOffset]).toEqual([1, 1]);
  });

  it('duplicates every block it covers', () => {
    const view = mount();
    selectAcross(view, 0, 1);
    press(view, dup);
    expect(texts(view)).toEqual(['alpha', 'beta', 'alpha', 'beta', 'gamma', 'delta']);
  });

  it('is one undo step', () => {
    const view = mount();
    selectAcross(view, 1, 2);
    press(view, moveUp);
    undo(view.state, view.dispatch);
    expect(texts(view)).toEqual(['alpha', 'beta', 'gamma', 'delta']);
  });
});

describe('Escape and the layers that own it', () => {
  function layer(attribute: string): HTMLElement {
    const el = document.createElement('div');
    el.setAttribute(attribute, '');
    document.body.appendChild(el);
    return el;
  }

  it.each(['data-edge-shown', 'data-peek'])('leaves a bare caret alone while %s is present', (attribute) => {
    const view = mount();
    caretIn(view, 1);
    const el = layer(attribute);
    expect(press(view, esc)).toBe(false);
    expect(getBlockSelection(view.state).selected.size).toBe(0);
    el.remove();
    expect(press(view, esc)).toBe(true);
  });
});

describe('a nested list among paragraphs', () => {
  function listNote(): Blocks {
    return [
      block('Text', [span('before')]),
      block('BulletList', [span('one')], { kind: 'empty' }, {
        children: [block('BulletList', [span('child a')]), block('BulletList', [span('child b')])],
      }),
      block('BulletList', [span('two')]),
      block('Text', [span('after')]),
    ];
  }

  function markedTexts(view: EditorView): string[] {
    const set = getBlockSelection(view.state).selected;
    const out: string[] = [];
    view.state.doc.descendants((node) => {
      if (node.attrs.sid !== undefined && set.has(String(node.attrs.sid))) out.push(String(node.firstChild?.textContent ?? node.textContent));
    });
    return out;
  }

  it('extends and shrinks the run a block at a time, the item standing for its children', () => {
    const view = mount(listNote());
    caretIn(view, 0);
    press(view, esc);
    expect(markedTexts(view)).toEqual(['before']);
    press(view, shiftDown);
    expect(markedTexts(view)).toEqual(['before', 'one', 'child a', 'child b']);
    press(view, shiftDown);
    expect(markedTexts(view)).toEqual(['before', 'one', 'child a', 'child b', 'two']);
    press(view, shiftDown);
    expect(markedTexts(view)).toEqual(['before', 'one', 'child a', 'child b', 'two', 'after']);
    press(view, shiftUp);
    press(view, shiftUp);
    expect(markedTexts(view)).toEqual(['before', 'one', 'child a', 'child b']);
    press(view, shiftUp);
    expect(markedTexts(view)).toEqual(['before']);
  });

  it('steps up past the whole list from the block after it', () => {
    const view = mount(listNote());
    caretIn(view, 3);
    press(view, esc);
    press(view, shiftUp);
    press(view, shiftUp);
    expect(markedTexts(view)).toEqual(['one', 'child a', 'child b', 'two', 'after']);
  });
});

describe('the run at the edge of a column cell', () => {
  const table = () =>
    block(
      'Table',
      [],
      { kind: 'table', columnWidths: [120], headerRows: [true], headerColumns: [false], fullWidth: false },
      {
        children: [
          block('TableRow', [], { kind: 'empty' }, {
            children: [block('TableCell', [span('cell')], { kind: 'tableCell', fill: '' })],
          }),
        ],
      },
    );

  it('stops at the cell edge instead of carrying the run out of the column', () => {
    const lane = (...items: Blocks[number][]) =>
      block('ColumnGroup', [span('')], { kind: 'empty' }, { children: items });
    const view = mount([
      block('TwoColumn', [span('')], { kind: 'twoColumn', splitRatio: 0.5 }, {
        children: [lane(block('Text', [span('l1')]), table()), lane(block('Text', [span('r1')]))],
      }),
      block('Text', [span('after')]),
    ]);
    let at = -1;
    view.state.doc.descendants((node, pos) => {
      if (at < 0 && node.isText && node.text === 'l1') at = pos + 1;
    });
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
    press(view, esc);
    expect(press(view, shiftDown)).toBe(true);
    const before = [...getBlockSelection(view.state).selected];
    expect(press(view, shiftDown)).toBe(true);
    expect([...getBlockSelection(view.state).selected]).toEqual(before);
    expect(press(view, shiftUp)).toBe(true);
    expect(getBlockSelection(view.state).selected.size).toBeLessThan(before.length);
  });
});
