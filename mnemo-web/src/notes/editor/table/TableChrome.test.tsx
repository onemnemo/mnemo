// @vitest-environment jsdom

import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { EditorView } from 'prosemirror-view';
import { undoDepth } from 'prosemirror-history';
import { TextSelection } from 'prosemirror-state';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DRAGGING_CLASS } from '@/lib/dnd/drag-select';
import { buildNoteEditState } from '../../edit/build-edit-state';
import type { Block } from '../../model/types';
import { plainSpan } from '../../model/spans';
import { resolveServices, toNodeViews } from '../view/nodeviews';
import { NodeViewPortals } from '../view/NodeViewPortal';
import { createPortalRegistry, type PortalRegistry } from '../view/portal-registry';
import { TABLE_MIN_COL_W, cellAtPos, cellCaretPos, tableRows } from './model';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has no layout so the cell size is stubbed.
const CELL_W = 160;
const CELL_H = 40;

function stubLayout(): () => void {
  const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
  const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  const cellOnly = (value: number) => ({
    configurable: true,
    get(this: HTMLElement): number {
      return this.hasAttribute('data-table-cell') ? value : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', cellOnly(CELL_W));
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', cellOnly(CELL_H));
  return () => {
    if (width) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', width);
    if (height) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', height);
  };
}

function block(type: Block['type'], text: string, extra: Partial<Block> = {}): Block {
  return {
    id: `${type}-${text}`,
    sid: '',
    type,
    spans: [plainSpan(text)],
    payload: { kind: 'empty' },
    meta: {},
    order: 0,
    children: null,
    ...extra,
  };
}

const tableBlock = (): Block =>
  block('Table', '', {
    payload: {
      kind: 'table',
      columnWidths: [CELL_W, CELL_W],
      headerRows: [],
      headerColumns: [],
      fullWidth: false,
    },
    children: [0, 1].map((r) =>
      block('TableRow', '', {
        id: `row-${r}`,
        children: [0, 1].map((c) =>
          block('TableCell', `${r}:${c}`, {
            id: `cell-${r}-${c}`,
            payload: { kind: 'tableCell', fill: '' },
          }),
        ),
      }),
    ),
  });

interface Harness {
  view: EditorView;
  root: Root;
  registry: PortalRegistry;
  mount: HTMLElement;
  host: HTMLElement;
  restore: () => void;
}

let harness: Harness | null = null;

function open(): Harness {
  const restore = stubLayout();
  const state = buildNoteEditState([tableBlock()]);
  if (!state.ok) throw new Error('the fixture must load');

  const registry = createPortalRegistry();
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  const view = new EditorView(mount, {
    state: state.state,
    nodeViews: toNodeViews(state.registry, resolveServices({ portals: registry })),
    editable: () => true,
  });

  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(<StrictMode><NodeViewPortals registry={registry} /></StrictMode>));

  harness = { view, root, registry, mount, host, restore };
  return harness;
}

function scrollBox(): HTMLElement {
  const element = document.querySelector<HTMLElement>('.notes-table-scroll');
  if (!element) throw new Error('the table did not render its scroll box');
  return element;
}

// The view appends the column handle first.
function slots(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('.notes-table-handle-slot'));
}

function rails(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('.notes-table-rail'));
}

function movePointer(x: number, y: number): void {
  act(() => {
    scrollBox().dispatchEvent(
      new PointerEvent('pointermove', { bubbles: true, clientX: x, clientY: y, pointerId: 1, isPrimary: true }),
    );
  });
}

afterEach(() => {
  if (!harness) return;
  const { view, root, mount, host, restore } = harness;
  act(() => root.unmount());
  view.destroy();
  mount.remove();
  host.remove();
  restore();
  harness = null;
});

beforeEach(() => {
  open();
});

