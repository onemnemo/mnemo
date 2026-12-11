import { NodeSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

import { scrollParentOf } from '../windowing/scroll-parent';

interface Box {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

function inside(rect: Box, box: Box): boolean {
  return rect.top >= box.top && rect.bottom <= box.bottom && rect.left >= box.left && rect.right <= box.right;
}

// A table, a code block or a clipped wrapper can scroll on its own. Only the default walk moves it.
function overflowBelow(from: Node, stop: HTMLElement | null): boolean {
  let el: HTMLElement | null = from.nodeType === 1 ? (from as HTMLElement) : from.parentElement;
  for (; el && el !== stop; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight) return true;
  }
  return false;
}

// The client area without scrollbars, measured as in the default walk. A scaled box is left to the walk.
function clientBox(el: HTMLElement): Box | null {
  const rect = el.getBoundingClientRect();
  if (Math.abs(rect.height - el.offsetHeight) > 0.5 || Math.abs(rect.width - el.offsetWidth) > 0.5) return null;
  return { top: rect.top, left: rect.left, bottom: rect.top + el.clientHeight, right: rect.left + el.clientWidth };
}

function viewportBox(win: Window): Box {
  const vp = win.visualViewport;
  const root = win.document.documentElement;
  return { top: 0, left: 0, bottom: vp ? vp.height : root.clientHeight, right: vp ? vp.width : root.clientWidth };
}

/**
 * Handles ProseMirror's scroll request when the caret is already in view. A keystroke then does not measure every
 * ancestor. Returns false to run the default walk when something between the caret and the note scroller overflows
 * or when the caret is out of view. Ancestors above the scroller are not checked because they do not scroll on the
 * note page.
 */
export function createScrollToSelection(): (view: EditorView) => boolean {
  let scrollerFor: HTMLElement | null = null;
  let scroller: HTMLElement | null = null;

  return (view) => {
    const { selection } = view.state;
    if (selection instanceof NodeSelection) return false;
    const win = view.dom.ownerDocument.defaultView;
    const parent = view.dom.parentElement;
    if (!win || !parent) return false;
    if (scrollerFor !== parent || !scroller?.contains(view.dom)) {
      scrollerFor = parent;
      scroller = scrollParentOf(view.dom);
    }
    if (!scroller) return false;
    // Starts at the caret. ProseMirror starts from the DOM selection. That is the same node for a text caret.
    if (overflowBelow(view.domAtPos(selection.head).node, scroller)) return false;

    const box = clientBox(scroller);
    if (!box) return false;
    const caret = view.coordsAtPos(selection.head, 1);
    return inside(caret, viewportBox(win)) && inside(caret, box);
  };
}
