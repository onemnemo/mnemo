import type { EditorView } from 'prosemirror-view';
import { ensureRealized } from '../editor/pipeline/ensure-realized';
import type { FindMatch } from './search';

const SCROLL_MARGIN = 80;

function scrollParentOf(el: HTMLElement): HTMLElement | null {
  let node = el.parentElement;
  while (node) {
    const style = getComputedStyle(node);
    if (/(auto|scroll|overlay)/.test(style.overflowY) && node.scrollHeight > node.clientHeight) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

export function scrollToMatch(view: EditorView, match: FindMatch): void {
  // Coordinates are only real once the skipped subtree is laid out.
  const realized = ensureRealized(view, match.from, { scroll: true });
  if (!realized) return;

  const from = Math.min(match.from, view.state.doc.content.size);
  let coords: { top: number; bottom: number };
  try {
    coords = view.coordsAtPos(from);
  } catch {
    return;
  }

  const scroller = scrollParentOf(realized.dom);
  const viewTop = scroller ? scroller.getBoundingClientRect().top : 0;
  const viewBottom = scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight;

  let delta = 0;
  if (coords.top < viewTop + SCROLL_MARGIN) delta = coords.top - (viewTop + SCROLL_MARGIN);
  else if (coords.bottom > viewBottom - SCROLL_MARGIN) delta = coords.bottom - (viewBottom - SCROLL_MARGIN);

  if (delta !== 0) {
    if (scroller) scroller.scrollTop += delta;
    else window.scrollBy(0, delta);
  }
}
