import type { Node as PMNode } from 'prosemirror-model';
import { TextSelection } from 'prosemirror-state';
import { createElement } from 'react';
import type { RealizedBlockView, RealizedBlockViewArgs } from '../registry/types';
import { asOwnUndoStep, redo, undo } from '../history';
import { mountPortalNodeView, type PortalNodeView } from '../view/portal-registry';
import { TABLE_COL_W, cellAtPos, cellCaretPos, columnWidths, steppedColumnWidth } from './model';
import { TableChrome } from './TableChrome';
import type { TableCaret } from './table-selection';

const ROOT = 'notes-table';

export function tableView(args: RealizedBlockViewArgs<Record<string, unknown>>): RealizedBlockView {
  const { view, services } = args;

  const dom = document.createElement('div');
  dom.className = ROOT;

  const scroll = document.createElement('div');
  scroll.className = `${ROOT}-scroll scroll-thin`;
  dom.appendChild(scroll);

  const frame = document.createElement('div');
  frame.className = `${ROOT}-frame`;
  scroll.appendChild(frame);

  const grid = document.createElement('div');
  grid.className = `${ROOT}-grid`;
  frame.appendChild(grid);

  let chrome: PortalNodeView | null = null;

  function liveNode(): { pos: number; node: PMNode } | null {
    const pos = args.getPos();
    if (pos === undefined) return null;
    const node = view.state.doc.nodeAt(pos);
    return node && node.type === args.node.type ? { pos, node } : null;
  }

  // Drag previews skip history so a drag undoes as one step.
  function replaceTable(
    next: PMNode,
    options: { caret?: { row: number; col: number }; addToHistory?: boolean } = {},
  ): void {
    const live = liveNode();
    if (!live) return;
    const tr = view.state.tr.replaceWith(live.pos, live.pos + live.node.nodeSize, next);
    if (options.caret) {
      const at = cellCaretPos(next, live.pos, options.caret.row, options.caret.col);
      if (at !== null) tr.setSelection(TextSelection.create(tr.doc, at));
    }
    view.dispatch(options.addToHistory === false ? tr.setMeta('addToHistory', false) : asOwnUndoStep(tr));
  }

  function focusCell(
    row: number,
    col: number,
    options: { edge?: 'start' | 'end'; focus?: boolean } = {},
  ): void {
    const live = liveNode();
    if (!live) return;
    const at = cellCaretPos(live.node, live.pos, row, col, options.edge ?? 'start');
    if (at === null) return;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
    if (options.focus !== false) view.focus();
  }

  function runHistory(kind: 'undo' | 'redo'): void {
    (kind === 'undo' ? undo : redo)(view.state, view.dispatch);
  }

  // Read from the document because the DOM selection reports the text node and not the cell edge.
  function caretCell(): TableCaret | null {
    const live = liveNode();
    if (!live) return null;
    const { selection } = view.state;
    const cell = cellAtPos(live.node, live.pos, selection.from);
    if (!cell) return null;
    const { $from } = selection;
    return {
      ...cell,
      // A range is never at an edge since moving it would drop the range.
      atStart: selection.empty && $from.parentOffset === 0,
      atEnd: selection.empty && $from.parentOffset === $from.parent.content.size,
    };
  }

  function atTextEdge(dir: 'up' | 'down'): boolean {
    try {
      return view.endOfTextblock(dir);
    } catch {
      return true;
    }
  }

  function renderChrome(node: PMNode): void {
    if (!services.portals) return;
    const element = createElement(TableChrome, {
      node,
      frame,
      scroll,
      editable: view.editable,
      replaceTable,
      focusCell,
      runHistory,
      caretCell,
      atTextEdge,
    });
    if (chrome) {
      chrome.update(element);
      return;
    }
    chrome = mountPortalNodeView(services.portals, element, {
      className: `${ROOT}-chrome`,
      near: dom,
    });
    frame.appendChild(chrome.dom);
  }

  function render(node: PMNode): void {
    const widths = columnWidths(node);
    const fullWidth = node.attrs.fullWidth === true;
    // Set on this wrapper outside contentDOM since a style on a managed element counts as a foreign mutation.
    frame.style.setProperty(
      '--notes-table-cols',
      fullWidth
        ? widths.map((width) => `${width}fr`).join(' ')
        : widths.map((width) => `${width}px`).join(' '),
    );
    frame.style.width = fullWidth ? '100%' : 'max-content';
    dom.toggleAttribute('data-full-width', fullWidth);
    renderChrome(node);
  }

  render(args.node);

  return {
    dom,
    contentDOM: grid,
    update(node: PMNode): boolean {
      if (node.type !== args.node.type) return false;
      render(node);
      return true;
    },
    // The editor would read a resize strip's step keys as caret moves and its Tab as an indent.
    stopEvent(event) {
      return event instanceof KeyboardEvent
        && (event.key === 'Tab' || steppedColumnWidth(event.key, false, TABLE_COL_W) !== null)
        && event.target instanceof Element
        && event.target.closest('.notes-table-resize') !== null;
    },
    ignoreMutation(mutation) {
      if (mutation.type === 'selection') return false;
      // Only the grid is content so chrome and frame styles are ignored.
      if (grid.contains(mutation.target)) return false;
      return true;
    },
    destroy(): void {
      chrome?.destroy();
      chrome = null;
    },
  };
}
