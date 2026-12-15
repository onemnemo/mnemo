// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';

import { createEditorSchema } from '../schema';
import { SYNC_CONFLICT_META_KEY, keepSyncConflict, removeSyncConflict, syncConflictPlugin } from './sync-conflict';

const { schema } = createEditorSchema();

function paragraph(id: string, text: string, meta: Record<string, unknown> = {}) {
  return schema.nodes.paragraph.create({ id, meta }, schema.nodes.line.create(null, schema.text(text)));
}

function mount(...blocks: ReturnType<typeof paragraph>[]) {
  const state = EditorState.create({ doc: schema.nodes.doc.create(null, blocks), plugins: [syncConflictPlugin()] });
  return new EditorView(document.createElement('div'), { state });
}

describe('sync conflict bar', () => {
  it('shows a bar only over the marked copy', () => {
    const view = mount(paragraph('a', 'Meet at five.'), paragraph('b', 'Meet at three.', { [SYNC_CONFLICT_META_KEY]: true }));

    expect(view.dom.querySelectorAll('.notes-sync-conflict-bar')).toHaveLength(1);
    expect(view.dom.querySelectorAll('.notes-sync-conflict')).toHaveLength(1);
    view.destroy();
  });

  it('keeps both versions by dropping the mark', () => {
    const view = mount(paragraph('a', 'one'), paragraph('b', 'two', { [SYNC_CONFLICT_META_KEY]: true, other: 1 }));

    expect(keepSyncConflict(view, 'b')).toBe(true);

    expect(view.state.doc.childCount).toBe(2);
    expect(view.state.doc.child(1).attrs.meta).toEqual({ other: 1 });
    expect(view.dom.querySelector('.notes-sync-conflict-bar')).toBeNull();
    view.destroy();
  });

  it('removes the copy and leaves the other version', () => {
    const view = mount(paragraph('a', 'one'), paragraph('b', 'two', { [SYNC_CONFLICT_META_KEY]: true }));

    expect(removeSyncConflict(view, 'b')).toBe(true);

    expect(view.state.doc.childCount).toBe(1);
    expect(view.state.doc.child(0).textContent).toBe('one');
    view.destroy();
  });

  it('does not touch a block without the mark', () => {
    const view = mount(paragraph('a', 'one'));

    expect(removeSyncConflict(view, 'a')).toBe(false);
    expect(view.state.doc.childCount).toBe(1);
    view.destroy();
  });
});