describe('the table chrome', () => {
  it('mounts inside the frame, where the overlays can be positioned against it', () => {
    const frame = document.querySelector('.notes-table-frame')!;
    const chrome = document.querySelector('.notes-table-chrome')!;
    expect(chrome.parentElement).toBe(frame);
  });

  it('offers the row handle while the pointer is out in the left margin', () => {
    movePointer(-11, 20);
    const [, row] = slots();
    expect(row.hasAttribute('data-shown')).toBe(true);
  });

  it('offers the column handle while the pointer is out above the first row', () => {
    movePointer(40, -11);
    const [col] = slots();
    expect(col.hasAttribute('data-shown')).toBe(true);
  });

  it('offers the add-row rail below the last row and keeps it while travelling to it', () => {
    const bottom = 2 * CELL_H;
    movePointer(40, bottom - 5);
    const railBefore = rails().find((rail) => rail.style.height === '14px')!;
    expect(railBefore.hasAttribute('data-shown')).toBe(true);
    movePointer(40, bottom + 10);
    expect(rails().find((rail) => rail.style.height === '14px')!.hasAttribute('data-shown')).toBe(true);
  });

  it('offers the add-column rail beside the last column', () => {
    movePointer(2 * CELL_W + 8, 20);
    expect(rails().find((rail) => rail.style.width === '14px')!.hasAttribute('data-shown')).toBe(true);
  });

  it('takes the chrome away once the pointer leaves the padded box entirely', () => {
    movePointer(40, 20);
    expect(slots()[0].hasAttribute('data-shown')).toBe(true);
    act(() => {
      scrollBox().dispatchEvent(new PointerEvent('pointerleave', { bubbles: false, pointerId: 1, isPrimary: true }));
    });
    for (const slot of slots()) expect(slot.hasAttribute('data-shown')).toBe(false);
  });

  it('draws a resize strip per column boundary', () => {
    movePointer(40, 20);
    expect(document.querySelectorAll('.notes-table-resize')).toHaveLength(2);
  });

  it('names each resize strip and widens its column from the keyboard in one undo step', () => {
    const strip = document.querySelectorAll<HTMLElement>('.notes-table-resize')[0];
    expect(strip.getAttribute('role')).toBe('separator');
    expect(strip.getAttribute('aria-label')).toContain('TableColumnWidth');
    expect(strip.getAttribute('aria-valuenow')).toBe(String(CELL_W));
    expect(strip.tabIndex).toBe(0);

    const widthOf = () => harness!.view.state.doc.firstChild!.attrs.columnWidths[0];
    // The caret stays in a cell while the strip has focus, as it does in the app.
    const { view } = harness!;
    const at = cellCaretPos(view.state.doc.firstChild!, 0, 0, 0, 'end')!;
    act(() => {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
    });
    act(() => {
      strip.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowRight' }));
    });
    expect(widthOf()).toBe(CELL_W + 16);
    expect(undoDepth(harness!.view.state)).toBe(1);

    act(() => {
      strip.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Home' }));
    });
    expect(widthOf()).toBe(TABLE_MIN_COL_W);
  });

  it('marks a resize strip live only when its boundary is being reached for', () => {
    const strips = () => Array.from(document.querySelectorAll<HTMLElement>('.notes-table-resize'));
    movePointer(40, 20);
    expect(strips().map((strip) => strip.hasAttribute('data-live'))).toEqual([true, false]);

    movePointer(CELL_W + 40, 20);
    expect(strips().map((strip) => strip.hasAttribute('data-live'))).toEqual([true, true]);

    act(() => {
      scrollBox().dispatchEvent(new PointerEvent('pointerleave', { bubbles: false, pointerId: 1, isPrimary: true }));
    });
    expect(strips().map((strip) => strip.hasAttribute('data-live'))).toEqual([false, false]);
  });

  it('holds the handle on its column while the handle menu is open', () => {
    movePointer(40, -11);
    const handle = slots()[0].querySelector<HTMLElement>('.notes-table-handle')!;
    act(() => {
      handle.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, buttons: 1, pointerId: 1, isPrimary: true }),
      );
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, isPrimary: true }));
    });
    expect(document.querySelector('[role="menu"]')).not.toBeNull();

    movePointer(CELL_W + 40, 20);
    expect(slots()[0].style.left).toBe('0px');

    act(() => {
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.querySelector('[role="menu"]')).toBeNull();
    movePointer(CELL_W + 40, 20);
    expect(slots()[0].style.left).toBe(`${CELL_W}px`);
  });

  it('holds the handle on its row while the handle menu is open', () => {
    movePointer(-11, 20);
    const handle = slots()[1].querySelector<HTMLElement>('.notes-table-handle')!;
    act(() => {
      handle.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, buttons: 1, pointerId: 1, isPrimary: true }),
      );
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, isPrimary: true }));
    });
    expect(document.querySelector('[role="menu"]')).not.toBeNull();

    movePointer(40, CELL_H + 20);
    expect(slots()[1].style.top).toBe('0px');
  });
});

