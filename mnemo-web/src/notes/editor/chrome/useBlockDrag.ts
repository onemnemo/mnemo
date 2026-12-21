import { useCallback, useRef } from 'react';
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorState, Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

import type { IconName } from '@/components/icon/icon-registry';
import { usePointerDrag, type DragPress, type Point, type PointerDrag } from '@/lib/dnd/usePointerDrag';

import { getBlockSelection, keepBlockSelection } from '../../selection/block-selection-plugin';
import { ensureRealized } from '../pipeline/ensure-realized';
import { isFolded } from '../windowing/row-rects';
import { measureColumnRows } from '../pipeline/measure-column-rows';
import { DROP_LINE_HEIGHT, resolveBlockReorder, type BlockRow } from '../pipeline/resolve-block-reorder';
import { isListItem } from '../blocks/shared';
import { resolveListNest, type ListRow } from '../pipeline/resolve-list-nest';
import { holdsTwoColumn, insideTable, resolveBlockSplit, splitRowOf, type SplitRow, type SplitSide } from '../pipeline/resolve-block-split';
import {
  resolveColumnDrop,
  sameBlockDropTarget,
  stickyIndex,
  type BlockDropTarget,
  type DragSource,
  type PreviousSlot,
} from '../pipeline/resolve-column-drop';
import {
  extractBlockTransaction,
  moveBlockIntoCellTransaction,
  moveBlockRunTransaction,
  moveBlockTransaction,
  nestListItemTransaction,
  splitBlockIntoColumnsTransaction,
} from './block-move';

export interface BlockDragHandle {
  /** The document does not change during a drag. */
  index: number | null;
  pos: number;
  sid: string;
  label: string;
  preview: string;
  icon: IconName;
  count: number;
}

type DropPlan =
  | { kind: 'move'; sourceIndex: number; count: number; moveTo: number }
  | { kind: 'extract'; pos: number; sid: string; insertIndex: number }
  | { kind: 'nest'; pos: number; sid: string; cellPos: number; cellSid: string; childIndex: number }
  | { kind: 'indent'; pos: number; sid: string; parentPos: number; parentSid: string }
  | { kind: 'split'; pos: number; sid: string; targetPos: number; targetSid: string; side: SplitSide };

const VIEWPORT_MARGIN = 200;

function findScrollParent(el: HTMLElement): HTMLElement | Window {
  let node = el.parentElement;
  while (node) {
    const style = getComputedStyle(node);
    if (/(auto|scroll|overlay)/.test(style.overflowY) && node.scrollHeight > node.clientHeight) return node;
    node = node.parentElement;
  }
  return window;
}

interface Measurement {
  rows: BlockRow[];
  splitRows: SplitRow[];
  listRows: ListRow[];
  left: number;
  width: number;
}

function nearViewport(rect: DOMRect, viewportHeight: number): boolean {
  return rect.bottom >= -VIEWPORT_MARGIN && rect.top <= viewportHeight + VIEWPORT_MARGIN;
}

function anchorIndex(view: EditorView, count: number, pointerY: number): number {
  const rootRect = view.dom.getBoundingClientRect();
  const probeX = rootRect.left + Math.min(24, Math.max(4, rootRect.width / 2));
  const probeY = Math.min(Math.max(pointerY, 0), window.innerHeight - 1);
  let el = document.elementFromPoint(probeX, probeY);
  while (el && el.parentElement !== view.dom) el = el.parentElement;
  if (el instanceof HTMLElement && el.parentElement === view.dom) {
    const index = Array.prototype.indexOf.call(view.dom.children, el);
    if (index >= 0 && index < count) return index;
  }
  return count - 1;
}

