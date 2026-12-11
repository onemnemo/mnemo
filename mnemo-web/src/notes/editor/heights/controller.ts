import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';
import { whenIdle } from '@/lib/idle';
import { isModalOpen } from '@/lib/modal-open';
import type { BlockRegistry } from '../registry/build';
import { heightEstimator, NOTE_CONTENT_WIDTH, writeReservedHeight } from '../view/reserved-height';
import { fetchHeights, MAX_BATCH, putHeights } from './api';
import type { Margins } from './gaps';
import { withObserverPaused } from '../windowing/dom-observer';
import type { WindowingContext } from '../windowing/context';
import { scrollParentOf } from '../windowing/scroll-parent';
import { SHELL_ATTRIBUTE } from '../windowing/shell-views';
import { SPACER_ATTRIBUTE } from '../windowing/shell-runs';
import { effectiveMargins, verticalChrome } from './margins';
import { blockHash } from './hash';
import { HeightModel } from './model';
import { heightProfile } from './profile';

const FILL_BATCH = 100;
// Each block of a windowed fill slice is built as a live view and then released, so a slice is smaller.
const WINDOWED_FILL_BATCH = 40;
const FILL_RETRIES = 4;
const FILL_RETRY_MS = 1000;
const MODAL_RETRY_MS = 300;
const FLUSH_IDLE_MS = 5000;
const WIDTH_SETTLE_MS = 250;
const EDIT_SETTLE_MS = 600;
const HASH_SLICE_MS = 8;

// Layout works in 1/64 px and drops the remainder, so the value is written on that grid.
const onLayoutGrid = (value: number): number => Math.round(value * 64) / 64;

export interface HeightCacheOptions {
  readonly view: EditorView;
  readonly noteId: string;
  readonly registry: BlockRegistry;
  /** How many top-level blocks the note will have once a chunked mount has finished. */
  readonly expectedBlocks: number;
  /** When set, off-screen blocks are shells and the cache sizes them. */
  readonly windowing?: WindowingContext | null;
}

export interface HeightComparison {
  readonly blocks: number;
  readonly exact: number;
  readonly maxDeviation: number;
  readonly worstIndex: number;
}

export interface HeightCacheStats {
  readonly width: number;
  readonly blocks: number;
  readonly exact: number;
  readonly hitsAtStart: number;
  readonly dirty: number;
  readonly filled: boolean;
}

export interface HeightCache {
  readonly model: HeightModel;
  /** Sends the heights measured since the last send. A failed batch is dropped. */
  flush(): Promise<void>;
  /** Called when the document may have changed. */
  docChanged(): void;
  /** Called after a content commit so the batch rides the same tick. */
  noteSaved(): void;
  /** Measures every block that has no stored height. */
  fill(): Promise<void>;
  compare(): HeightComparison | null;
  stats(): HeightCacheStats;
  destroy(): void;
}

