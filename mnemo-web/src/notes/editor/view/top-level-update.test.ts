// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Schema, type Node as PMNode } from 'prosemirror-model';
import { EditorState, Plugin, TextSelection } from 'prosemirror-state';
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import { installTopLevelUpdate } from './top-level-update';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'text*', toDOM: () => ['p', 0] },
    heading: { group: 'block', content: 'text*', toDOM: () => ['h2', 0] },
    rule: { group: 'block', toDOM: () => ['hr'] },
    text: {},
  },
});

function doc(count: number): PMNode {
  const children = [];
  for (let i = 0; i < count; i++) {
    if (i % 11 === 5) children.push(schema.nodes.rule.create());
    else children.push((i % 7 === 0 ? schema.nodes.heading : schema.nodes.paragraph).create(null, schema.text(`block ${i}`)));
  }
  return schema.nodes.doc.create(null, children);
}

// Marks a moving window of blocks, the way windowing does, plus an inline mark inside one block.
const decoKey = new Plugin<{ at: number }>({
  state: {
    init: () => ({ at: 0 }),
    apply: (tr, value) => (tr.getMeta('window') !== undefined ? { at: tr.getMeta('window') as number } : value),
  },
  props: {
    decorations(state) {
      const { at } = this.getState(state) ?? { at: 0 };
      const decos: Decoration[] = [];
      let index = 0;
      state.doc.forEach((node, offset) => {
        if (index >= at && index < at + 20) decos.push(Decoration.node(offset, offset + node.nodeSize, { class: 'live' }));
        if (index === at + 3 && node.content.size > 2) decos.push(Decoration.inline(offset + 1, offset + 3, { class: 'mark' }));
        index++;
      });
      return DecorationSet.create(state.doc, decos);
    },
  },
});

function render(state: EditorState): string {
  const host = document.createElement('div');
  const view = new EditorView(host, { state });
  const html = view.dom.innerHTML;
  view.destroy();
  return html;
}

describe('top-level update', () => {
  it('draws the same document as a fresh view after edits and decoration moves', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    let state = EditorState.create({ schema, doc: doc(400), plugins: [decoKey] });
    const view = new EditorView(host, { state });
    installTopLevelUpdate(view);

    let seed = 11;
    const rand = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let step = 0; step < 120; step++) {
      state = view.state;
      const index = rand(state.doc.childCount);
      let offset = 0;
      for (let i = 0; i < index; i++) offset += state.doc.child(i).nodeSize;
      const node = state.doc.child(index);
      const tr = state.tr;
      switch (rand(6)) {
        case 0:
          if (node.isTextblock) tr.insertText('x', offset + 1);
          break;
        case 1:
          if (node.isTextblock && node.content.size > 1) tr.delete(offset + 1, offset + 2);
          break;
        case 2:
          if (node.isTextblock) tr.setNodeMarkup(offset, node.type === schema.nodes.heading ? schema.nodes.paragraph : schema.nodes.heading);
          break;
        case 3:
          tr.setMeta('window', rand(state.doc.childCount));
          break;
        case 4:
          tr.insert(offset, schema.nodes.paragraph.create(null, schema.text('new')));
          break;
        default:
          if (state.doc.childCount > 300) tr.delete(offset, offset + node.nodeSize);
      }
      if (node.isTextblock) tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(offset + 1)));
      view.dispatch(tr);
      expect(view.dom.innerHTML).toBe(render(view.state));
    }
    view.destroy();
    host.remove();
  });
});
