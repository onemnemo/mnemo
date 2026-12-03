// @vitest-environment jsdom

import { Schema } from 'prosemirror-model';
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { expect, it } from 'vitest';

import { docViewOf } from './view-desc';

const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: { content: 'text*', toDOM: () => ['p', 0] },
    text: {},
  },
});

// These fields are not part of ProseMirror's public API and an update can remove them.
it('finds the drawn blocks and the methods the editor replaces', () => {
  const paragraphs = ['one', 'two'].map((text) => schema.nodes.paragraph.create(null, schema.text(text)));
  const view = new EditorView(document.createElement('div'), {
    state: EditorState.create({ doc: schema.nodes.doc.create(null, paragraphs) }),
  });
  const top = docViewOf(view)!;

  expect(top.parent).toBeUndefined();
  expect(top.node).toBe(view.state.doc);
  expect(top.children.map((child) => child.dom)).toEqual([...view.dom.children]);
  expect(top.children.map((child) => child.node)).toEqual(paragraphs);
  for (const method of ['update', 'updateChildren', 'posBeforeChild', 'markDirty', 'markParentsDirty', 'destroy'] as const) {
    expect(top[method], method).toBeTypeOf('function');
  }
  expect(top).toMatchObject({ dirty: 0, contentDOM: view.dom });
  expect(top.children[0]).toMatchObject({ size: 5, border: 1, contentLost: false, outerDeco: [] });

  view.destroy();
  expect(docViewOf(view)).toBeNull();
});