export function attachHeightCache(options: HeightCacheOptions): HeightCache {
  const { view, noteId, registry } = options;
  const root = view.dom;
  const windowing = options.windowing ?? null;
  const profile = heightProfile(windowing !== null);
  const model = windowing?.model ?? new HeightModel({ estimate: heightEstimator(registry, NOTE_CONTENT_WIDTH) });
  const chrome = new Map<string, number>();
  const gaveUp = new WeakSet<PMNode>();

  let width = 0;
  let pendingWidth: number | null = null;
  let fontsReady = false;
  let rowsLoaded = false;
  let started = false;
  let filled = false;
  let hitsAtStart = 0;
  let destroyed = false;
  let widthToken = 0;
  let widthTimer: ReturnType<typeof setTimeout> | undefined;
  let editTimer: ReturnType<typeof setTimeout> | undefined;
  let lastDoc = view.state.doc;
  let flushing: Promise<void> | null = null;
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  let cancelFill: (() => void) | null = null;
  let cancelStart: (() => void) | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let retries = 0;
  let fillWaiters: (() => void)[] = [];
  const stopDragWatch = windowing?.onDragEnd(() => {
    if (started && !destroyed) scheduleFill();
  });

  // ProseMirror treats an attribute change it did not make as an edit unless its observer is paused.
  function paused(run: () => void): void {
    withObserverPaused(view, run);
  }

  const isShell = (element: Element): boolean => element.hasAttribute(SHELL_ATTRIBUTE);

  function aligned(): boolean {
    return root.children.length === model.count;
  }

  // Chromium does not settle which blocks are skipped until a later frame, so only a block inside the scroller's visible area is trusted.
  function scrollerRect(): DOMRect {
    return scrollParentOf(root)?.getBoundingClientRect() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
  }

  function isMeasurable(element: Element, area: DOMRect): boolean {
    // A shell has the height it was given, so measuring it would only read the cache back.
    if (windowing) return !isShell(element) && !imageUnloaded(element);
    const rect = element.getBoundingClientRect();
    return rect.bottom > area.top && rect.top < area.bottom && !imageUnloaded(element);
  }

  function writeIntrinsic(element: HTMLElement, height: number, className: string): void {
    writeReservedHeight(element, onLayoutGrid(Math.max(1, height - (chrome.get(className) ?? 0))));
  }

  // A shell is sized from the model, measured or not, since its height is the only thing it has.
  function writeShells(indices: readonly number[]): void {
    if (!aligned()) return;
    const elements = root.children;
    for (const i of indices) {
      const element = elements[i] as HTMLElement | undefined;
      if (!element || !isShell(element)) continue;
      const height = `${String(onLayoutGrid(model.height(i)))}px`;
      if (element.style.height !== height) element.style.height = height;
    }
    windowing?.shellRuns?.update();
    windowing?.actions?.correctAnchor();
  }

  function writeIndices(indices: readonly number[]): void {
    if (windowing) {
      writeShells(indices);
      return;
    }
    if (!aligned()) return;
    const elements = root.children;
    paused(() => {
      for (const i of indices) {
        if (model.isExact(i)) writeIntrinsic(elements[i] as HTMLElement, model.height(i), model.classOf(i));
      }
    });
  }

  function allIndices(): number[] {
    const all: number[] = [];
    for (let i = 0; i < model.count; i += 1) all.push(i);
    return all;
  }

  function writeAll(): void {
    writeIndices(allIndices());
  }

  // Margins and padding are read from one block per layout class. Skipped blocks still have computed styles.
  // After an edit only the changed blocks can bring a new class, so only they are looked at.
  function sampleClasses(only?: readonly number[]): boolean {
    if (!aligned()) return false;
    const samples = new Map<string, number>();
    const inner = (i: number): boolean => i > 0 && i < model.count - 1;
    const count = only ? only.length : model.count;
    for (let k = 0; k < count; k += 1) {
      const i = only ? only[k] : k;
      const name = model.classOf(i);
      if (model.hasMargins(name)) continue;
      const known = samples.get(name);
      if (known === undefined || (!inner(known) && inner(i))) samples.set(name, i);
    }
    if (samples.size === 0) return false;

    const entries: [string, Margins][] = [];
    for (const [name, i] of samples) {
      const element = root.children[i];
      // A shell drawn for a whole run has its margins and padding taken away, so it is read as a plain shell.
      const spacer = element.hasAttribute(SPACER_ATTRIBUTE);
      if (spacer) paused(() => element.removeAttribute(SPACER_ATTRIBUTE));
      entries.push([name, effectiveMargins(element)]);
      chrome.set(name, verticalChrome(element));
      if (spacer) paused(() => element.setAttribute(SPACER_ATTRIBUTE, ''));
    }
    model.setMargins(entries);
    return true;
  }

  // Reads the view's own child list, since reading every child back from the DOM is slow in a long note.
  function indicesOf(elements: ReadonlySet<Element>): Map<Element, number> {
    const found = new Map<Element, number>();
    const { children } = (view as unknown as { docView: { children: readonly { dom: Element }[] } }).docView;
    for (let i = 0; i < children.length && found.size < elements.size; i += 1) {
      if (elements.has(children[i].dom)) found.set(children[i].dom, i);
    }
    return found;
  }

  function imageUnloaded(element: Element): boolean {
    for (const img of element.querySelectorAll('img')) if (!img.complete) return true;
    return false;
  }

  const blockObserver = new ResizeObserver((entries) => {
    if (destroyed || !started || !aligned()) return;
    const index = indicesOf(new Set(entries.map((entry) => entry.target)));
    const area = scrollerRect();
    const touched: number[] = [];
    for (const entry of entries) {
      const i = index.get(entry.target);
      if (i === undefined || !isMeasurable(entry.target, area)) continue;
      const height = entry.borderBoxSize[0]?.blockSize ?? 0;
      if (!(height > 0)) continue;
      model.record(i, height);
      touched.push(i);
    }
    if (touched.length === 0) return;
    writeIndices(touched);
    scheduleFlush();
    // Heights above the window moved the offsets, so the window may have to follow.
    windowing?.actions?.refresh();
  });

  const widthObserver = new ResizeObserver((entries) => {
    const next = Math.round(entries[entries.length - 1].contentRect.width);
    if (next <= 0 || next === (pendingWidth ?? width)) return;
    pendingWidth = next;
    clearTimeout(widthTimer);
    // The first width applies at once. A window drag fires many sizes and only the last one is measured.
    if (width === 0) {
      void changeWidth(next);
      return;
    }
    widthTimer = setTimeout(() => void changeWidth(next), WIDTH_SETTLE_MS);
  });

  function observeAll(): void {
    for (const child of root.children) if (!isShell(child)) blockObserver.observe(child);
  }

  const structure = new MutationObserver((mutations) => {
    if (started) {
      for (const mutation of mutations) {
        for (const node of mutation.removedNodes) if (node instanceof Element) blockObserver.unobserve(node);
        for (const node of mutation.addedNodes) if (node instanceof Element && !isShell(node)) blockObserver.observe(node);
      }
    }
    docChanged();
  });

  function scheduleFlush(): void {
    clearTimeout(flushTimer);
    flushTimer = setTimeout(() => void flush(), FLUSH_IDLE_MS);
  }

  // Each call takes its batch now, under the width in effect now, and sends it after the one before it.
  function flush(): Promise<void> {
    clearTimeout(flushTimer);
    const previous = flushing ?? Promise.resolve();
    if (width === 0 || model.dirtySize() === 0) return previous;
    const batch = model.takeDirty();
    const sentWidth = width;
    const send = previous.then(async () => {
      for (let from = 0; from < batch.sids.length; from += MAX_BATCH) {
        const slice = {
          sids: batch.sids.slice(from, from + MAX_BATCH),
          hashes: batch.hashes.slice(from, from + MAX_BATCH),
          heights: batch.heights.slice(from, from + MAX_BATCH),
        };
        try {
          await putHeights(noteId, profile, sentWidth, slice);
        } catch {
          // A failed batch is dropped. The next fill measures it again.
        }
      }
    });
    flushing = send;
    void send.then(() => {
      if (flushing === send) flushing = null;
    });
    return send;
  }

  function nodesOfDoc(): readonly PMNode[] {
    return view.state.doc.content.content;
  }

  function docChanged(): void {
    if (destroyed) return;
    const doc = view.state.doc;
    if (!started) {
      // Blocks arriving during a chunked mount are read once, when the load has finished.
      lastDoc = doc;
      maybeStart();
      return;
    }
    if (doc === lastDoc) return;
    lastDoc = doc;
    model.setNodes(nodesOfDoc());
    const changed = model.takeChanged();
    if (changed.length === 0) return;
    retries = 0;
    if (sampleClasses(changed)) writeAll();
    else writeIndices(changed);
    // Measuring a block makes the browser lay the page out, so an edited block waits until typing pauses.
    filled = false;
    clearTimeout(editTimer);
    editTimer = setTimeout(scheduleFill, EDIT_SETTLE_MS);
  }

  // Stored heights are matched by block hash. Hashing a long note in one go holds up the page, so it is done in short slices first.
  async function hashBlocks(stale: () => boolean): Promise<void> {
    let until = performance.now() + HASH_SLICE_MS;
    for (const node of nodesOfDoc()) {
      blockHash(node);
      if (performance.now() < until) continue;
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (stale()) return;
      until = performance.now() + HASH_SLICE_MS;
    }
  }

  async function changeWidth(next: number): Promise<void> {
    pendingWidth = null;
    void flush();
    width = next;
    retries = 0;
    const token = (widthToken += 1);
    cancelStart?.();
    cancelStart = null;
    started = false;
    filled = false;
    rowsLoaded = false;
    model.resetForWidth(heightEstimator(registry, next));
    try {
      const rows = await fetchHeights(noteId, profile, next);
      const stale = (): boolean => token !== widthToken || destroyed;
      if (!stale() && rows.sids.length > 0) await hashBlocks(stale);
      if (stale()) return;
      model.loadRows(rows.sids, rows.hashes, rows.heights);
    } catch {
      if (token !== widthToken || destroyed) return;
    }
    // Shells are on screen from the first frame, so they take the stored heights before the idle start.
    if (windowing && aligned()) writeShells(allIndices());
    rowsLoaded = true;
    maybeStart();
  }

  function maybeStart(): void {
    if (started || destroyed || !fontsReady || !rowsLoaded || width === 0) return;
    if (view.state.doc.childCount < options.expectedBlocks || root.children.length !== view.state.doc.childCount) return;
    if (cancelStart) return;
    // After the first paint and the rest of a chunked load, so the setup does not delay what the reader sees.
    cancelStart = whenIdle(
      () => {
        cancelStart = null;
        if (started || destroyed) return;
        if (root.children.length !== view.state.doc.childCount) {
          maybeStart();
          return;
        }
        started = true;
        observeAll();
        model.setNodes(nodesOfDoc());
        model.takeChanged();
        sampleClasses();
        hitsAtStart = model.exactCount();
        writeAll();
        scheduleFill();
      },
      { timeoutMs: 500, fallbackMs: 0 },
    );
  }

  function settleFill(): void {
    filled = true;
    for (const done of fillWaiters) done();
    fillWaiters = [];
  }

  // Blocks that are not live are built as live views for the measuring and let go again, so every block type is measured by its own view.
  function measureLive(todo: readonly number[]): number[] {
    const actions = windowing?.actions;
    if (!actions) return todo.map(() => 0);
    return actions.withLive(todo, () => {
      const elements = root.children;
      return todo.map((i) => {
        const element = elements[i];
        if (!element || isShell(element) || imageUnloaded(element)) return 0;
        return element.getBoundingClientRect().height;
      });
    });
  }

  function fillSlice(): void {
    cancelFill = null;
    clearTimeout(retryTimer);
    if (destroyed || !started || !aligned()) return;
    // The measuring pass swaps blocks, which waits for a composition to end.
    if (windowing && view.composing) {
      scheduleFill();
      return;
    }
    // Swapping blocks would change heights under a held scrollbar thumb. The end of the drag starts the pass again.
    if (windowing?.dragging) return;
    // Each batch blocks the page for a moment, which makes an open dialog feel slow.
    if (isModalOpen()) {
      retryTimer = setTimeout(scheduleFill, MODAL_RETRY_MS);
      return;
    }

    const batch = windowing ? WINDOWED_FILL_BATCH : FILL_BATCH;
    const todo: number[] = [];
    for (const i of model.missing()) {
      if (!gaveUp.has(model.node(i))) todo.push(i);
      if (todo.length === batch) break;
    }
    if (todo.length === 0) {
      const pending = model.missing().length;
      if (pending > 0 && retries < FILL_RETRIES) {
        retries += 1;
        retryTimer = setTimeout(() => {
          for (const i of model.missing()) gaveUp.delete(model.node(i));
          scheduleFill();
        }, FILL_RETRY_MS);
        return;
      }
      settleFill();
      return;
    }

    const elements = root.children;
    const measured: number[] = [];
    let heights: number[];
    if (windowing) {
      heights = measureLive(todo);
    } else {
      paused(() => {
        for (const i of todo) (elements[i] as HTMLElement).style.setProperty('content-visibility', 'visible');
      });
      heights = todo.map((i) => {
        const element = elements[i];
        if (imageUnloaded(element)) return 0;
        return element.getBoundingClientRect().height;
      });
      paused(() => {
        for (const i of todo) (elements[i] as HTMLElement).style.removeProperty('content-visibility');
      });
    }
    todo.forEach((i, k) => {
      if (heights[k] > 0) {
        model.record(i, heights[k]);
        measured.push(i);
      } else {
        gaveUp.add(model.node(i));
      }
    });
    writeIndices(measured);
    if (measured.length > 0) scheduleFlush();
    scheduleFill();
  }

  function scheduleFill(): void {
    if (cancelFill || destroyed) return;
    filled = false;
    cancelFill = whenIdle(fillSlice, { timeoutMs: 400, fallbackMs: 30 });
  }

  function compare(): HeightComparison | null {
    if (!aligned() || model.count === 0) return null;
    const elements = root.children;
    const base = elements[0].getBoundingClientRect().top;
    let maxDeviation = 0;
    let worstIndex = 0;
    for (let i = 0; i < model.count; i += 1) {
      const deviation = Math.abs(elements[i].getBoundingClientRect().top - base - model.offsetOf(i));
      if (deviation > maxDeviation) {
        maxDeviation = deviation;
        worstIndex = i;
      }
    }
    return { blocks: model.count, exact: model.exactCount(), maxDeviation, worstIndex };
  }

  structure.observe(root, { childList: true });
  widthObserver.observe(root);
  if (typeof document !== 'undefined' && 'fonts' in document) {
    void document.fonts.ready.then(() => {
      fontsReady = true;
      maybeStart();
    });
  } else {
    fontsReady = true;
  }

  return {
    model,
    flush,
    docChanged,
    noteSaved() {
      void flush();
    },
    fill() {
      if (filled) return Promise.resolve();
      return new Promise<void>((resolve) => {
        fillWaiters.push(resolve);
        scheduleFill();
      });
    },
    compare,
    stats: () => ({
      width,
      blocks: model.count,
      exact: model.exactCount(),
      hitsAtStart,
      dirty: model.dirtySize(),
      filled,
    }),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      cancelFill?.();
      cancelStart?.();
      clearTimeout(retryTimer);
      clearTimeout(flushTimer);
      clearTimeout(widthTimer);
      clearTimeout(editTimer);
      stopDragWatch?.();
      blockObserver.disconnect();
      widthObserver.disconnect();
      structure.disconnect();
      for (const done of fillWaiters) done();
      fillWaiters = [];
    },
  };
}
