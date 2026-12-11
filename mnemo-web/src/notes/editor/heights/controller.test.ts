// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { Node as PMNode } from 'prosemirror-model';
import { buildNoteEditState } from '../../edit/build-edit-state';
import { block, resetFixtureIds, span } from '../mapper/fixtures';
import { mountEditor, type MountedEditor } from '../view/mount';
import { blockHash } from './hash';

const api = vi.hoisted(() => ({
  MAX_BATCH: 20000,
  fetchHeights: vi.fn(),
  putHeights: vi.fn(),
}));
vi.mock('./api', () => api);

const modal = vi.hoisted(() => ({ open: false }));
vi.mock('@/lib/modal-open', () => ({ isModalOpen: () => modal.open }));

const { attachHeightCache } = await import('./controller');

const observers: ResizeObserverCallback[] = [];

class FakeResizeObserver {
  constructor(callback: ResizeObserverCallback) {
    observers.push(callback);
  }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

const mounted: MountedEditor[] = [];

function mountNote(count: number) {
  resetFixtureIds();
  const built = buildNoteEditState(Array.from({ length: count }, (_, i) => block('Text', [span(`line ${String(i)}`)])));
  if (!built.ok) throw new Error('fixture did not build');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const editor = mountEditor({ mount: host, state: built.state, registry: built.registry, reserveHeights: true });
  mounted.push(editor);
  const nodes: PMNode[] = [];
  editor.view.state.doc.forEach((child) => nodes.push(child));
  for (const element of editor.view.dom.children) {
    vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({ height: 40, top: 0, bottom: 40 } as DOMRect);
  }
  return { editor, nodes, registry: built.registry };
}

function announceWidth(width: number): void {
  // The second observer made by the cache watches the column width.
  observers[1]([{ contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver);
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  observers.length = 0;
  api.fetchHeights.mockReset();
  api.putHeights.mockReset();
  api.MAX_BATCH = 20000;
  api.putHeights.mockResolvedValue(undefined);
});

afterEach(() => {
  for (const editor of mounted.splice(0)) {
    const host = editor.view.dom.parentElement;
    editor.destroy();
    host?.remove();
  }
  vi.unstubAllGlobals();
});

describe('attachHeightCache', () => {
  it('writes stored heights into contain-intrinsic-size', async () => {
    const { editor, nodes, registry } = mountNote(3);
    api.fetchHeights.mockResolvedValue({
      sids: nodes.map((n) => n.attrs.sid as string),
      hashes: nodes.map((n) => blockHash(n)),
      heights: [26.5, 52.75, 80],
    });
    const cache = attachHeightCache({ view: editor.view, noteId: 'n1', registry, expectedBlocks: 3 });

    announceWidth(720);

    await vi.waitFor(() => {
      expect(cache.stats().hitsAtStart).toBe(3);
    });
    const written = [...editor.view.dom.children].map((el) => (el as HTMLElement).style.getPropertyValue('contain-intrinsic-size'));
    expect(written).toEqual(['auto 26.5px', 'auto 52.75px', 'auto 80px']);
    expect(api.fetchHeights).toHaveBeenCalledWith('n1', expect.any(Number), 720);
    cache.destroy();
  });

  it('stops hashing when the note closes', async () => {
    const { editor, nodes, registry } = mountNote(3);
    api.fetchHeights.mockResolvedValue({ sids: nodes.map((n) => n.attrs.sid as string), hashes: nodes.map((n) => blockHash(n)), heights: [10, 10, 10] });
    const cache = attachHeightCache({ view: editor.view, noteId: 'n1', registry, expectedBlocks: 3 });
    // Every clock read is past the slice and the hashing yields after each block. The note closes during the first
    // yield.
    let reads = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => {
      reads += 1;
      if (reads === 2) cache.destroy();
      return reads * 100;
    });

    announceWidth(720);
    await vi.waitFor(() => expect(reads).toBeGreaterThan(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(cache.model.exactCount()).toBe(0);
    clock.mockRestore();
  });

  it('waits with the measuring while a dialog is open', async () => {
    const { editor, registry } = mountNote(3);
    api.fetchHeights.mockResolvedValue({ sids: [], hashes: [], heights: [] });
    modal.open = true;
    onTestFinished(() => {
      modal.open = false;
    });
    const cache = attachHeightCache({ view: editor.view, noteId: 'n1', registry, expectedBlocks: 3 });
    announceWidth(720);
    const done = cache.fill();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(cache.model.exactCount()).toBe(0);

    modal.open = false;
    await done;
    expect(cache.model.exactCount()).toBe(3);
    cache.destroy();
  });

  it('measures blocks with no stored height and sends them once', async () => {
    const { editor, nodes, registry } = mountNote(3);
    api.fetchHeights.mockResolvedValue({ sids: [], hashes: [], heights: [] });
    const cache = attachHeightCache({ view: editor.view, noteId: 'n1', registry, expectedBlocks: 3 });

    announceWidth(720);
    await cache.fill();
    await cache.flush();

    expect(api.putHeights).toHaveBeenCalledTimes(1);
    const [noteId, , width, rows] = api.putHeights.mock.calls[0] as [string, number, number, { sids: string[]; hashes: number[]; heights: number[] }];
    expect(noteId).toBe('n1');
    expect(width).toBe(720);
    expect(rows.sids).toEqual(nodes.map((n) => n.attrs.sid));
    expect(rows.hashes).toEqual(nodes.map((n) => blockHash(n)));
    expect(rows.heights).toEqual([40, 40, 40]);

    await cache.flush();
    expect(api.putHeights).toHaveBeenCalledTimes(1);
    cache.destroy();
  });

  it('drops a batch that failed to send', async () => {
    const { editor, registry } = mountNote(2);
    api.fetchHeights.mockResolvedValue({ sids: [], hashes: [], heights: [] });
    api.putHeights.mockRejectedValue(new Error('offline'));
    const cache = attachHeightCache({ view: editor.view, noteId: 'n1', registry, expectedBlocks: 2 });

    announceWidth(720);
    await cache.fill();
    await cache.flush();
    await cache.flush();

    expect(api.putHeights).toHaveBeenCalledTimes(1);
    cache.destroy();
  });

  it('opens on estimates when the rows cannot be read', async () => {
    const { editor, registry } = mountNote(2);
    api.fetchHeights.mockRejectedValue(new Error('offline'));
    const cache = attachHeightCache({ view: editor.view, noteId: 'n1', registry, expectedBlocks: 2 });

    announceWidth(720);
    await cache.fill();

    expect(cache.stats()).toMatchObject({ blocks: 2, exact: 2, hitsAtStart: 0 });
    cache.destroy();
  });

  it('refetches rows when the column width changes', async () => {
    const { editor, registry } = mountNote(2);
    api.fetchHeights.mockResolvedValue({ sids: [], hashes: [], heights: [] });
    const cache = attachHeightCache({ view: editor.view, noteId: 'n1', registry, expectedBlocks: 2 });

    announceWidth(720);
    await cache.fill();
    announceWidth(640);
    await vi.waitFor(() => {
      expect(api.fetchHeights.mock.calls.map((call) => call[2])).toEqual([720, 640]);
    });
    cache.destroy();
  });

  it('sends heights measured at the old width under that width and measures again at the new one', async () => {
    const { editor, registry } = mountNote(2);
    let release: () => void = () => undefined;
    api.fetchHeights.mockResolvedValueOnce({ sids: [], hashes: [], heights: [] });
    api.fetchHeights.mockReturnValueOnce(
      new Promise((resolve) => {
        release = () => resolve({ sids: [], hashes: [], heights: [] });
      }),
    );
    const cache = attachHeightCache({ view: editor.view, noteId: 'n1', registry, expectedBlocks: 2 });

    announceWidth(720);
    await cache.fill();
    expect(cache.model.missing()).toEqual([]);

    announceWidth(640);
    await vi.waitFor(() => {
      expect(api.fetchHeights).toHaveBeenCalledTimes(2);
    });
    expect(cache.model.missing().length).toBe(2);
    expect(cache.model.dirtySize()).toBe(0);
    expect(api.putHeights.mock.calls.map((call) => call[2])).toEqual([720]);

    release();
    await cache.fill();
    await cache.flush();
    expect(api.putHeights.mock.calls.map((call) => call[2])).toEqual([720, 640]);
    cache.destroy();
  });

  it('measures only the last width of a quick run of sizes', async () => {
    const { editor, registry } = mountNote(2);
    api.fetchHeights.mockResolvedValue({ sids: [], hashes: [], heights: [] });
    const cache = attachHeightCache({ view: editor.view, noteId: 'n1', registry, expectedBlocks: 2 });

    announceWidth(720);
    await cache.fill();
    announceWidth(700);
    announceWidth(680);
    announceWidth(660);
    await vi.waitFor(() => {
      expect(api.fetchHeights).toHaveBeenCalledTimes(2);
    });
    await new Promise((resolve) => setTimeout(resolve, 400));

    expect(api.fetchHeights.mock.calls.map((call) => call[2])).toEqual([720, 660]);
    cache.destroy();
  });

  it('sends batches in order and splits one above the limit', async () => {
    const { editor, registry } = mountNote(2);
    api.fetchHeights.mockResolvedValue({ sids: [], hashes: [], heights: [] });
    const order: string[] = [];
    api.putHeights.mockImplementation(async (_n: string, _p: number, w: number, rows: { sids: string[] }) => {
      order.push(`${String(w)}:${String(rows.sids.length)}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
    const cache = attachHeightCache({ view: editor.view, noteId: 'n1', registry, expectedBlocks: 2 });
    announceWidth(720);
    await cache.fill();

    const first = cache.flush();
    cache.model.record(0, 55);
    const second = cache.flush();
    await Promise.all([first, second]);

    expect(order).toEqual(['720:2', '720:1']);
    cache.destroy();
  });

  it('splits a batch larger than the limit into slices', async () => {
    api.MAX_BATCH = 2;
    const { editor, registry } = mountNote(3);
    api.fetchHeights.mockResolvedValue({ sids: [], hashes: [], heights: [] });
    const cache = attachHeightCache({ view: editor.view, noteId: 'n1', registry, expectedBlocks: 3 });
    announceWidth(720);
    await cache.fill();
    await cache.flush();

    expect(api.putHeights.mock.calls.map((call) => (call[3] as { sids: string[] }).sids.length)).toEqual([2, 1]);
    cache.destroy();
  });

  it('pauses the editor observer around the fill and leaves the document alone', async () => {
    const { editor, registry } = mountNote(3);
    const control = (editor.view as unknown as { domObserver: { stop(): void; start(): void } }).domObserver;
    const stop = vi.spyOn(control, 'stop');
    const start = vi.spyOn(control, 'start');
    const dispatch = vi.spyOn(editor.view, 'dispatch');
    const before = editor.view.state.doc;
    api.fetchHeights.mockResolvedValue({ sids: [], hashes: [], heights: [] });
    const cache = attachHeightCache({ view: editor.view, noteId: 'n1', registry, expectedBlocks: 3 });

    announceWidth(720);
    await cache.fill();

    expect(stop).toHaveBeenCalled();
    expect(start).toHaveBeenCalledTimes(stop.mock.calls.length);
    expect(dispatch).not.toHaveBeenCalled();
    expect(editor.view.state.doc).toBe(before);
    for (const element of editor.view.dom.children) {
      expect((element as HTMLElement).style.getPropertyValue('content-visibility')).toBe('');
    }
    cache.destroy();
  });

  it('records a block the observer reports when it is inside the visible area', async () => {
    const { editor, registry } = mountNote(2);
    api.fetchHeights.mockResolvedValue({ sids: [], hashes: [], heights: [] });
    const cache = attachHeightCache({ view: editor.view, noteId: 'n1', registry, expectedBlocks: 2 });
    announceWidth(720);
    await cache.fill();
    const [seen, hidden] = [...editor.view.dom.children] as HTMLElement[];
    vi.spyOn(seen, 'getBoundingClientRect').mockReturnValue({ top: 10, bottom: 70, height: 60 } as DOMRect);
    vi.spyOn(hidden, 'getBoundingClientRect').mockReturnValue({ top: 5000, bottom: 5060, height: 60 } as DOMRect);
    await cache.flush();
    vi.stubGlobal('innerHeight', 800);

    const entry = (target: Element, blockSize: number) =>
      ({ target, borderBoxSize: [{ blockSize }] }) as unknown as ResizeObserverEntry;
    observers[0]([entry(seen, 61), entry(hidden, 62)], {} as ResizeObserver);

    expect(cache.model.height(0)).toBe(61);
    expect(cache.model.height(1)).toBe(40);
    expect(seen.style.getPropertyValue('contain-intrinsic-size')).toBe('auto 61px');
    expect(cache.model.dirtySize()).toBe(1);
    cache.destroy();
  });

  it('leaves an edited block to be measured after typing pauses', async () => {
    const { editor, registry } = mountNote(2);
    api.fetchHeights.mockResolvedValue({ sids: [], hashes: [], heights: [] });
    const cache = attachHeightCache({ view: editor.view, noteId: 'n1', registry, expectedBlocks: 2 });
    announceWidth(720);
    await cache.fill();
    const first = editor.view.dom.children[0];
    const reads = vi.mocked(first.getBoundingClientRect);
    reads.mockClear();

    editor.view.dispatch(editor.view.state.tr.insertText('x', 1));
    cache.docChanged();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(cache.model.missing()).toContain(0);
    expect(reads).not.toHaveBeenCalled();

    await cache.fill();
    expect(cache.model.missing()).not.toContain(0);
    cache.destroy();
  });
});