describe('the table keymap', () => {
  function caretCellIndex(): { row: number; col: number } | null {
    const { view } = harness!;
    const table = view.state.doc.firstChild!;
    return cellAtPos(table, 0, view.state.selection.from);
  }

  function putCaret(row: number, col: number, edge: 'start' | 'end' = 'start'): void {
    const { view } = harness!;
    const at = cellCaretPos(view.state.doc.firstChild!, 0, row, col, edge)!;
    act(() => {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
    });
  }

  function outlinedCell(): { row: number; col: number } | null {
    const band = document.querySelector<HTMLElement>('.notes-table-band');
    if (!band) return null;
    return {
      row: Math.round(parseFloat(band.style.top) / CELL_H),
      col: Math.round(parseFloat(band.style.left) / CELL_W),
    };
  }

  function press(key: string, init: KeyboardEventInit = {}): boolean {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, ...init });
    act(() => {
      harness!.view.dom.dispatchEvent(event);
    });
    return event.defaultPrevented;
  }

  it('moves the caret down a column, not along the row', () => {
    putCaret(0, 1);
    expect(press('ArrowDown')).toBe(true);
    expect(caretCellIndex()).toEqual({ row: 1, col: 1 });
  });

  it('moves the caret up a column, not along the row', () => {
    putCaret(1, 1);
    expect(press('ArrowUp')).toBe(true);
    expect(caretCellIndex()).toEqual({ row: 0, col: 1 });
  });

  it('leaves a shift arrow inside the cell text to ProseMirror', () => {
    putCaret(0, 1);
    expect(press('ArrowRight', { shiftKey: true })).toBe(false);
    expect(caretCellIndex()).toEqual({ row: 0, col: 1 });
  });

  it('extends a range of cells with a shift arrow from the edge of the cell text', () => {
    putCaret(0, 0, 'end');
    expect(press('ArrowRight', { shiftKey: true })).toBe(true);
    expect(press('ArrowDown', { shiftKey: true })).toBe(true);
    const band = document.querySelector<HTMLElement>('.notes-table-band')!;
    expect(band.style.width).toBe(`${2 * CELL_W}px`);
    expect(band.style.height).toBe(`${2 * CELL_H}px`);
    expect(caretCellIndex()).toEqual({ row: 0, col: 0 });
  });

  it('shrinks the range back with the opposite arrow and stops at the table edge', () => {
    putCaret(0, 0, 'end');
    press('ArrowRight', { shiftKey: true });
    press('ArrowRight', { shiftKey: true });
    press('ArrowRight', { shiftKey: true });
    expect(document.querySelector<HTMLElement>('.notes-table-band')!.style.width).toBe(`${2 * CELL_W}px`);
    press('ArrowLeft', { shiftKey: true });
    expect(document.querySelector<HTMLElement>('.notes-table-band')!.style.width).toBe(`${CELL_W}px`);
  });

  it('leaves the arrows alone at the leading edge, so the caret can get out of the table', () => {
    putCaret(0, 0);
    expect(press('ArrowUp')).toBe(false);
    expect(press('ArrowLeft')).toBe(false);
  });

  it('gets the caret out past the last cell, where the note ends with the table', () => {
    putCaret(1, 1, 'end');
    expect(press('ArrowRight')).toBe(true);
    expect(harness!.view.state.doc.childCount).toBe(2);
    expect(harness!.view.state.doc.child(1).type.name).toBe('paragraph');
  });

  it('moves the caret and the outline along the row on the right arrow', () => {
    putCaret(0, 0, 'end');
    expect(press('ArrowRight')).toBe(true);
    expect(caretCellIndex()).toEqual({ row: 0, col: 1 });
    expect(outlinedCell()).toEqual({ row: 0, col: 1 });
  });

  it('moves the caret and the outline back along the row on the left arrow', () => {
    putCaret(0, 1);
    expect(press('ArrowLeft')).toBe(true);
    expect(caretCellIndex()).toEqual({ row: 0, col: 0 });
    expect(outlinedCell()).toEqual({ row: 0, col: 0 });
  });

  it('places the caret on the far side of the cell it entered', () => {
    putCaret(1, 1);
    press('ArrowLeft');
    const { view } = harness!;
    const cell = cellCaretPos(view.state.doc.firstChild!, 0, 1, 0, 'end');
    expect(view.state.selection.from).toBe(cell);
  });

  it('wraps the sideways arrows onto the next row and the previous one', () => {
    putCaret(0, 1, 'end');
    expect(press('ArrowRight')).toBe(true);
    expect(caretCellIndex()).toEqual({ row: 1, col: 0 });
    expect(press('ArrowLeft')).toBe(true);
    expect(caretCellIndex()).toEqual({ row: 0, col: 1 });
  });

  it('gives up its keys, and its paint, once the caret is in another block', () => {
    const { view } = harness!;
    const rowHandle = slots()[1].querySelector<HTMLElement>('.notes-table-handle')!;
    act(() => {
      rowHandle.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, buttons: 1, pointerId: 1, isPrimary: true }),
      );
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, isPrimary: true }));
    });
    expect(outlinedCell()).not.toBeNull();

    const before = view.state.doc.toString();
    act(() => {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 0)));
    });
    expect(press('Backspace')).toBe(false);
    expect(view.state.doc.toString()).toBe(before);
    expect(outlinedCell()).toBeNull();
  });

  it('clears the selected row on Backspace', () => {
    const { view } = harness!;
    act(() => {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 0)));
    });
    const rowHandle = slots()[1].querySelector<HTMLElement>('.notes-table-handle')!;
    act(() => {
      rowHandle.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, buttons: 1, pointerId: 1, isPrimary: true }),
      );
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, isPrimary: true }));
    });
    expect(press('Backspace')).toBe(true);
    expect(view.state.doc.textBetween(0, view.state.doc.content.size, ' ')).not.toContain('0:0');
    expect(view.state.doc.textBetween(0, view.state.doc.content.size, ' ')).toContain('1:0');
  });

  function selectRowViaGrip(): void {
    const rowHandle = slots()[1].querySelector<HTMLElement>('.notes-table-handle')!;
    act(() => {
      rowHandle.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, buttons: 1, pointerId: 1, isPrimary: true }),
      );
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, isPrimary: true }));
    });
  }

  it('keeps its selection when a press lands outside the editor, the way a menu does', () => {
    selectRowViaGrip();
    expect(outlinedCell()).not.toBeNull();
    act(() => {
      document.body.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, isPrimary: true }),
      );
    });
    expect(outlinedCell()).not.toBeNull();
  });

  it('drops its selection when a press lands elsewhere in the document', () => {
    selectRowViaGrip();
    expect(outlinedCell()).not.toBeNull();
    act(() => {
      harness!.view.dom.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, isPrimary: true }),
      );
    });
    expect(outlinedCell()).toBeNull();
  });

  it('walks the cells on Tab and back on Shift+Tab', () => {
    putCaret(0, 0);
    expect(press('Tab')).toBe(true);
    expect(caretCellIndex()).toEqual({ row: 0, col: 1 });
    expect(press('Tab', { shiftKey: true })).toBe(true);
    expect(caretCellIndex()).toEqual({ row: 0, col: 0 });
  });

  it('wraps Tab onto the next row', () => {
    putCaret(0, 1);
    expect(press('Tab')).toBe(true);
    expect(caretCellIndex()).toEqual({ row: 1, col: 0 });
  });

  it('ignores keys belonging to another editor', () => {
    putCaret(0, 0);
    const elsewhere = document.createElement('div');
    document.body.appendChild(elsewhere);
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Tab' });
    act(() => {
      elsewhere.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(false);
    expect(caretCellIndex()).toEqual({ row: 0, col: 0 });
    elsewhere.remove();
  });
});

