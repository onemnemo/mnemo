// Keyed by view so two panes showing one note never share a drag.

import type { EditorView } from 'prosemirror-view';

import type { DragPress } from '@/lib/dnd/usePointerDrag';

export type BlockDragPress = (event: DragPress, pos: number) => void;

const presses = new Map<EditorView, BlockDragPress>();

/** The removal checks identity because StrictMode runs cleanup and then the effect again. */
export function registerBlockDragPress(view: EditorView, press: BlockDragPress): () => void {
  presses.set(view, press);
  return () => {
    if (presses.get(view) === press) presses.delete(view);
  };
}

export function pressBlockDrag(view: EditorView, event: DragPress, pos: number): boolean {
  const press = presses.get(view);
  if (!press) return false;
  press(event, pos);
  return true;
}
