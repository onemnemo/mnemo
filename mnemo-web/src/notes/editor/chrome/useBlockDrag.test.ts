// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';

import { editorSchema } from '../schema';
import { measure, resolveBlockDrop, type BlockDragHandle } from './useBlockDrag';

const { schema } = editorSchema();

function fakeView(count: number, top: number, blocks?: PMNode[]) {
  const { paragraph, line, doc } = schema.nodes;
  blocks ??= Array.from({ length: count }, () => paragraph.create({ sid: 'x' }, line.create()));
  const dom = document.createElement('div');
  for (let i = 0; i < count; i++) {
    const child = document.createElement('p');
    child.getBoundingClientRect = () => new DOMRect(100, top + i * 30, 600, 24);
    dom.appendChild(child);
  }
  dom.getBoundingClientRect = () => new DOMRect(100, top, 600, count * 30);
  return { dom, state: { doc: doc.create(null, blocks) } } as unknown as EditorView;
}

describe('measure', () => {
  afterEach(() => vi.restoreAllMocks());

  it('measures nothing when the pointer falls on the root and every block is off screen', () => {
    const view = fakeView(40, 5000);
    document.elementFromPoint = () => view.dom;
    expect(measure(view, 100)).toEqual({ rows: [], splitRows: [], listRows: [], left: 0, width: 0 });
  });

  it('measures the blocks near the viewport', () => {
    const view = fakeView(3, 100);
    document.elementFromPoint = () => view.dom.children[1];
    const measured = measure(view, 130);
    expect(measured.rows.map((r) => r.index)).toEqual([0, 1, 2]);
    expect(measured.splitRows.map((r) => r.pos)).toEqual([0, 4, 8]);
    expect(measured.width).toBe(600);
  });
});

describe('resolveBlockDrop with a nested block', () => {
  const { paragraph, line, bulletItem } = schema.nodes;
  const doc = [
    paragraph.create({ sid: 'a' }, line.create()),
    bulletItem.create({ sid: 'parent' }, [line.create(), bulletItem.create({ sid: 'child' }, line.create())]),
    paragraph.create({ sid: 'c' }, line.create()),
  ];
  // The child's grip sits at x=124, inside the 60 px left band of the 600 px wide rows at x=100.
  const PRESS_X = 124;

  function setup() {
    const view = fakeView(3, 100, doc);
    document.elementFromPoint = () => view.dom.children[2];
    let childPos = -1;
    view.state.doc.descendants((node, pos) => {
      if (node.attrs.sid === 'child') childPos = pos;
    });
    const handle: BlockDragHandle = { index: null, pos: childPos, sid: 'child', label: 'Bullet', preview: 'child', icon: 'notes/bullet-list', count: 1 };
    const lastRow = view.dom.children[2].getBoundingClientRect();
    return { view, handle, y: lastRow.top + 2 };
  }

  it('lands in a page gap on a straight vertical drag', () => {
    const { view, handle, y } = setup();
    const target = resolveBlockDrop(view, { x: PRESS_X, y }, handle, PRESS_X, { current: null });
    expect(target?.kind).toBe('gap');
  });

  it('splits once the pointer moves sideways into the band', () => {
    const { view, handle, y } = setup();
    const target = resolveBlockDrop(view, { x: PRESS_X + 30, y }, handle, PRESS_X, { current: null });
    expect(target?.kind).toBe('split');
  });
});

describe('resolveBlockDrop over a list', () => {
  const { line, bulletItem, paragraph } = schema.nodes;

  function setup() {
    const items = ['a', 'b', 'c'].map((sid) => bulletItem.create({ sid }, line.create()));
    const view = fakeView(3, 100, items);
    document.elementFromPoint = () => view.dom.children[1];
    const handle: BlockDragHandle = {
      index: 2,
      pos: items[0].nodeSize + items[1].nodeSize,
      sid: 'c',
      label: 'Bullet',
      preview: 'c',
      icon: 'notes/bullet-list',
      count: 1,
    };
    return { view, handle, items };
  }

  it('nests under the item above the gap once the pointer is right of its text', () => {
    const { view, handle, items } = setup();
    const target = resolveBlockDrop(view, { x: 140, y: 150 }, handle, 140, { current: null });
    expect(target).toMatchObject({ kind: 'list-nest', pos: items[0].nodeSize, sid: 'b' });
  });

  it('leaves the slot alone while the pointer stays at the text', () => {
    const { view, handle } = setup();
    expect(resolveBlockDrop(view, { x: 102, y: 150 }, handle, 102, { current: null })).toBeNull();
  });

  it('never nests a block that is not a list item', () => {
    const { handle, items } = setup();
    const plain = paragraph.create({ sid: 'p' }, line.create());
    const other = fakeView(3, 100, [...items.slice(0, 2), plain]);
    document.elementFromPoint = () => other.dom.children[1];
    const target = resolveBlockDrop(other, { x: 140, y: 150 }, { ...handle, sid: 'p' }, 140, { current: null });
    expect(target?.kind).not.toBe('list-nest');
  });
});