describe('the context-menu key', () => {
  function pressMenuKey(row: number, col: number, target?: Element): void {
    const { view } = harness!;
    const table = view.state.doc.firstChild!;
    const at = cellCaretPos(table, 0, row, col)!;
    act(() => {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
    });
    act(() => {
      (target ?? view.dom).dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 0, clientY: 0 }),
      );
    });
  }

  it('selects the cell with the caret and anchors the menu under it', () => {
    pressMenuKey(1, 1);
    const band = document.querySelector<HTMLElement>('.notes-table-band');
    expect(band).not.toBeNull();
    expect(band!.style.left).toBe(`${CELL_W}px`);
    expect(band!.style.top).toBe(`${CELL_H}px`);
  });

  it('leaves a right press on a spelling mark to the editor menu', () => {
    const scroll = document.querySelector<HTMLElement>('.notes-table-scroll')!;
    const mark = document.createElement('span');
    mark.className = 'proof-mark';
    scroll.appendChild(mark);
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 });
    act(() => {
      mark.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(false);
    expect(document.querySelector('.notes-table-band')).toBeNull();
    mark.remove();
  });

  it('leaves the key to the editor menu when the caret is in a spelling mark', () => {
    const { view } = harness!;
    const table = view.state.doc.firstChild!;
    const at = cellCaretPos(table, 0, 0, 0)!;
    act(() => {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
    });
    const mark = document.createElement('span');
    mark.className = 'proof-mark';
    mark.textContent = 'wrold';
    view.dom.appendChild(mark);
    const range = document.createRange();
    range.setStart(mark.firstChild!, 2);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);

    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    act(() => {
      view.dom.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(false);
    expect(document.querySelector('.notes-table-band')).toBeNull();
    mark.remove();
  });

  it('ignores the key when it belongs to something outside this table', () => {
    const elsewhere = document.createElement('div');
    document.body.appendChild(elsewhere);
    pressMenuKey(0, 0, elsewhere);
    expect(document.querySelector('.notes-table-band')).toBeNull();
    elsewhere.remove();
  });
});

