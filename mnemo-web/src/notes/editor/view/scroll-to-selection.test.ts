// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Schema } from 'prosemirror-model';
import { EditorState, NodeSelection, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';

import { createScrollToSelection } from './scroll-to-selection';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'text*', toDOM: () => ['p', 0] },
    rule: { group: 'block', toDOM: () => ['hr'] },
    text: {},
  },
});

function size(el: Element, sizes: Partial<Record<'clientWidth' | 'clientHeight' | 'scrollWidth' | 'scrollHeight' | 'offsetWidth' | 'offsetHeight', number>>): void {
  for (const [key, value] of Object.entries(sizes)) Object.defineProperty(el, key, { configurable: true, value });
}

function box(el: Element, top: number, left: number, height: number, width: number): void {
  el.getBoundingClientRect = () => ({ top, left, bottom: top + height, right: left + width, width, height, x: left, y: top, toJSON: () => ({}) });
}

describe('createScrollToSelection', () => {
  let scroller: HTMLElement;
  let view: EditorView;
  let caret = { top: 100, bottom: 120, left: 50, right: 51 };

  beforeEach(() => {
    size(document.documentElement, { clientWidth: 1000, clientHeight: 800 });
    scroller = document.createElement('div');
    scroller.style.overflowY = 'auto';
    box(scroller, 40, 0, 700, 900);
    size(scroller, { clientWidth: 890, clientHeight: 700, offsetWidth: 900, offsetHeight: 700 });
    document.body.appendChild(scroller);
    const mount = document.createElement('div');
    scroller.appendChild(mount);
    const doc = schema.nodes.doc.create(null, [
      schema.nodes.paragraph.create(null, schema.text('first block')),
      schema.nodes.rule.create(),
      schema.nodes.paragraph.create(null, schema.text('second block')),
    ]);
    view = new EditorView(mount, { state: EditorState.create({ doc, selection: TextSelection.create(doc, 3) }) });
    view.coordsAtPos = () => caret;
    caret = { top: 100, bottom: 120, left: 50, right: 51 };
  });

  afterEach(() => {
    view.destroy();
    scroller.remove();
  });

  it('handles the request when the caret is inside the scroller and the window', () => {
    expect(createScrollToSelection()(view)).toBe(true);
  });

  it('leaves the request to the default walk when the caret is below the scroller', () => {
    caret = { top: 730, bottom: 750, left: 50, right: 51 };
    expect(createScrollToSelection()(view)).toBe(false);
  });

  it('leaves the request to the default walk when the caret is above the scroller', () => {
    caret = { top: 20, bottom: 38, left: 50, right: 51 };
    expect(createScrollToSelection()(view)).toBe(false);
  });

  it('leaves the request to the default walk when the caret is outside the window', () => {
    size(document.documentElement, { clientWidth: 1000, clientHeight: 110 });
    expect(createScrollToSelection()(view)).toBe(false);
  });

  it('leaves a node selection to the default walk', () => {
    view.updateState(view.state.apply(view.state.tr.setSelection(NodeSelection.create(view.state.doc, 13))));
    expect(createScrollToSelection()(view)).toBe(false);
  });

  it('leaves the request to the default walk when a block around the caret scrolls on its own', () => {
    size(view.dom.firstChild as Element, { clientWidth: 300, scrollWidth: 600 });
    expect(createScrollToSelection()(view)).toBe(false);
  });

  it('leaves the request to the default walk when the editor has no scrolling ancestor', () => {
    scroller.style.overflowY = 'visible';
    expect(createScrollToSelection()(view)).toBe(false);
  });

  it('leaves the request to the default walk when the caret is past a side of the scroller', () => {
    const scroll = createScrollToSelection();
    caret = { top: 100, bottom: 120, left: 895, right: 896 };
    expect(scroll(view)).toBe(false);
    caret = { top: 100, bottom: 120, left: -2, right: -1 };
    expect(scroll(view)).toBe(false);
  });

  it('leaves a scaled scroller to the default walk', () => {
    size(scroller, { offsetHeight: 350 });
    expect(createScrollToSelection()(view)).toBe(false);
  });

  it('finds the scroller again when the editor moves under another one', () => {
    const scroll = createScrollToSelection();
    expect(scroll(view)).toBe(true);

    const other = document.createElement('div');
    other.style.overflowY = 'auto';
    box(other, 40, 0, 40, 900);
    size(other, { clientWidth: 890, clientHeight: 40, offsetWidth: 900, offsetHeight: 40 });
    const holder = document.createElement('div');
    other.appendChild(holder);
    document.body.appendChild(other);
    holder.appendChild(view.dom);

    expect(scroll(view)).toBe(false);
    other.remove();
  });
});
