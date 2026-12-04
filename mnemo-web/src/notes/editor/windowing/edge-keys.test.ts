// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { NodeSelection, Selection } from 'prosemirror-state';
import { buildNoteEditState } from '../../edit/build-edit-state';
import { block, resetFixtureIds, span } from '../mapper/fixtures';
import { mountEditor } from '../view/mount';

function mount(count: number) {
  resetFixtureIds();
  const built = buildNoteEditState(
    Array.from({ length: count }, (_, i) => block('Text', [span(`line ${String(i)}`)])),
    undefined,
    { windowing: true },
  );
  if (!built.ok) throw new Error('fixture did not build');
  const el = document.body.appendChild(document.createElement('div'));
  return mountEditor({ mount: el, state: built.state, registry: built.registry, reserveHeights: true });
}

function press(view: ReturnType<typeof mount>['view'], key: string, init: KeyboardEventInit = {}): boolean {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  return view.someProp('handleKeyDown', (f) => f(view, event)) === true;
}

describe('document edge keys', () => {
  it('moves the caret to the start and to the end of the note', () => {
    const { view } = mount(120);
    expect(press(view, 'End', { ctrlKey: true })).toBe(true);
    expect(view.state.selection.eq(Selection.atEnd(view.state.doc))).toBe(true);
    expect(press(view, 'Home', { ctrlKey: true })).toBe(true);
    expect(view.state.selection.eq(Selection.atStart(view.state.doc))).toBe(true);
  });

  it('makes the last block live when the caret goes there', () => {
    const { view } = mount(120);
    press(view, 'End', { ctrlKey: true });
    const last = view.dom.children[119];
    expect(last.hasAttribute('data-shell')).toBe(false);
  });

  it('extends from the start of a selected block to the end of the note', () => {
    const { view } = mount(120);
    const pos = view.state.doc.child(0).nodeSize + view.state.doc.child(1).nodeSize;
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
    expect(press(view, 'End', { ctrlKey: true, shiftKey: true })).toBe(true);
    const { from, to } = view.state.selection;
    expect(from).toBeLessThanOrEqual(pos + 3);
    expect(from).toBeGreaterThanOrEqual(pos);
    expect(to).toBe(Selection.atEnd(view.state.doc).to);
  });
});