// The guard is a body class because WebKitGTK drops an inline userSelect set from script.
describe('the cell range drag', () => {
  function cells(): HTMLElement[] {
    return Array.from(document.querySelectorAll<HTMLElement>('[data-table-cell]'));
  }

  // jsdom has no elementFromPoint so the test installs one.
  function dragBetween(from: HTMLElement, to: HTMLElement): void {
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: () => to,
    });
    act(() => {
      from.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, buttons: 1, pointerId: 1, isPrimary: true }),
      );
      window.dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, buttons: 1, pointerId: 1, isPrimary: true }),
      );
    });
  }

  afterEach(() => {
    Reflect.deleteProperty(document, 'elementFromPoint');
    document.body.classList.remove(DRAGGING_CLASS);
  });

  it('guards the selection once the drag leaves the cell it started in', () => {
    const all = cells();
    dragBetween(all[0], all[all.length - 1]);

    expect(document.body.classList.contains(DRAGGING_CLASS)).toBe(true);
  });

  it('leaves the selection alone while the drag stays in one cell', () => {
    const all = cells();
    dragBetween(all[0], all[0]);

    expect(document.body.classList.contains(DRAGGING_CLASS)).toBe(false);
  });

  it.each(['pointerup', 'pointercancel'] as const)('drops the guard on %s', (ending) => {
    const all = cells();
    dragBetween(all[0], all[all.length - 1]);
    expect(document.body.classList.contains(DRAGGING_CLASS)).toBe(true);

    act(() => {
      window.dispatchEvent(new PointerEvent(ending, { bubbles: true, pointerId: 1, isPrimary: true }));
    });

    expect(document.body.classList.contains(DRAGGING_CLASS)).toBe(false);
  });

  it('drops the guard when the table goes away mid-drag', () => {
    const all = cells();
    dragBetween(all[0], all[all.length - 1]);
    expect(document.body.classList.contains(DRAGGING_CLASS)).toBe(true);

    act(() => harness!.root.unmount());

    expect(document.body.classList.contains(DRAGGING_CLASS)).toBe(false);
  });
});

describe('abandoning a table drag', () => {
  function table() {
    return harness!.view.state.doc.firstChild!;
  }

  function rowCount(): number {
    return tableRows(table()).length;
  }

  function press(target: Element, x: number, y: number): void {
    act(() => {
      target.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          button: 0,
          clientX: x,
          clientY: y,
          pointerId: 1,
          isPrimary: true,
        }),
      );
    });
  }

  function dragTo(x: number, y: number): void {
    act(() => {
      window.dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, clientX: x, clientY: y, pointerId: 1, isPrimary: true }),
      );
    });
  }

  function escape(): void {
    act(() => {
      harness!.view.dom.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape' }),
      );
    });
  }

  function cancelPointer(): void {
    act(() => {
      window.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 1, isPrimary: true }));
    });
  }

  function rowRail(): HTMLElement {
    const rail = rails().find((candidate) => candidate.style.height === '14px');
    if (!rail) throw new Error('the row rail did not render');
    return rail;
  }

  it.each([
    ['Escape', escape],
    ['a lost pointer', cancelPointer],
  ] as const)('takes the rail row back off the table on %s', (_ending, end) => {
    expect(rowCount()).toBe(2);
    press(rowRail(), 40, 2 * CELL_H);
    expect(rowCount()).toBe(3);

    end();

    expect(rowCount()).toBe(2);
    dragTo(40, 2 * CELL_H + 200);
    expect(rowCount()).toBe(2);
  });

  it('keeps the column at the width it had when a resize is abandoned', () => {
    movePointer(40, 20);
    const strip = document.querySelectorAll<HTMLElement>('.notes-table-resize')[0];
    press(strip, CELL_W, 20);
    dragTo(CELL_W + 60, 20);
    expect(table().attrs.columnWidths[0]).toBe(CELL_W + 60);

    escape();

    expect(table().attrs.columnWidths[0]).toBe(CELL_W);
    dragTo(CELL_W + 120, 20);
    expect(table().attrs.columnWidths[0]).toBe(CELL_W);
  });

  it('reorders nothing and drops the indicator when a handle drag is abandoned', () => {
    movePointer(-11, 20);
    const handle = document.querySelectorAll<HTMLElement>('.notes-table-handle')[1];
    press(handle, -11, 20);
    dragTo(-11, 2 * CELL_H + 10);
    expect(document.querySelector('.notes-table-drop')).not.toBeNull();
    const before = tableRows(table()).map((row) => row.textContent);

    escape();

    expect(document.querySelector('.notes-table-drop')).toBeNull();
    expect(tableRows(table()).map((row) => row.textContent)).toEqual(before);
  });
});

