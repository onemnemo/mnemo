// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Node as PMNode } from 'prosemirror-model';
import { buildNoteEditState } from '../../edit/build-edit-state';
import { block, resetFixtureIds, span } from '../mapper/fixtures';
import { mountEditor, type MountedEditor } from '../view/mount';
import { liveStateOf } from '../windowing/live-plugin';
import { blockHash } from './hash';

const api = vi.hoisted(() => ({
  MAX_BATCH: 20000,
  fetchHeights: vi.fn(),
  putHeights: vi.fn(),
}));
vi.mock('./api', () => api);

const { attachHeightCache } = await import('./controller');

const callbacks: ResizeObserverCallback[] = [];
const observed = new Set<Element>();

class FakeResizeObserver {
  constructor(callback: ResizeObserverCallback) {
    callbacks.push(callback);
  }
  observe(target: Element): void {
    observed.add(target);
  }
  unobserve(target: Element): void {
    observed.delete(target);
  }
  disconnect(): void {}
}

const mounted: MountedEditor[] = [];

function mountNote(count: number) {
  resetFixtureIds();
  const built = buildNoteEditState(
    Array.from({ length: count }, (_, i) => block('Text', [span(`line ${String(i)}`)])),
    undefined,
    { windowing: true },
  );
  if (!built.ok) throw new Error('fixture did not build');
  const host = document.body.appendChild(document.createElement('div'));
  const editor = mountEditor({ mount: host, state: built.state, registry: built.registry, reserveHeights: true, chunkThreshold: 100000 });
  mounted.push(editor);
  const nodes: PMNode[] = [];
  editor.view.state.doc.forEach((child) => nodes.push(child));
  return { editor, nodes, registry: built.registry, ctx: liveStateOf(editor.view.state)!.ctx };
}

const announceWidth = (width: number) =>
  callbacks[callbacks.length - 1]([{ contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver);

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  callbacks.length = 0;
  observed.clear();
  api.fetchHeights.mockReset();
  api.putHeights.mockReset();
  api.putHeights.mockResolvedValue(undefined);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ height: 40, top: 0, bottom: 40 } as DOMRect);
});

afterEach(() => {
  for (const editor of mounted.splice(0)) {
    const host = editor.view.dom.parentElement;
    editor.destroy();
    host?.remove();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// The default of one second is too short on a busy machine.
const WAIT = { timeout: 10_000 };

describe('attachHeightCache with windowing', () => {
  it('sizes shells from the stored rows and leaves them unobserved', async () => {
    const { editor, nodes, registry, ctx } = mountNote(120);
    api.fetchHeights.mockResolvedValue({
      sids: nodes.map((n) => n.attrs.sid as string),
      hashes: nodes.map((n) => blockHash(n)),
      heights: nodes.map((_, i) => 30 + i),
    });
    const cache = attachHeightCache({ view: editor.view, noteId: 'n1', registry, expectedBlocks: 120, windowing: ctx });
    announceWidth(720);

    await vi.waitFor(() => expect(cache.stats().exact).toBe(120), WAIT);
    const shell = editor.view.dom.children[100] as HTMLElement;
    expect(shell.hasAttribute('data-shell')).toBe(true);
    expect(shell.style.height).toBe('130px');
    expect(observed.has(shell)).toBe(false);
    expect(observed.has(editor.view.dom.children[1])).toBe(true);
    cache.destroy();
  });

  it('measures the blocks that have no row by making them live for a moment', async () => {
    const { editor, nodes, registry, ctx } = mountNote(120);
    api.fetchHeights.mockResolvedValue({ sids: [], hashes: [], heights: [] });
    const cache = attachHeightCache({ view: editor.view, noteId: 'n1', registry, expectedBlocks: 120, windowing: ctx });
    announceWidth(720);
    await cache.fill();
    await cache.flush();

    expect(cache.stats().exact).toBe(120);
    const [, , , rows] = api.putHeights.mock.calls[0] as [string, number, number, { sids: string[]; heights: number[] }];
    expect(rows.sids).toEqual(nodes.map((n) => n.attrs.sid));
    expect(rows.heights.every((h) => h === 40)).toBe(true);
    // The blocks went back to shells with the measured height.
    const shell = editor.view.dom.children[100] as HTMLElement;
    expect(shell.hasAttribute('data-shell')).toBe(true);
    expect(shell.style.height).toBe('40px');
    cache.destroy();
  });

  it('leaves the measuring pass until a composition has ended', async () => {
    const { editor, registry, ctx } = mountNote(120);
    api.fetchHeights.mockResolvedValue({ sids: [], hashes: [], heights: [] });
    const input = (editor.view as unknown as { input: { composing: boolean } }).input;
    input.composing = true;
    const cache = attachHeightCache({ view: editor.view, noteId: 'n1', registry, expectedBlocks: 120, windowing: ctx });
    announceWidth(720);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(cache.stats().exact).toBe(0);
    input.composing = false;
    await cache.fill();
    expect(cache.stats().exact).toBe(120);
    cache.destroy();
  });

  it('leaves the measuring pass until the scrollbar thumb is let go', async () => {
    const { editor, registry, ctx } = mountNote(120);
    api.fetchHeights.mockResolvedValue({ sids: [], hashes: [], heights: [] });
    ctx.setDragging(true);
    const cache = attachHeightCache({ view: editor.view, noteId: 'n1', registry, expectedBlocks: 120, windowing: ctx });
    announceWidth(720);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(cache.stats().exact).toBe(0);
    ctx.setDragging(false);
    await vi.waitFor(() => expect(cache.stats().exact).toBe(120), WAIT);
    cache.destroy();
  });

  it('keeps rows measured under the windowed layout apart from the other layout', async () => {
    const { editor, registry, ctx } = mountNote(10);
    api.fetchHeights.mockResolvedValue({ sids: [], hashes: [], heights: [] });
    const cache = attachHeightCache({ view: editor.view, noteId: 'n1', registry, expectedBlocks: 10, windowing: ctx });
    announceWidth(720);
    await vi.waitFor(() => expect(api.fetchHeights).toHaveBeenCalled(), WAIT);
    const windowed = api.fetchHeights.mock.calls[0][1] as number;
    expect(windowed % 1000).toBe(2);
    cache.destroy();
  });
});