/** It expands from the block at the pointer so the cost follows the blocks on screen. */
export function measure(view: EditorView, pointerY: number): Measurement {
  const doc = view.state.doc;
  const root = view.dom;
  const count = Math.min(root.children.length, doc.childCount);
  if (count === 0) return { rows: [], splitRows: [], listRows: [], left: 0, width: 0 };

  const viewportHeight = window.innerHeight;
  const anchor = anchorIndex(view, count, pointerY);

  const collected: { index: number; top: number; bottom: number; left: number; width: number }[] = [];
  // Blocks are laid out in document order so the run is contiguous.
  for (let i = anchor; i >= 0; i--) {
    const el = root.children[i];
    if (!(el instanceof HTMLElement) || isFolded(view, el)) break;
    const rect = el.getBoundingClientRect();
    if (!nearViewport(rect, viewportHeight)) break;
    collected.push({ index: i, top: rect.top, bottom: rect.bottom, left: rect.left, width: rect.width });
  }
  collected.reverse();
  for (let i = anchor + 1; i < count; i++) {
    const el = root.children[i];
    if (!(el instanceof HTMLElement) || isFolded(view, el)) break;
    const rect = el.getBoundingClientRect();
    if (!nearViewport(rect, viewportHeight)) break;
    collected.push({ index: i, top: rect.top, bottom: rect.bottom, left: rect.left, width: rect.width });
  }

  const first = collected[0];
  if (!first) return { rows: [], splitRows: [], listRows: [], left: 0, width: 0 };

  const rows = collected.map((row) => ({ index: row.index, top: row.top, bottom: row.bottom }));
  let pos = posOfChild(view, first.index);
  const listRows: ListRow[] = [];
  const splitRows = collected.map((row) => {
    const node = doc.child(row.index);
    const splitRow = splitRowOf(node, pos, row);
    if (isListItem(node)) {
      const text = root.children[row.index]?.querySelector(':scope > [data-line]');
      listRows.push({
        index: row.index,
        pos,
        sid: String(node.attrs.sid ?? ''),
        textLeft: text ? text.getBoundingClientRect().left : row.left,
      });
    }
    pos += node.nodeSize;
    return splitRow;
  });
  // The line is as wide as the text. A database that fills the page is wider than the text.
  const text = root.getBoundingClientRect();
  return { rows, splitRows, listRows, left: text.left, width: text.width };
}

function posOfChild(view: EditorView, index: number): number {
  const doc = view.state.doc;
  let pos = 0;
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize;
  return pos;
}

function dragSource(doc: PMNode, handle: BlockDragHandle): DragSource {
  const node = doc.nodeAt(handle.pos);
  const $pos = doc.resolve(handle.pos);
  const inCell = $pos.depth > 0 && $pos.parent.type.name === 'columnGroup';
  return {
    pos: handle.pos,
    end: handle.pos + (node?.nodeSize ?? 0),
    cellPos: inCell ? $pos.before($pos.depth) : null,
    // The cell's line sits at node index 0, so the block-child index is one less.
    cellIndex: inCell ? $pos.index($pos.depth) - 1 : null,
  };
}

function enclosingPos(doc: PMNode, pos: number): number | null {
  const $pos = doc.resolve(pos);
  return $pos.depth > 0 ? $pos.before($pos.depth) : null;
}

export function resolveBlockDrop(
  view: EditorView,
  pointer: Point,
  handle: BlockDragHandle,
  pressX: number,
  slot: { current: PreviousSlot | null },
): BlockDropTarget | null {
  const doc = view.state.doc;
  const { rows, splitRows, listRows, left, width } = measure(view, pointer.y);

  const source = dragSource(doc, handle);
  const node = doc.nodeAt(handle.pos);
  const sourceType = node?.type.name ?? '';
  const inTable = insideTable(doc, handle.pos);
  const holdsLayout = node ? holdsTwoColumn(node) : false;
  const isRun = handle.count > 1;
  // A run only reorders on the page. Columns and lanes take a single block.
  const split = isRun
    ? null
    : resolveBlockSplit({ rows: splitRows, pointer, pressX, source: { ...source, type: sourceType, inTable, holdsLayout } });
  if (split) {
    slot.current = null;
    return split;
  }

  if (rows.length > 0 && !isRun) {
    const columns = measureColumnRows(view, rows[0].index, rows[rows.length - 1].index);
    const inColumns =
      columns.length > 0
        ? resolveColumnDrop({ rows: columns, pointer, source, previous: slot.current })
        : null;
    if (inColumns) {
      const target = inColumns.kind === 'cell' ? inColumns : null;
      slot.current = target ? { cellPos: target.cellPos, insertIndex: target.insertIndex } : null;
      return target;
    }
  }

  const reorder = {
    rows,
    blockCount: doc.childCount,
    sourceIndex: handle.index,
    sourceEndIndex: handle.index === null ? undefined : handle.index + handle.count - 1,
    pointerY: pointer.y,
    left,
    width,
    previousInsertIndex: stickyIndex(slot.current, null),
  };
  const nest =
    node && !isRun
      ? resolveListNest({
          reorder,
          listRows,
          pointer,
          source: {
            isListItem: isListItem(node),
            index: handle.index,
            parentPos: enclosingPos(doc, handle.pos),
            isRun,
          },
        })
      : null;
  if (nest) {
    slot.current = null;
    return nest;
  }
  const target = resolveBlockReorder(reorder);
  slot.current = target ? { cellPos: null, insertIndex: target.insertIndex } : null;
  if (!target) return null;

  // Realize an off-screen boundary block so the drop line reads its real top.
  if (target.insertIndex < doc.childCount && !rows.some((row) => row.index === target.insertIndex)) {
    const realized = ensureRealized(view, posOfChild(view, target.insertIndex));
    if (realized) {
      return { kind: 'gap', ...target, line: { ...target.line, top: realized.rect.top - DROP_LINE_HEIGHT / 2 } };
    }
  }
  return { kind: 'gap', ...target };
}