describe('the handle press', () => {
  const HOLD_PAST_CLICK = 400;
  let clock = 0;

  beforeEach(() => {
    clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.classList.remove(DRAGGING_CLASS);
  });

  function rowHandle(): HTMLElement {
    movePointer(-11, 20);
    return document.querySelectorAll<HTMLElement>('.notes-table-handle')[1];
  }

  function press(target: Element, x: number, y: number): void {
    act(() => {
      target.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: x,
          clientY: y,
          pointerId: 1,
          isPrimary: true,
        }),
      );
    });
  }

  function moveTo(x: number, y: number): void {
    act(() => {
      window.dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, clientX: x, clientY: y, pointerId: 1, isPrimary: true }),
      );
    });
  }

  function release(): void {
    act(() => {
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, isPrimary: true }));
    });
  }

  const menu = (): Element | null => document.querySelector('[role="menu"]');

  it('selects on the press and opens the menu only on release', () => {
    press(rowHandle(), -11, 20);
    expect(menu()).toBeNull();
    clock += 120;
    release();
    expect(menu()).not.toBeNull();
  });

  it('opens nothing when the press turns into a drag', () => {
    const handle = rowHandle();
    press(handle, -11, 20);
    moveTo(-11, 2 * CELL_H + 10);
    release();
    expect(menu()).toBeNull();
  });

  it('opens nothing when the pointer moves sideways past the threshold and comes back', () => {
    const handle = rowHandle();
    press(handle, -11, 20);
    moveTo(-1, 20);
    moveTo(-11, 20);
    release();
    expect(menu()).toBeNull();
  });

  it('treats a long hold without movement as a dead click', () => {
    press(rowHandle(), -11, 20);
    clock += HOLD_PAST_CLICK;
    release();
    expect(menu()).toBeNull();
  });

  it('still opens for a small tremor under the threshold', () => {
    press(rowHandle(), -11, 20);
    moveTo(-10, 21);
    clock += 100;
    release();
    expect(menu()).not.toBeNull();
  });

  it('closes an open menu when its handle is pressed again, without reopening it', async () => {
    const handle = rowHandle();
    press(handle, -11, 20);
    release();
    expect(menu()).not.toBeNull();
    // Radix arms its outside-press listener on the next tick.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    press(handle, -11, 20);
    release();
    expect(menu()).toBeNull();
  });

  it('opens then closes the menu on a double click', async () => {
    const handle = rowHandle();
    press(handle, -11, 20);
    release();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(menu()).not.toBeNull();
    clock += 100;
    press(handle, -11, 20);
    release();
    expect(menu()).toBeNull();
  });
});

describe('the handle drag state', () => {
  function press(target: Element, x: number, y: number): void {
    act(() => {
      target.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: x,
          clientY: y,
          pointerId: 1,
          isPrimary: true,
        }),
      );
    });
  }

  function moveTo(x: number, y: number): void {
    act(() => {
      window.dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, clientX: x, clientY: y, pointerId: 1, isPrimary: true }),
      );
    });
  }

  function release(): void {
    act(() => {
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, isPrimary: true }));
    });
  }

  function escape(): void {
    act(() => {
      harness!.view.dom.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape' }));
    });
  }

  const rowOrder = (): string[] =>
    tableRows(harness!.view.state.doc.firstChild!).map((row) => row.textContent);

  afterEach(() => {
    document.body.classList.remove(DRAGGING_CLASS);
  });

  it('shows a ghost naming the row, dims the source and holds the grabbing cursor', () => {
    movePointer(-11, 20);
    press(document.querySelectorAll<HTMLElement>('.notes-table-handle')[1], -11, 20);
    expect(document.querySelector('[data-drag-ghost]')).toBeNull();

    moveTo(-11, 2 * CELL_H + 10);

    expect(document.querySelector('[data-drag-ghost]')?.textContent).toContain('TableRowDragLabel');
    expect(document.querySelector('.notes-table-source')).not.toBeNull();
    expect(document.querySelector('.notes-table-drop')?.getAttribute('data-axis')).toBe('row');
    expect(document.documentElement.classList.contains('app-hold-cursor')).toBe(true);
    release();
  });

  it('names the column and draws a vertical drop line for a column drag', () => {
    movePointer(40, -11);
    press(document.querySelectorAll<HTMLElement>('.notes-table-handle')[0], 40, -11);
    moveTo(2 * CELL_W + 10, -11);

    expect(document.querySelector('[data-drag-ghost]')?.textContent).toContain('TableColumnDragLabel');
    expect(document.querySelector('.notes-table-drop')?.getAttribute('data-axis')).toBe('col');
    release();
  });

  it('puts everything back on Escape and moves nothing', () => {
    const before = rowOrder();
    movePointer(-11, 20);
    press(document.querySelectorAll<HTMLElement>('.notes-table-handle')[1], -11, 20);
    moveTo(-11, 2 * CELL_H + 10);

    escape();

    expect(document.querySelector('[data-drag-ghost]')).toBeNull();
    expect(document.querySelector('.notes-table-source')).toBeNull();
    expect(document.querySelector('.notes-table-drop')).toBeNull();
    expect(document.documentElement.classList.contains('app-hold-cursor')).toBe(false);
    expect(document.body.classList.contains(DRAGGING_CLASS)).toBe(false);
    expect(rowOrder()).toEqual(before);
  });

  it('puts everything back when the window loses focus mid drag', () => {
    movePointer(-11, 20);
    press(document.querySelectorAll<HTMLElement>('.notes-table-handle')[1], -11, 20);
    moveTo(-11, 2 * CELL_H + 10);
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(document.querySelector('[data-drag-ghost]')).toBeNull();
    expect(document.documentElement.classList.contains('app-hold-cursor')).toBe(false);
    expect(document.body.classList.contains(DRAGGING_CLASS)).toBe(false);
  });

  it('removes the guards and listeners when the table unmounts mid drag', () => {
    movePointer(-11, 20);
    press(document.querySelectorAll<HTMLElement>('.notes-table-handle')[1], -11, 20);
    moveTo(-11, 2 * CELL_H + 10);
    expect(document.documentElement.classList.contains('app-hold-cursor')).toBe(true);
    const remove = vi.spyOn(window, 'removeEventListener');

    act(() => harness!.root.unmount());

    expect(document.documentElement.classList.contains('app-hold-cursor')).toBe(false);
    expect(document.body.classList.contains(DRAGGING_CLASS)).toBe(false);
    expect(remove.mock.calls.map((call) => call[0])).toEqual(
      expect.arrayContaining(['pointermove', 'pointerup', 'pointercancel', 'blur', 'keydown']),
    );
    remove.mockRestore();
  });

  it('commits one move on release and clears the state', () => {
    movePointer(-11, 20);
    press(document.querySelectorAll<HTMLElement>('.notes-table-handle')[1], -11, 20);
    moveTo(-11, 2 * CELL_H + 10);
    expect(rowOrder()).toEqual(['0:00:1', '1:01:1']);

    release();

    expect(rowOrder()).toEqual(['1:01:1', '0:00:1']);
    expect(document.querySelector('[data-drag-ghost]')).toBeNull();
    expect(document.documentElement.classList.contains('app-hold-cursor')).toBe(false);
  });
});

