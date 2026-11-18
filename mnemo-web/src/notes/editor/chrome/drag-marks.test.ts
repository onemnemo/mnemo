// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { EditorView } from 'prosemirror-view';

import { buildNoteEditState } from '../../edit/build-edit-state';
import { block, span } from '../mapper/fixtures';
import { setDragMarks } from './drag-marks';

const views: EditorView[] = [];

afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

function mount(): EditorView {
  const built = buildNoteEditState([block('Text', [span('one')]), block('Text', [span('two')])]);
  if (!built.ok) throw new Error('fixture did not build');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const view = new EditorView(host, { state: built.state });
  views.push(view);
  return view;
}

const marked = (view: EditorView) => [...view.dom.children].map((el) => el.classList.contains('notes-drag-source'));

describe('drag marks', () => {
  it('mark the source and take it off again', () => {
    const view = mount();
    const first = view.state.doc.child(0);
    setDragMarks(view, { source: [{ from: 0, to: first.nodeSize }], lane: null });
    expect(marked(view)).toEqual([true, false]);
    setDragMarks(view, null);
    expect(marked(view)).toEqual([false, false]);
  });

  it('survive the editor redrawing the block', () => {
    const view = mount();
    setDragMarks(view, { source: [{ from: 0, to: view.state.doc.child(0).nodeSize }], lane: null });
    view.updateState(view.state.reconfigure({ plugins: view.state.plugins }));
    expect(marked(view)).toEqual([true, false]);
  });

  it('never dirty the note', () => {
    const view = mount();
    const before = view.state.doc;
    setDragMarks(view, { source: [{ from: 0, to: before.child(0).nodeSize }], lane: null });
    expect(view.state.doc).toBe(before);
  });

  it('drop when the document changes under them', () => {
    const view = mount();
    setDragMarks(view, { source: [{ from: 0, to: view.state.doc.child(0).nodeSize }], lane: null });
    view.dispatch(view.state.tr.insertText('x', 2));
    expect(marked(view)).toEqual([false, false]);
  });
});
