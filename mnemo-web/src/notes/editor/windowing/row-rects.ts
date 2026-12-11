import type { EditorView } from 'prosemirror-view';
import { liveStateOf } from './live-plugin';
import { RUNS_ATTRIBUTE, runLead } from './shell-runs';
import { SHELL_ATTRIBUTE } from './shell-views';

interface RowRect {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

/** True when the block is part of a run that is drawn as one box. Its element then has no size of its own. */
export function isFolded(view: EditorView, element: Element): boolean {
  return view.dom.hasAttribute(RUNS_ATTRIBUTE) && element.hasAttribute(SHELL_ATTRIBUTE);
}

/**
 * Reads the viewport rect of top-level blocks. A folded block gets its rect from its run's box and the height
 * model. Valid until the layout changes.
 */
export function rowRects(view: EditorView): (index: number) => RowRect {
  const root = view.dom;
  const windowing = root.hasAttribute(RUNS_ATTRIBUTE) ? liveStateOf(view.state) : null;
  if (!windowing) return (index) => root.children[index].getBoundingClientRect();
  const { indices } = windowing;
  const { model } = windowing.ctx;
  const boxes = new Map<number, RowRect>();

  // A run starts after the last live block before it.
  function runStart(index: number): number {
    let lo = 0;
    let hi = indices.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (indices[mid] < index) lo = mid + 1;
      else hi = mid;
    }
    return lo === 0 ? 0 : indices[lo - 1] + 1;
  }

  return (index) => {
    const element = root.children[index];
    if (!element.hasAttribute(SHELL_ATTRIBUTE)) return element.getBoundingClientRect();
    const start = runStart(index);
    let box = boxes.get(start);
    if (!box) boxes.set(start, (box = root.children[start].getBoundingClientRect()));
    const top = box.top + runLead(model, start) + model.offsetOf(index) - model.offsetOf(start);
    return { top, bottom: top + model.height(index), left: box.left, right: box.right };
  };
}