describe('the clipboard with cells held', () => {
  interface Written {
    readonly text: string;
    readonly html: string;
  }

  let written: Written | null = null;

  beforeEach(() => {
    written = null;
    // jsdom has no copy command so this stub dispatches the copy event a browser would.
    (document as { execCommand?: unknown }).execCommand = vi.fn(() => {
      const store: Record<string, string> = {};
      const event = new Event('copy', { bubbles: true, cancelable: true });
      Object.assign(event, {
        clipboardData: { setData: (type: string, value: string) => (store[type] = value) },
      });
      document.dispatchEvent(event);
      if (event.defaultPrevented) written = { text: store['text/plain'], html: store['text/html'] };
      return event.defaultPrevented;
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(document, 'execCommand');
  });

  function press(key: string, init: KeyboardEventInit = {}): boolean {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, ...init });
    act(() => {
      harness!.view.dom.dispatchEvent(event);
    });
    return event.defaultPrevented;
  }

  function grip(index: 0 | 1): void {
    const handle = slots()[index].querySelector<HTMLElement>('.notes-table-handle')!;
    act(() => {
      handle.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, buttons: 1, pointerId: 1, isPrimary: true }),
      );
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, isPrimary: true }));
    });
  }

  const grid = (): string[][] =>
    tableRows(harness!.view.state.doc.firstChild!).map((row) =>
      row.content.content.filter((child) => child.type.name === 'tableCell').map((cell) => cell.textContent),
    );

  it('copies a selected row as tab separated text and an HTML table', () => {
    grip(1);
    expect(press('c', { ctrlKey: true })).toBe(true);
    expect(written).toEqual({
      text: '0:0\t0:1',
      html: '<table><tbody><tr><td>0:0</td><td>0:1</td></tr></tbody></table>',
    });
  });

  it('copies a selected column', () => {
    grip(0);
    press('c', { ctrlKey: true });
    expect(written?.text).toBe('0:0\n1:0');
    expect(written?.html).toBe('<table><tbody><tr><td>0:0</td></tr><tr><td>1:0</td></tr></tbody></table>');
  });

  it('copies a range made with shift and the arrow keys', () => {
    const { view } = harness!;
    act(() => {
      view.dispatch(
        view.state.tr.setSelection(
          TextSelection.create(view.state.doc, cellCaretPos(view.state.doc.firstChild!, 0, 0, 0, 'end')!),
        ),
      );
    });
    press('ArrowRight', { shiftKey: true });
    press('ArrowDown', { shiftKey: true });
    press('c', { ctrlKey: true });
    expect(written?.text).toBe('0:0\t0:1\n1:0\t1:1');
  });

  it('cuts the held cells, clearing them and keeping the table shape', async () => {
    grip(1);
    expect(press('x', { ctrlKey: true })).toBe(true);
    await act(async () => {
      await Promise.resolve();
    });
    expect(written?.text).toBe('0:0\t0:1');
    expect(grid()).toEqual([
      ['', ''],
      ['1:0', '1:1'],
    ]);
  });

  it('keeps the cells when the cut could not reach the clipboard', async () => {
    (document as { execCommand?: unknown }).execCommand = vi.fn(() => false);
    const before = grid();
    grip(1);
    press('x', { ctrlKey: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(grid()).toEqual(before);
  });

  it.each([{ ctrlKey: true }, { metaKey: true }, { altKey: true }])(
    'leaves a shifted arrow with %o held to the browser, so words and lines select natively',
    (modifier) => {
      const { view } = harness!;
      act(() => {
        view.dispatch(
          view.state.tr.setSelection(
            TextSelection.create(view.state.doc, cellCaretPos(view.state.doc.firstChild!, 0, 0, 0, 'end')!),
          ),
        );
      });
      expect(press('ArrowRight', { shiftKey: true, ...modifier })).toBe(false);
      expect(document.querySelector('.notes-table-band')).toBeNull();
    },
  );

  it('collapses a held range once plain text is pasted into its first cell', () => {
    grip(1);
    const data = { files: [], types: ['text/plain'], getData: (type: string) => (type === 'text/plain' ? 'words' : '') };
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.assign(event, { clipboardData: data });
    act(() => {
      harness!.view.dom.querySelector('[data-table-cell]')!.dispatchEvent(event);
    });
    const band = document.querySelector<HTMLElement>('.notes-table-band')!;
    expect(band.style.width).toBe(`${CELL_W}px`);
    expect(band.style.height).toBe(`${CELL_H}px`);
  });

  it('leaves a copy of a single cell to the ordinary text copy', () => {
    const { view } = harness!;
    act(() => {
      view.dispatch(
        view.state.tr.setSelection(
          TextSelection.create(view.state.doc, cellCaretPos(view.state.doc.firstChild!, 0, 0, 0, 'end')!),
        ),
      );
    });
    expect(press('c', { ctrlKey: true })).toBe(false);
    expect(written).toBeNull();
  });

  it('puts the caret in the first held cell before a paste, so the paste lands there', () => {
    grip(1);
    const { view } = harness!;
    act(() => {
      view.dispatch(
        view.state.tr.setSelection(
          TextSelection.create(view.state.doc, cellCaretPos(view.state.doc.firstChild!, 0, 1, 1, 'end')!),
        ),
      );
    });
    press('v', { ctrlKey: true });
    const at = cellAtPos(view.state.doc.firstChild!, 0, view.state.selection.from);
    expect(at).toMatchObject({ row: 0, col: 0 });
  });

  it('paints the block a paste fills', () => {
    const { view } = harness!;
    act(() => {
      view.dispatch(
        view.state.tr.setSelection(
          TextSelection.create(view.state.doc, cellCaretPos(view.state.doc.firstChild!, 0, 0, 0, 'end')!),
        ),
      );
    });
    const data = { files: [], types: ['text/plain'], getData: (type: string) => (type === 'text/plain' ? 'a\tb\nc\td' : '') };
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.assign(event, { clipboardData: data });
    act(() => {
      view.dom.querySelector('[data-table-cell]')!.dispatchEvent(event);
    });
    const band = document.querySelector<HTMLElement>('.notes-table-band')!;
    expect(band.style.width).toBe(`${2 * CELL_W}px`);
    expect(band.style.height).toBe(`${2 * CELL_H}px`);
  });
});

describe('undo after a handle drag', () => {
  it('takes the move back with one Ctrl+Z', () => {
    const { view } = harness!;
    const order = (): string[] => tableRows(view.state.doc.firstChild!).map((row) => row.textContent);
    const before = order();
    const handle = (): HTMLElement => document.querySelectorAll<HTMLElement>('.notes-table-handle')[1];
    act(() => {
      scrollBox().dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, clientX: -11, clientY: 20, pointerId: 1, isPrimary: true }),
      );
    });
    act(() => {
      handle().dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: -11, clientY: 20, pointerId: 1, isPrimary: true }),
      );
      window.dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, clientX: -11, clientY: 2 * CELL_H + 10, pointerId: 1, isPrimary: true }),
      );
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, isPrimary: true }));
    });
    expect(order()).not.toEqual(before);

    act(() => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }),
      );
    });

    expect(order()).toEqual(before);
  });
});
