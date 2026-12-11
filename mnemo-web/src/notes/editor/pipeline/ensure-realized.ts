import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';
import { windowingOf } from '../windowing/live-plugin';

export interface RealizedBlock {
  readonly pos: number;
  readonly index: number;
  readonly node: PMNode;
  readonly dom: HTMLElement;
  readonly rect: DOMRect;
}

export interface EnsureRealizedOptions {
  /**
   * Off by default so the reorder never moves the viewport under a held pointer. In a windowed note a scroll also
   * makes the block live.
   */
  readonly scroll?: boolean;
}

// A position on a block boundary or past the end resolves to the nearest real block.
export function topLevelBlockAt(view: EditorView, pos: number): { pos: number; index: number; node: PMNode } | null {
  const doc = view.state.doc;
  if (doc.childCount === 0) return null;

  const clamped = Math.max(0, Math.min(pos, doc.content.size));
  const $pos = doc.resolve(clamped);
  // The clamp maps the tail to the last block.
  const childIndex = $pos.index(0);
  const index = Math.min(childIndex, doc.childCount - 1);

  // Past the last child the walk is kept since there is nothing to name.
  let before: number;
  if (childIndex >= doc.childCount) {
    before = 0;
    for (let i = 0; i < index; i++) before += doc.child(i).nodeSize;
  } else {
    before = $pos.before(1);
  }
  return { pos: before, index, node: doc.child(index) };
}

// Null for an empty document or a block with no element yet.
export function ensureRealized(
  view: EditorView,
  pos: number,
  options: EnsureRealizedOptions = {},
): RealizedBlock | null {
  const located = topLevelBlockAt(view, pos);
  if (!located) return null;

  const actions = windowingOf(view)?.actions;
  // A block that is only measured keeps its shell. Its rect is already where the live block will be.
  if (options.scroll && actions) actions.realize(located.index, { scroll: true });

  const dom = view.nodeDOM(located.pos);
  if (!(dom instanceof HTMLElement)) return null;

  if (options.scroll && !actions) dom.scrollIntoView({ block: 'nearest', inline: 'nearest' });

  // Reading geometry flushes layout so the rect is exact.
  const rect = dom.getBoundingClientRect();

  return { pos: located.pos, index: located.index, node: located.node, dom, rect };
}
