import type { Node as PMNode } from 'prosemirror-model';

import { DROP_LINE_HEIGHT } from './resolve-block-reorder';

export interface DropLineBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function dropRowIndex(doc: PMNode, pos: number): number {
  const clamped = Math.max(0, Math.min(pos, doc.content.size));
  const $pos = doc.resolve(clamped);
  // Depth zero is already a gap so the block before it is the one dropped after.
  return $pos.depth === 0 ? $pos.index(0) - 1 : $pos.index(0);
}

export function dropLineBox(root: HTMLElement, rowIndex: number): DropLineBox | null {
  const count = root.children.length;
  if (count === 0) return null;
  const index = Math.min(Math.max(rowIndex, 0), count - 1);
  const el = root.children[index];
  if (!(el instanceof HTMLElement)) return null;
  const rect = el.getBoundingClientRect();
  // Above the first block for the one gap that has no block before it.
  const edge = rowIndex < 0 ? rect.top : rect.bottom;
  return {
    top: edge - DROP_LINE_HEIGHT / 2,
    left: rect.left,
    width: rect.width,
    height: DROP_LINE_HEIGHT,
  };
}

export interface DropLine {
  show(box: DropLineBox): void;
  hide(): void;
  destroy(): void;
}

// Built on the first move and removed when the drag ends since a drag fires many moves.
export function createDropLine(): DropLine {
  let el: HTMLElement | null = null;

  return {
    show(box) {
      if (!el) {
        el = document.createElement('div');
        el.className = 'notes-drop-line';
        el.setAttribute('aria-hidden', 'true');
        document.body.appendChild(el);
      }
      el.style.top = `${String(box.top)}px`;
      el.style.left = `${String(box.left)}px`;
      el.style.width = `${String(box.width)}px`;
      el.style.height = `${String(box.height)}px`;
    },
    hide() {
      el?.remove();
      el = null;
    },
    destroy() {
      el?.remove();
      el = null;
    },
  };
}
