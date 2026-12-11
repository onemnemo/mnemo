import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';
import { whenIdle } from '@/lib/idle';
import type { BlockRegistry } from '../registry/build';
import { heightEstimator, NOTE_CONTENT_WIDTH, writeReservedHeight } from '../view/reserved-height';
import { fetchHeights, MAX_BATCH, putHeights } from './api';
import type { Margins } from './gaps';
import { effectiveMargins, verticalChrome } from './margins';
import { HeightModel } from './model';
import { heightProfile } from './profile';

const FILL_BATCH = 100;
const FILL_RETRIES = 4;
const FILL_RETRY_MS = 1000;
const FLUSH_IDLE_MS = 5000;
const WIDTH_SETTLE_MS = 250;
const EDIT_SETTLE_MS = 600;

// Layout works in 1/64 px and drops the remainder. The value is written on that grid.
const onLayoutGrid = (value: number): number => Math.round(value * 64) / 64;

export interface HeightCacheOptions {
  readonly view: EditorView;
  readonly noteId: string;
  readonly registry: BlockRegistry;
  /** How many top-level blocks the note will have once a chunked mount has finished. */
  readonly expectedBlocks: number;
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

interface ObserverControl {
  stop(): void;
  start(): void;
}

export function attachHeightCache(options: HeightCacheOptions): HeightCache {
  const { view, noteId, registry } = options;
  const root = view.dom;
  const profile = heightProfile();
  const model = new HeightModel({ estimate: heightEstimator(registry, NOTE_CONTENT_WIDTH) });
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
  let indexOf: Map<Element, number> | null = null;
  let flushing: Promise<void> | null = null;
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  let cancelFill: (() => void) | null = null;
  let cancelStart: (() => void) | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let retries = 0;
  let fillWaiters: (() => void)[] = [];

  // ProseMirror treats an attribute change it did not make as an edit unless its observer is paused.
  function paused(run: () => void): void {
    const control = (view as unknown as { domObserver?: ObserverControl }).domObserver;
    control?.stop();
    try {
      run();
    } finally {
      control?.start();
    }
  }

  function aligned(): boolean {
    return root.children.length === model.count;
  }

  // Chromium can settle which blocks it skips a frame later. Only a block inside the visible area is measured.
  function scrollerRect(): DOMRect {
    let node: HTMLElement | null = root.parentElement;
    while (node && !/auto|scroll|hidden/.test(getComputedStyle(node).overflowY)) node = node.parentElement;
    return node ? node.getBoundingClientRect() : new DOMRect(0, 0, window.innerWidth, window.innerHeight);
  }

  function isMeasurable(element: Element, area: DOMRect): boolean {
    const rect = element.getBoundingClientRect();
    return rect.bottom > area.top && rect.top < area.bottom && !imageUnloaded(element);
  }

  function writeIntrinsic(element: HTMLElement, height: number, className: string): void {
    writeReservedHeight(element, onLayoutGrid(Math.max(1, height - (chrome.get(className) ?? 0))));
  }

  function writeIndices(indices: readonly number[]): void {
    if (!aligned()) return;
    const elements = root.children;
    paused(() => {
      for (const i of indices) {
        if (model.isExact(i)) writeIntrinsic(elements[i] as HTMLElement, model.height(i), model.classOf(i));
      }
    });
  }

  function writeAll(): void {
    const all: number[] = [];
    for (let i = 0; i < model.count; i += 1) all.push(i);
    writeIndices(all);
  }

  // Margins and padding are read from one block per layout class. Skipped blocks still have computed styles.
  // After an edit only the changed blocks are checked for a new class.
  function sampleClasses(): boolean {
    if (!aligned()) return false;
    const samples = new Map<string, number>();
    const inner = (i: number): boolean => i > 0 && i < model.count - 1;
    for (let i = 0; i < model.count; i += 1) {
      const name = model.classOf(i);
      if (model.hasMargins(name)) continue;
      const known = samples.get(name);
      if (known === undefined || (!inner(known) && inner(i))) samples.set(name, i);
    }
    if (samples.size === 0) return false;

    const entries: [string, Margins][] = [];
    for (const [name, i] of samples) {
      const element = root.children[i];
      entries.push([name, effectiveMargins(element)]);
      chrome.set(name, verticalChrome(element));
    }
    model.setMargins(entries);
    return true;
  }

  function buildIndex(): Map<Element, number> {
    if (indexOf) return indexOf;
    const map = new Map<Element, number>();
    for (let i = 0; i < root.children.length; i += 1) map.set(root.children[i], i);
    indexOf = map;
    return map;
  }

  function imageUnloaded(element: Element): boolean {
    for (const img of element.querySelectorAll('img')) if (!img.complete) return true;
    return false;
  }

  const blockObserver = new ResizeObserver((entries) => {
    if (destroyed || !started || !aligned()) return;
    const index = buildIndex();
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
    for (const child of root.children) blockObserver.observe(child);
  }

  const structure = new MutationObserver((mutations) => {
    indexOf = null;
    if (started) {
      for (const mutation of mutations) {
        for (const node of mutation.removedNodes) if (node instanceof Element) blockObserver.unobserve(node);
        for (const node of mutation.addedNodes) if (node instanceof Element) blockObserver.observe(node);
      }
    }
    docChanged();
  });

  function scheduleFlush(): void {
    clearTimeout(flushTimer);
    flushTimer = setTimeout(() => void flush(), FLUSH_IDLE_MS);
  }

  // Each call takes its batch and the current width now. It is sent after the batch before it.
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

  function nodesOfDoc(): PMNode[] {
    const nodes: PMNode[] = [];
    view.state.doc.forEach((child) => nodes.push(child));
    return nodes;
  }

  function docChanged(): void {
    if (destroyed) return;
    const doc = view.state.doc;
    if (!started) {
      // Blocks arriving during a chunked mount are read once after the load has finished.
      lastDoc = doc;
      maybeStart();
      return;
    }
    if (doc === lastDoc) return;
    lastDoc = doc;
    const changed = model.setNodes(nodesOfDoc());
    if (changed.length === 0) return;
    retries = 0;
    if (started) {
      if (sampleClasses()) writeAll();
      else writeIndices(changed);
    // Measuring a block makes the browser lay the page out. An edited block therefore waits until typing pauses.
      filled = false;
      clearTimeout(editTimer);
      editTimer = setTimeout(scheduleFill, EDIT_SETTLE_MS);
    }
    maybeStart();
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
      if (token !== widthToken || destroyed) return;
      model.loadRows(rows.sids, rows.hashes, rows.heights);
    } catch {
      if (token !== widthToken || destroyed) return;
    }
    rowsLoaded = true;
    maybeStart();
  }

  function maybeStart(): void {
    if (started || destroyed || !fontsReady || !rowsLoaded || width === 0) return;
    if (view.state.doc.childCount < options.expectedBlocks || root.children.length !== view.state.doc.childCount) return;
    if (cancelStart) return;
    // Runs after the first paint and the rest of a chunked load so the setup does not delay what the reader sees.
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

  function fillSlice(): void {
    cancelFill = null;
    if (destroyed || !started || !aligned()) return;

    const todo: number[] = [];
    for (const i of model.missing()) {
      if (!gaveUp.has(model.node(i))) todo.push(i);
      if (todo.length === FILL_BATCH) break;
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
    paused(() => {
      for (const i of todo) (elements[i] as HTMLElement).style.setProperty('content-visibility', 'visible');
    });
    const heights = todo.map((i) => {
      const element = elements[i];
      if (imageUnloaded(element)) return 0;
      return element.getBoundingClientRect().height;
    });
    paused(() => {
      for (const i of todo) (elements[i] as HTMLElement).style.removeProperty('content-visibility');
    });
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
      blockObserver.disconnect();
      widthObserver.disconnect();
      structure.disconnect();
      for (const done of fillWaiters) done();
      fillWaiters = [];
    },
  };
}
