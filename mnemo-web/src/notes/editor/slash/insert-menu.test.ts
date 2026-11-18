// @vitest-environment jsdom

/**
 * The insert menu under the full editing plugin stack: it opens on a block, its
 * own search field narrows the same rows the slash menu has, and a pick puts the
 * block under the one it was opened on with the caret in it.
 */

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';

import { buildNoteEditState } from '../../edit/build-edit-state';
import { block, span } from '../mapper/fixtures';
import { undo } from '../history';
import { openInsertMenu } from './insert-menu';

const views: EditorView[] = [];
const anchor = { top: 100, bottom: 124, left: 40, right: 64 };

beforeAll(() => {
  (document as Document & { elementFromPoint: () => Element | null }).elementFromPoint = () => null;
  Element.prototype.scrollIntoView = function scrollIntoView(): void {
    // no layout to scroll
  };
});

afterEach(() => {
  while (views.length > 0) views.pop()!.destroy();
  document.body.replaceChildren();
});

function mount(): EditorView {
  const result = buildNoteEditState([
    block('Text', [span('first')]),
    block('Text', [span('second')]),
    block('Text', [span('third')]),
  ]);
  if (!result.ok) throw new Error(result.reason.message);
  const root = document.createElement('div');
  document.body.appendChild(root);
  const view = new EditorView(root, { state: result.state });
  views.push(view);
  return view;
}

function posOfBlock(view: EditorView, index: number): number {
  let pos = 0;
  for (let i = 0; i < index; i += 1) pos += view.state.doc.child(i).nodeSize;
  return pos;
}

function menu(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.notes-slash-menu:not([data-hidden])');
}

function field(): HTMLInputElement {
  const input = menu()?.querySelector<HTMLInputElement>('input');
  if (!input) throw new Error('no search field');
  return input;
}

function search(text: string): void {
  const input = field();
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function press(key: string, init: KeyboardEventInit = {}): void {
  field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
}

function rowKeys(): string[] {
  return [...(menu()?.querySelectorAll<HTMLElement>('.notes-slash-menu-row') ?? [])].map((row) => row.dataset.row ?? '');
}

function types(view: EditorView): string[] {
  const out: string[] = [];
  view.state.doc.forEach((node) => out.push(node.type.name));
  return out;
}

describe('opening', () => {
  it('opens with the slash rows and a search field that has focus', () => {
    const view = mount();
    expect(openInsertMenu(view, anchor, posOfBlock(view, 1))).toBe(true);
    expect(rowKeys()).toContain('Quote');
    expect(rowKeys()).toContain('Symbol');
    expect(document.activeElement).toBe(field());
  });

  it('narrows the rows by what is typed', () => {
    const view = mount();
    openInsertMenu(view, anchor, posOfBlock(view, 0));
    search('quo');
    expect(rowKeys()).toEqual(['Quote']);
  });

  it('shows the empty line when nothing matches', () => {
    const view = mount();
    openInsertMenu(view, anchor, posOfBlock(view, 0));
    search('zzzz');
    expect(rowKeys()).toEqual([]);
    expect(menu()?.querySelector('.notes-slash-menu-empty:not([data-hidden])')).not.toBeNull();
  });

  it('replaces a menu that is already open', () => {
    const view = mount();
    openInsertMenu(view, anchor, posOfBlock(view, 0));
    openInsertMenu(view, anchor, posOfBlock(view, 1));
    expect(document.querySelectorAll('.notes-slash-menu:not([data-hidden])')).toHaveLength(1);
  });
});

describe('picking', () => {
  it('inserts the block below the one it was opened on and puts the caret in it', () => {
    const view = mount();
    openInsertMenu(view, anchor, posOfBlock(view, 1));
    search('quote');
    press('Enter');
    expect(types(view)).toEqual(['paragraph', 'paragraph', 'quote', 'paragraph']);
    expect(view.state.doc.child(1).textContent).toBe('second');
    expect(view.state.doc.child(3).textContent).toBe('third');
    const caret = view.state.selection.$from;
    expect(caret.node(1).type.name).toBe('quote');
    expect(menu()).toBeNull();
  });

  it('works for the first and the last block', () => {
    const view = mount();
    openInsertMenu(view, anchor, posOfBlock(view, 0));
    search('Heading2');
    press('Tab');
    expect(types(view)).toEqual(['paragraph', 'heading', 'paragraph', 'paragraph']);

    openInsertMenu(view, anchor, posOfBlock(view, 3));
    search('BulletList');
    press('Enter');
    expect(types(view)).toHaveLength(5);
    expect(view.state.selection.$from.node(1).type.name).toBe(view.state.doc.child(4).type.name);
  });

  it('walks the list with the arrow keys', () => {
    const view = mount();
    openInsertMenu(view, anchor, posOfBlock(view, 0));
    const keys = rowKeys();
    press('ArrowDown');
    press('ArrowDown');
    expect(menu()?.querySelector<HTMLElement>('.is-selected')?.dataset.row).toBe(keys[2]);
    press('ArrowUp');
    expect(menu()?.querySelector<HTMLElement>('.is-selected')?.dataset.row).toBe(keys[1]);
    press('Enter');
    expect(view.state.doc.childCount).toBe(4);
  });

  it('is one undo step', () => {
    const view = mount();
    openInsertMenu(view, anchor, posOfBlock(view, 1));
    search('quote');
    press('Enter');
    undo(view.state, view.dispatch);
    expect(types(view)).toEqual(['paragraph', 'paragraph', 'paragraph']);
  });
});

describe('keys that are not for picking', () => {
  it('ignores Enter while an input method is composing', () => {
    const view = mount();
    openInsertMenu(view, anchor, posOfBlock(view, 0));
    press('Enter', { isComposing: true });
    press('Enter', { keyCode: 229 });
    expect(view.state.doc.childCount).toBe(3);
    expect(menu()).not.toBeNull();
  });

  it('does not pick on Shift+Tab', () => {
    const view = mount();
    openInsertMenu(view, anchor, posOfBlock(view, 0));
    press('Tab', { shiftKey: true });
    expect(view.state.doc.childCount).toBe(3);
  });
});

describe('leaving', () => {
  it('Escape closes it and puts the caret back where it was', () => {
    const view = mount();
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 3)));
    openInsertMenu(view, anchor, posOfBlock(view, 2));
    press('Escape');
    expect(menu()).toBeNull();
    expect(view.state.selection.from).toBe(3);
    expect(view.state.doc.childCount).toBe(3);
  });

  it('a press outside closes it without inserting', () => {
    const view = mount();
    openInsertMenu(view, anchor, posOfBlock(view, 0));
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(menu()).toBeNull();
    expect(view.state.doc.childCount).toBe(3);
  });

  it('leaves nothing behind when the editor goes away', () => {
    const view = mount();
    openInsertMenu(view, anchor, posOfBlock(view, 0));
    views.pop()!.destroy();
    expect(document.querySelector('.notes-slash-menu:not([data-hidden])')).toBeNull();
  });
});
