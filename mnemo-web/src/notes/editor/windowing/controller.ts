import { TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { resolveRenderEngine } from '@/lib/engine';
import type { RealizeOptions, WindowingContext } from './context';
import { attachThumbDrag, type ThumbDrag } from './drag';
import { flushDomObserver } from './dom-observer';
import { windowIndices, type LiveRange, type SidHint } from './live-set';
import { liveStateOf, liveTransaction, type LiveMeta } from './live-plugin';
import { rowRects } from './row-rects';
import { SHELL_ATTRIBUTE } from './shell-views';
import { scrollParentOf } from './scroll-parent';
import { indexOfSid } from './sid-index';

// Viewports of live blocks above and below the one on screen.
export const OVERSCAN_VIEWPORTS = 1.5;

const COMPOSITION_RETRY_MS = 60;

export function initialRange(viewportHeight: number): LiveRange {
  return { top: 0, bottom: viewportHeight * (1 + OVERSCAN_VIEWPORTS) };
}

export interface WindowingController {
  destroy(): void;
}

export function attachWindowing(view: EditorView, ctx: WindowingContext): WindowingController {
  const root = view.dom;
  const scroller = scrollParentOf(root);
  const previousOverflowAnchor = scroller ? scroller.style.overflowAnchor : '';
  const manualAnchor = resolveRenderEngine() === 'webkit';
  let destroyed = false;
  let deferred = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let pendingHolds: SidHint[] = [];
  let drag: ThumbDrag | null = null;
  let lastTop = scroller ? scroller.scrollTop : 0;
  let heading = 1;
  let anchor: { index: number; sid: string; top: number } | null = null;

  function viewportHeight(): number {
    return scroller ? scroller.clientHeight : window.innerHeight;
  }

  // The visible span of the editor in the editor's own coordinates, widened by the overscan.
  // While the thumb is held only the side the scroll is heading to is widened, so the blocks behind do not change height during the drag.
  function viewportRange(): LiveRange {
    const height = viewportHeight();
    const top = scroller ? scroller.getBoundingClientRect().top : 0;
    const editorTop = root.getBoundingClientRect().top;
    const visibleTop = top - editorTop;
    const reach = height * OVERSCAN_VIEWPORTS;
    if (ctx.dragging) {
      return { top: visibleTop - (heading < 0 ? reach : 0), bottom: visibleTop + height + (heading > 0 ? reach : 0) };
    }
    return { top: visibleTop - reach, bottom: visibleTop + height + reach };
  }

  // Android input methods react badly to blocks changing beside the composing one, so a change waits for the composition to end.
  function commit(meta: LiveMeta): void {
    if (destroyed || view.isDestroyed) return;
    if (view.composing) {
      deferred = true;
      if (meta.hold) pendingHolds.push(...meta.hold);
      return;
    }
    // A selection change the browser made and ProseMirror has not read would be undone by the render.
    flushDomObserver(view);
    view.updateState(view.state.apply(liveTransaction(view.state, meta)));
  }

  function captureAnchor(): void {
    if (!manualAnchor || !scroller || ctx.dragging) return;
    const offset = scroller.getBoundingClientRect().top - root.getBoundingClientRect().top;
    if (ctx.model.count === 0 || offset < 0) {
      anchor = null;
      return;
    }
    const index = ctx.model.indexAt(offset);
    const element = root.children[index];
    anchor = element ? { index, sid: String(view.state.doc.child(index).attrs.sid ?? ''), top: element.getBoundingClientRect().top } : null;
  }

  // Engines without native scroll anchoring need the scroll position moved by hand when the blocks above the viewport change height. The block is found again by position since a swap replaces its element.
  function correctAnchor(): void {
    if (!manualAnchor || !scroller || !anchor || ctx.dragging) return;
    const element = root.children[anchor.index];
    if (!element || String(view.state.doc.maybeChild(anchor.index)?.attrs.sid ?? '') !== anchor.sid) return;
    const delta = element.getBoundingClientRect().top - anchor.top;
    if (Math.abs(delta) >= 0.5) scroller.scrollTop += delta;
    captureAnchor();
  }

  function refresh(): void {
    if (destroyed || view.isDestroyed) return;
    if (view.composing) {
      deferred = true;
      return;
    }
    ctx.syncDoc(view.state.doc);
    const range = viewportRange();
    const next = windowIndices(ctx.model, range, ctx.windowStep);
    // The stored range is in pixels, so a height change moves the window it names without a commit. The comparison is against what the state would show now.
    const stored = liveStateOf(view.state)?.range;
    const shown = stored ? windowIndices(ctx.model, stored, ctx.windowStep) : null;
    if (shown && next[0] === shown[0] && next[1] === shown[1]) {
      captureAnchor();
      return;
    }
    commitAnchored({ range });
  }

  // The anchor is taken before the swap, so a height change in the blocks above the viewport is corrected after it.
  function commitAnchored(meta: LiveMeta): void {
    captureAnchor();
    commit(meta);
    correctAnchor();
  }

  function onScroll(): void {
    const top = scroller ? scroller.scrollTop : 0;
    if (top !== lastTop) heading = top > lastTop ? 1 : -1;
    lastTop = top;
    // A drag may start here, so the refresh already widens the window the way the drag needs.
    drag?.noteScroll();
    refresh();
  }

  function onDragStart(): void {
    ctx.setDragging(true);
    if (scroller) scroller.style.overflowAnchor = 'none';
  }

  function onDragEnd(): void {
    ctx.setDragging(false);
    if (scroller) scroller.style.overflowAnchor = manualAnchor ? 'none' : previousOverflowAnchor;
    // The blocks above get their overscan back and the height work that waited can run.
    refresh();
  }

  function onCompositionEnd(): void {
    clearTimeout(retry);
    retry = setTimeout(function again() {
      if (destroyed) return;
      if (view.composing) {
        retry = setTimeout(again, COMPOSITION_RETRY_MS);
        return;
      }
      if (deferred) {
        deferred = false;
        const holds = pendingHolds;
        pendingHolds = [];
        if (holds.length > 0) commitAnchored({ hold: holds });
        refresh();
      }
    }, COMPOSITION_RETRY_MS);
  }

  function hintOf(index: number): SidHint {
    return { sid: String(view.state.doc.child(index).attrs.sid ?? ''), index };
  }

  function realize(index: number, options: RealizeOptions = {}): void {
    if (destroyed || view.isDestroyed) return;
    ctx.syncDoc(view.state.doc);
    const count = view.state.doc.childCount;
    if (index < 0 || index >= count) return;
    if (options.scroll && scroller) {
      const sRect = scroller.getBoundingClientRect();
      const top = root.getBoundingClientRect().top + ctx.model.offsetOf(index);
      const bottom = top + ctx.model.height(index);
      if (top < sRect.top) scroller.scrollTop += top - sRect.top;
      else if (bottom > sRect.bottom) scroller.scrollTop += Math.min(bottom - sRect.bottom, top - sRect.top);
    }
    commitAnchored({ range: viewportRange(), hold: [hintOf(index)] });
  }

  function withLive<T>(indices: readonly number[], run: () => T): T {
    if (destroyed || view.isDestroyed || view.composing) return run();
    ctx.syncDoc(view.state.doc);
    const doc = view.state.doc;
    const fill = indices.filter((i) => i >= 0 && i < doc.childCount).map(hintOf);
    commit({ fill });
    try {
      return run();
    } finally {
      commit({ fill: [] });
    }
  }

  function shellOf(target: EventTarget | null): HTMLElement | null {
    let node = target instanceof Node ? target : null;
    while (node && node.parentNode !== root) node = node.parentNode;
    return node instanceof HTMLElement && node.hasAttribute(SHELL_ATTRIBUTE) ? node : null;
  }

  function indexOfElement(element: HTMLElement): number {
    try {
      return Math.min(view.state.doc.childCount - 1, view.state.doc.resolve(view.posAtDOM(element, 0)).index(0));
    } catch {
      return -1;
    }
  }

  // A shell is rebuilt as a live block before a press can reach it, which keeps the element ProseMirror hears the press from.
  function onPointerOver(event: PointerEvent): void {
    const shell = shellOf(event.target);
    if (!shell) return;
    const index = indexOfElement(shell);
    if (index >= 0) commitAnchored({ hold: [hintOf(index)] });
  }

  // The fallback for a press that lands on a shell anyway. It rebuilds the block and puts the caret where the pointer is.
  function onPointerDown(event: PointerEvent): void {
    const shell = shellOf(event.target);
    if (!shell || event.button !== 0) return;
    const index = indexOfElement(shell);
    if (index < 0) return;
    commitAnchored({ hold: [hintOf(index)] });
    const hit = view.posAtCoords({ left: event.clientX, top: event.clientY });
    if (hit) {
      const selection = TextSelection.near(view.state.doc.resolve(hit.pos));
      view.dispatch(view.state.tr.setSelection(selection));
    }
    view.focus();
    event.preventDefault();
  }

  const sizeObserver = scroller ? new ResizeObserver(() => refresh()) : null;
  if (scroller) {
    // Scroll anchoring would move the position a second time, on top of the correction made by hand.
    if (manualAnchor) scroller.style.overflowAnchor = 'none';
    scroller.addEventListener('scroll', onScroll, { passive: true });
    sizeObserver?.observe(scroller);
    drag = attachThumbDrag({ scroller, editor: root, onStart: onDragStart, onEnd: onDragEnd });
  }
  root.addEventListener('pointerover', onPointerOver, true);
  root.addEventListener('pointermove', onPointerOver, true);
  root.addEventListener('pointerdown', onPointerDown, true);
  root.addEventListener('compositionend', onCompositionEnd);

  ctx.actions = {
    realize,
    blockTop: (index) => rowRects(view)(index).top,
    captureAnchor() {
      if (!scroller || ctx.model.count === 0) return null;
      const offset = scroller.getBoundingClientRect().top - root.getBoundingClientRect().top;
      if (offset < 0) return null;
      const index = ctx.model.indexAt(offset);
      return { sid: String(view.state.doc.child(index).attrs.sid ?? ''), offset: offset - ctx.model.offsetOf(index) };
    },
    scrollTopFor(target) {
      if (!scroller) return null;
      ctx.syncDoc(view.state.doc);
      const index = indexOfSid(view.state.doc, target.sid, 0);
      if (index < 0) return null;
      const contentTop = root.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
      return contentTop + ctx.model.offsetOf(index) + target.offset;
    },
    withLive,
    refresh,
    correctAnchor,
  };

  captureAnchor();

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearTimeout(retry);
      scroller?.removeEventListener('scroll', onScroll);
      drag?.destroy();
      ctx.setDragging(false);
      if (scroller) scroller.style.overflowAnchor = previousOverflowAnchor;
      sizeObserver?.disconnect();
      root.removeEventListener('pointerover', onPointerOver, true);
      root.removeEventListener('pointermove', onPointerOver, true);
      root.removeEventListener('pointerdown', onPointerDown, true);
      root.removeEventListener('compositionend', onCompositionEnd);
      ctx.actions = null;
    },
  };
}