function buildDrop(state: EditorState, planned: DropPlan): Transaction | null {
  switch (planned.kind) {
    case 'move':
      return planned.count > 1
        ? moveBlockRunTransaction(state, planned.sourceIndex, planned.sourceIndex + planned.count - 1, planned.moveTo)
        : moveBlockTransaction(state, planned.sourceIndex, planned.moveTo);
    case 'extract':
      return extractBlockTransaction(state, planned.pos, planned.sid, planned.insertIndex);
    case 'indent':
      return nestListItemTransaction(state, planned.pos, planned.sid, planned.parentPos, planned.parentSid);
    case 'split':
      return splitBlockIntoColumnsTransaction(
        state,
        planned.pos,
        planned.sid,
        planned.targetPos,
        planned.targetSid,
        planned.side,
      );
    case 'nest':
      return moveBlockIntoCellTransaction(
        state,
        planned.pos,
        planned.sid,
        planned.cellPos,
        planned.cellSid,
        planned.childIndex,
      );
  }
}

export function useBlockDrag(view: EditorView | null): PointerDrag<BlockDragHandle, BlockDropTarget> {
  const previousSlot = useRef<PreviousSlot | null>(null);
  const pressX = useRef(0);

  const resolve = useCallback(
    (pointer: Point, handle: BlockDragHandle): BlockDropTarget | null =>
      view ? resolveBlockDrop(view, pointer, handle, pressX.current, previousSlot) : null,
    [view],
  );

  const drag = usePointerDrag<BlockDragHandle, BlockDropTarget, DropPlan>({
    getKey: (handle) => handle.sid,
    cursor: 'grabbing',
    ghost: { offset: () => ({ x: -16, y: -18 }) },
    autoScroll: view ? { container: () => findScrollParent(view.dom), zone: 40, minStep: 9, maxStep: 18 } : undefined,
    // Compares the line's Y as well as the slot. The indicator then follows a scroll.
    sameTarget: sameBlockDropTarget,
    resolve,
    plan: (handle, target) => {
      if (target.kind === 'list-nest') return { kind: 'indent', pos: handle.pos, sid: handle.sid, parentPos: target.pos, parentSid: target.sid };
      if (target.kind === 'split') {
        return {
          kind: 'split',
          pos: handle.pos,
          sid: handle.sid,
          targetPos: target.pos,
          targetSid: target.sid,
          side: target.side,
        };
      }
      if (target.kind === 'cell') {
        return {
          kind: 'nest',
          pos: handle.pos,
          sid: handle.sid,
          cellPos: target.cellPos,
          cellSid: target.cellSid,
          childIndex: target.moveTo,
        };
      }
      return handle.index !== null
        ? { kind: 'move', sourceIndex: handle.index, count: handle.count, moveTo: target.moveTo }
        : { kind: 'extract', pos: handle.pos, sid: handle.sid, insertIndex: target.moveTo };
    },
    onDrop: (planned) => {
      if (!view) return;
      const tr = buildDrop(view.state, planned);
      if (!tr) return;
      // A dropped run stays marked. The next key can then act on it where it was dropped.
      if (planned.kind === 'move' && planned.count > 1) keepBlockSelection(tr, getBlockSelection(view.state));
      view.dispatch(tr);
    },
  });

  const press = useCallback(
    (event: DragPress, handle: BlockDragHandle) => {
      previousSlot.current = null;
      pressX.current = event.clientX;
      drag.press(event, handle);
    },
    [drag],
  );

  return { ...drag, press };
}
