// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { TextSelection } from 'prosemirror-state';

import { buildNoteEditState } from '../../edit/build-edit-state';
import { block, span } from '../mapper/fixtures';
import { cellCaretPos, createTable } from '../table/model';
import { mountEditor } from '../view/mount';

afterEach(() => {
  document.body.replaceChildren();
});

function editorInMiddleCell() {
  const built = buildNoteEditState([block('Text', [span('before')])]);
  if (!built.ok) throw new Error('fixture did not build');
  const mount = document.body.appendChild(document.createElement('div'));
  const { view } = mountEditor({ mount, state: built.state, registry: built.registry });

  view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, createTable(view.state.schema, 1, 3)));
  const start = cellCaretPos(view.state.doc.firstChild!, 0, 0, 1);
  if (start === null) throw new Error('no caret position in the cell');
  view.dispatch(view.state.tr.insertText('abc', start));
  view.focus();
  return { view, start, end: start + 3 };
}

describe('caretSyncPlugin', () => {
  it.each([
    ['Backspace', 'start'],
    ['Delete', 'end'],
  ] as const)('keeps %s inside the cell when the caret has just moved to the %s', (key, edge) => {
    const editor = editorInMiddleCell();
    const { view } = editor;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, editor.start + 1)));
    const before = view.state.doc;

    // The browser moves the caret and the editor has not heard of it yet.
    const at = view.domAtPos(editor[edge]);
    document.getSelection()!.collapse(at.node, at.offset);
    const event = new KeyboardEvent('keydown', { key, keyCode: key === 'Delete' ? 46 : 8, bubbles: true, cancelable: true });
    view.dom.dispatchEvent(event);

    expect(view.state.selection.head).toBe(editor[edge]);
    expect(event.defaultPrevented).toBe(true);
    expect(view.state.doc.eq(before)).toBe(true);
    view.destroy();
  });
});
