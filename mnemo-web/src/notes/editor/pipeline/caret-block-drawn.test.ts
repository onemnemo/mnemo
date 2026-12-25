// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';

import { buildNoteEditState } from '../../edit/build-edit-state';
import { defaultTextStyle, type Block } from '../../model/types';
import { splitBlock } from '../commands/structure';

function text(value: string, order: number, children: Block[] | null = null): Block {
  return {
    id: `id-${String(order)}`,
    sid: `s000${String(order)}`,
    type: 'Text',
    spans: [{ kind: 'text', text: value, style: { ...defaultTextStyle } }],
    payload: { kind: 'empty' },
    meta: {},
    order,
    children,
  };
}

let view: EditorView | null = null;

function mount(blocks: Block[]): EditorView {
  const built = buildNoteEditState(blocks);
  if (!built.ok) throw new Error(built.reason.kind);
  const place = document.createElement('div');
  document.body.append(place);
  view = new EditorView(place, { state: built.state });
  return view;
}

function marked(editor: EditorView): number[] {
  return [...editor.dom.children].flatMap((child, i) => (child.classList.contains('notes-caret-block') ? [i] : []));
}

function caretAt(editor: EditorView, pos: number): void {
  editor.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos)));
}

afterEach(() => {
  view?.destroy();
  view = null;
  document.body.replaceChildren();
});

describe('the block with the caret', () => {
  it('is marked as soon as Enter makes it', () => {
    const editor = mount([text('Tasks', 0)]);
    caretAt(editor, 7);

    splitBlock(editor.state, editor.dispatch);

    expect(editor.dom.children).toHaveLength(2);
    expect(marked(editor)).toEqual([1]);
  });

  it('is the only one marked as the caret moves', () => {
    const editor = mount([text('One', 0), text('Two', 1)]);
    caretAt(editor, 2);
    expect(marked(editor)).toEqual([0]);

    caretAt(editor, editor.state.doc.child(0).nodeSize + 2);
    expect(marked(editor)).toEqual([1]);
  });

  it('is the outermost one for a caret in a nested line', () => {
    const editor = mount([text('One', 0), text('Two', 1, [text('Inside', 2)])]);
    caretAt(editor, editor.state.doc.content.size - 3);
    expect(marked(editor)).toEqual([1]);
  });

  it('is none while a whole block is selected', () => {
    const editor = mount([text('One', 0)]);
    editor.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)));
    expect(marked(editor)).toEqual([]);
  });

  it('is drawn even while content-visibility would skip it', () => {
    const css = readFileSync(resolve(__dirname, '../../page/notes-editor.css'), 'utf8');
    const rule = /> \.notes-caret-block[^{]*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toContain('content-visibility: visible;');
    expect(rule).toContain('contain: layout style paint;');
  });
});
