// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import { buildNoteEditState } from '../../edit/build-edit-state';
import { block, span } from '../mapper/fixtures';
import type { Block } from '../../model/types';
import { mountEditor, type MountedEditor } from '../view/mount';

const mounted: MountedEditor[] = [];

afterEach(() => {
  for (const editor of mounted.splice(0)) {
    const host = editor.view.dom.parentElement;
    editor.destroy();
    host?.remove();
  }
});

function split(left: string, right: string): Block {
  const lane = (text: string) => block('ColumnGroup', [span('')], { kind: 'empty' }, { children: [block('Text', [span(text)])] });
  return block('TwoColumn', [span('')], { kind: 'twoColumn', splitRatio: 0.5 }, { children: [lane(left), lane(right)] });
}

function mount(blocks: Block[]) {
  const built = buildNoteEditState(blocks);
  if (!built.ok) throw new Error('fixture did not build');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const editor = mountEditor({ mount: host, state: built.state, registry: built.registry });
  mounted.push(editor);
  return editor.view;
}

function splitters(view: MountedEditor['view']): HTMLElement[] {
  return [...view.dom.querySelectorAll<HTMLElement>('.notes-column-splitter')];
}

describe('the column splitter widget', () => {
  it('keeps its element when text is typed above the split', () => {
    const view = mount([block('Text', [span('top')]), split('L', 'R'), split('A', 'B')]);
    const before = splitters(view);

    for (let i = 0; i < 5; i++) view.dispatch(view.state.tr.insertText('x', 2));

    const after = splitters(view);
    expect(after).toHaveLength(2);
    expect(after[0]).toBe(before[0]);
    expect(after[1]).toBe(before[1]);
    for (const el of after) {
      expect(el.previousElementSibling?.matches('[data-column]')).toBe(true);
      expect(el.nextElementSibling?.matches('[data-column]')).toBe(true);
    }
  });

  it('commits a drag to its own split after the document moved under it', () => {
    const view = mount([block('Text', [span('top')]), split('L', 'R')]);
    const [splitter] = splitters(view);
    const container = splitter.closest<HTMLElement>('[data-two-column]')!;
    container.getBoundingClientRect = () => ({ left: 0, width: 200, top: 0, height: 10, right: 200, bottom: 10, x: 0, y: 0, toJSON: () => ({}) });

    splitter.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 100 }));
    view.dispatch(view.state.tr.insertText('typed ', 2));
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 60 }));

    const twoColumn = view.state.doc.child(1);
    expect(twoColumn.type.name).toBe('twoColumn');
    expect(Number(twoColumn.attrs.splitRatio)).toBeCloseTo(0.3);
    expect(splitters(view)[0]).toBe(splitter);
  });

  it('is a focusable separator that the keys move one undo step at a time', () => {
    const view = mount([split('L', 'R')]);
    const [splitter] = splitters(view);
    expect(splitter.getAttribute('role')).toBe('separator');
    expect(splitter.hasAttribute('aria-hidden')).toBe(false);

    splitter.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(Number(view.state.doc.child(0).attrs.splitRatio)).toBeCloseTo(0.55);
    expect(splitter.getAttribute('aria-valuenow')).toBe('55');

    splitter.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }));
    expect(Number(view.state.doc.child(0).attrs.splitRatio)).toBeCloseTo(0.54);
  });

  it('resets to an even split on double-click', () => {
    const view = mount([split('L', 'R')]);
    const [splitter] = splitters(view);
    splitter.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    splitter.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(Number(view.state.doc.child(0).attrs.splitRatio)).toBe(0.5);
  });

  it('puts the split back when Escape ends a drag', () => {
    const view = mount([split('L', 'R')]);
    const [splitter] = splitters(view);
    const container = splitter.closest<HTMLElement>('[data-two-column]')!;
    container.getBoundingClientRect = () => ({ left: 0, width: 200, top: 0, height: 10, right: 200, bottom: 10, x: 0, y: 0, toJSON: () => ({}) });

    splitter.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 100 }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 40 }));
    expect(container.style.getPropertyValue('--notes-split')).toBe('0.2');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 40 }));

    expect(Number(view.state.doc.child(0).attrs.splitRatio)).toBe(0.5);
    expect(container.style.getPropertyValue('--notes-split')).toBe('0.5');
  });

  it('stops native text selection for the length of a drag and lets it back after', () => {
    const view = mount([split('L', 'R')]);
    const [splitter] = splitters(view);
    const container = splitter.closest<HTMLElement>('[data-two-column]')!;
    container.getBoundingClientRect = () => ({ left: 0, width: 200, top: 0, height: 10, right: 200, bottom: 10, x: 0, y: 0, toJSON: () => ({}) });

    splitter.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 100 }));
    expect(document.body.classList.contains('app-dragging')).toBe(true);
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 100 }));
    expect(document.body.classList.contains('app-dragging')).toBe(false);

    splitter.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 100 }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.body.classList.contains('app-dragging')).toBe(false);
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 100 }));
  });

  it('clears a range selected across the lanes when a drag starts', () => {
    const view = mount([split('L', 'R')]);
    const [splitter] = splitters(view);
    const container = splitter.closest<HTMLElement>('[data-two-column]')!;
    const cells = container.querySelectorAll('[data-column]');
    const range = document.createRange();
    range.setStart(cells[0], 0);
    range.setEnd(cells[1], cells[1].childNodes.length);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    expect(selection?.isCollapsed).toBe(false);

    splitter.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 100 }));
    expect(window.getSelection()?.isCollapsed).toBe(true);
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 100 }));
  });

  it('never takes focus from the lane being typed in, so Enter there shows no ring', () => {
    const view = mount([split('L', 'R')]);
    const [splitter] = splitters(view);
    view.focus();
    splitter.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 100 }));
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 100 }));
    expect(document.activeElement).not.toBe(splitter);
    view.dispatch(view.state.tr.insertText("x", 3));
    expect(document.activeElement).not.toBe(splitter);
    expect(splitters(view)[0].classList.contains('is-dragging')).toBe(false);
  });

  it.each([
    ['pointercancel', () => window.dispatchEvent(new PointerEvent('pointercancel'))],
    ['window blur', () => window.dispatchEvent(new Event('blur'))],
    ['lostpointercapture', (el: HTMLElement) => el.dispatchEvent(new Event('lostpointercapture'))],
  ])('ends a drag and puts the split back on %s', (_name, end) => {
    const view = mount([split('L', 'R')]);
    const [splitter] = splitters(view);
    const container = splitter.closest<HTMLElement>('[data-two-column]')!;
    container.getBoundingClientRect = () => ({ left: 0, width: 200, top: 0, height: 10, right: 200, bottom: 10, x: 0, y: 0, toJSON: () => ({}) });
    splitter.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 100 }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 40 }));
    expect(splitter.classList.contains('is-dragging')).toBe(true);
    end(splitter);
    expect(splitter.classList.contains('is-dragging')).toBe(false);
    expect(container.hasAttribute('data-resizing')).toBe(false);
    expect(container.style.getPropertyValue('--notes-split')).toBe('0.5');
    expect(document.body.classList.contains('app-dragging')).toBe(false);
  });

  it('does not undo a committed drag when the capture is released after it', () => {
    const view = mount([split('L', 'R')]);
    const [splitter] = splitters(view);
    const container = splitter.closest<HTMLElement>('[data-two-column]')!;
    container.getBoundingClientRect = () => ({ left: 0, width: 200, top: 0, height: 10, right: 200, bottom: 10, x: 0, y: 0, toJSON: () => ({}) });
    splitter.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 100 }));
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 60 }));
    splitter.dispatchEvent(new Event('lostpointercapture'));
    expect(Number(view.state.doc.child(0).attrs.splitRatio)).toBeCloseTo(0.3);
  });

  it('leaves a stored split outside the clamp alone against a key that would pull it in', () => {
    const view = mount([block('TwoColumn', [span('')], { kind: 'twoColumn', splitRatio: 0.1 }, { children: [
      block('ColumnGroup', [span('')], { kind: 'empty' }, { children: [block('Text', [span('L')])] }),
      block('ColumnGroup', [span('')], { kind: 'empty' }, { children: [block('Text', [span('R')])] }),
    ] })]);
    const [splitter] = splitters(view);
    splitter.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(Number(view.state.doc.child(0).attrs.splitRatio)).toBe(0.1);
    splitter.dispatchEvent(new Event('focus'));
    expect(splitter.getAttribute('aria-valuenow')).toBe('10');
    splitter.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(Number(view.state.doc.child(0).attrs.splitRatio)).toBe(0.2);
  });
});
