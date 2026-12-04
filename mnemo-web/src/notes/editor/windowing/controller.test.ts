// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildNoteEditState } from '../../edit/build-edit-state';
import { block, resetFixtureIds, span } from '../mapper/fixtures';
import { mountEditor } from '../view/mount';
import { domObserverOf } from './dom-observer';
import { liveStateOf } from './live-plugin';
import { windowIndices } from './live-set';

const engine = vi.hoisted(() => ({ name: 'chromium' }));
vi.mock('@/lib/engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/engine')>()),
  resolveRenderEngine: () => engine.name,
}));

const PITCH = 38;
const VIEWPORT = 600;

interface Fixture {
  readonly view: ReturnType<typeof mountEditor>['view'];
  destroy(): void;
  readonly scroller: HTMLElement;
  readonly ctx: NonNullable<ReturnType<typeof liveStateOf>>['ctx'];
  scrollTo(top: number): void;
}

// jsdom has no layout, so the scroller and the editor report the rects a laid out page would.
function mount(count: number): Fixture {
  resetFixtureIds();
  const built = buildNoteEditState(
    Array.from({ length: count }, (_, i) => block('Text', [span(`line ${String(i)}`)])),
    undefined,
    { windowing: true },
  );
  if (!built.ok) throw new Error('fixture did not build');
  const scroller = document.body.appendChild(document.createElement('div'));
  scroller.style.overflowY = 'auto';
  const host = scroller.appendChild(document.createElement('div'));
  Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: VIEWPORT });
  let scrollTop = 0;
  Object.defineProperty(scroller, 'scrollTop', { configurable: true, get: () => scrollTop, set: (v: number) => (scrollTop = v) });
  scroller.getBoundingClientRect = () => new DOMRect(0, 0, 800, VIEWPORT);
  const mounted = mountEditor({ mount: host, state: built.state, registry: built.registry, reserveHeights: true, chunkThreshold: 100000 });
  open.push(mounted);
  // The editor starts 100px below the top of the scroll content.
  mounted.view.dom.getBoundingClientRect = () => new DOMRect(0, 100 - scrollTop, 700, count * PITCH);
  return {
    view: mounted.view,
    destroy: () => mounted.destroy(),
    scroller,
    ctx: liveStateOf(mounted.view.state)!.ctx,
    scrollTo(top) {
      scrollTop = top;
      scroller.dispatchEvent(new Event('scroll'));
    },
  };
}

// Blocks laid out from the model, except that a live block is 20px taller than its shell.
function layOut(f: Fixture): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this === f.scroller) return new DOMRect(0, 0, 800, VIEWPORT);
    const editorTop = 100 - f.scroller.scrollTop;
    if (this === f.view.dom) return new DOMRect(0, editorTop, 700, 0);
    const index = Array.prototype.indexOf.call(f.view.dom.children, this);
    if (index < 0) return new DOMRect();
    let top = editorTop;
    for (let i = 0; i < index; i += 1) top += blockHeight(f.view.dom.children[i]);
    return new DOMRect(0, top, 700, blockHeight(this));
  });
}
const blockHeight = (el: Element) => (el.hasAttribute('data-shell') ? PITCH : PITCH + 20);

const isShell = (f: Fixture, i: number) => f.view.dom.children[i].hasAttribute('data-shell');

let clock = 0;

beforeEach(() => {
  engine.name = 'chromium';
  // Half a second passes between reads, so two scripted jumps never look like one drag.
  clock = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => (clock += 500));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});

const open: ReturnType<typeof mountEditor>[] = [];

afterEach(() => {
  for (const editor of open.splice(0)) editor.destroy();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('windowing controller', () => {
  it('makes the blocks under the viewport live when the scroller moves', () => {
    const f = mount(400);
    expect(isShell(f, 200)).toBe(true);
    f.scrollTo(200 * PITCH + 100);
    expect(isShell(f, 200)).toBe(false);
    expect(isShell(f, 300)).toBe(true);
    f.scrollTo(300 * PITCH + 100);
    expect(isShell(f, 200)).toBe(true);
    expect(isShell(f, 300)).toBe(false);
  });

  it('makes a shell live when the pointer reaches it', () => {
    const f = mount(400);
    const shell = f.view.dom.children[350];
    expect(shell.hasAttribute('data-shell')).toBe(true);
    shell.dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(isShell(f, 350)).toBe(false);
  });

  it('waits for a composition to end before it changes the live blocks', () => {
    vi.useFakeTimers();
    try {
      const f = mount(400);
      (f.view as unknown as { input: { composing: boolean } }).input.composing = true;
      f.scrollTo(200 * PITCH + 100);
      expect(isShell(f, 200)).toBe(true);
      (f.view as unknown as { input: { composing: boolean } }).input.composing = false;
      f.view.dom.dispatchEvent(new Event('compositionend', { bubbles: true }));
      vi.advanceTimersByTime(200);
      expect(isShell(f, 200)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('realizes a block and scrolls to it from the stored heights', () => {
    const f = mount(400);
    f.ctx.actions!.realize(250, { scroll: true });
    expect(isShell(f, 250)).toBe(false);
    // The block is below the fold, so the scroller moves until its bottom edge is visible.
    expect(f.scroller.scrollTop).toBeGreaterThan(200 * PITCH);
  });

  it('names a scroll position by block and finds it again after the heights change', () => {
    const f = mount(400);
    f.scrollTo(100 + f.ctx.model.offsetOf(120) + 10);
    const anchor = f.ctx.actions!.captureAnchor()!;
    expect(anchor.sid).toBe(String(f.view.state.doc.child(120).attrs.sid));
    expect(anchor.offset).toBeCloseTo(10, 5);
    // Every block above grows by 10px.
    for (let i = 0; i < 120; i += 1) f.ctx.model.record(i, 40);
    const top = f.ctx.actions!.scrollTopFor(anchor)!;
    expect(top).toBeCloseTo(100 + f.ctx.model.offsetOf(120) + 10, 5);
  });

  it('keeps the stored window in step with the viewport after the heights change', () => {
    const f = mount(400);
    const rangeAt = (top: number) => ({ top: top - 100 - VIEWPORT * 1.5, bottom: top - 100 + VIEWPORT * 2.5 });
    const windowAt = (top: number) => windowIndices(f.ctx.model, rangeAt(top), f.ctx.windowStep);
    const start = 300 * PITCH;
    f.scrollTo(start);
    const first = windowAt(start);
    // The blocks above lose 12px each. Some later scroll offset names the window the first one did.
    for (let i = 0; i < 300; i += 1) f.ctx.model.record(i, PITCH - 12);
    let top = start;
    while (top > 0 && (windowAt(top)[0] !== first[0] || windowAt(top)[1] !== first[1])) top -= 1;
    expect(top).toBeGreaterThan(0);
    f.scrollTo(top);
    expect(windowIndices(f.ctx.model, liveStateOf(f.view.state)!.range, f.ctx.windowStep)).toEqual(windowAt(top));
  });

  it('stops listening and gives the scroller its anchoring back when it is destroyed', () => {
    engine.name = 'webkit';
    const f = mount(400);
    expect(f.scroller.style.overflowAnchor).toBe('none');
    const removed = vi.spyOn(f.scroller, 'removeEventListener');
    const update = vi.spyOn(f.view, 'updateState');
    f.destroy();
    expect(removed).toHaveBeenCalledWith('scroll', expect.any(Function));
    expect(f.scroller.style.overflowAnchor).toBe('');
    expect(f.ctx.actions).toBeNull();
    f.scrollTo(5000);
    expect(update).not.toHaveBeenCalled();
  });

  it('flushes the DOM observer before it changes the live blocks', () => {
    const f = mount(400);
    vi.spyOn(f.view, 'hasFocus').mockReturnValue(true);
    const flush = vi.spyOn(domObserverOf(f.view)!, 'flush');
    const update = vi.spyOn(f.view, 'updateState');
    f.scrollTo(200 * PITCH + 100);
    expect(flush).toHaveBeenCalled();
    expect(update).toHaveBeenCalled();
    expect(flush.mock.invocationCallOrder[0]).toBeLessThan(update.mock.invocationCallOrder[0]);
  });

  describe('while a composition is running', () => {
    const compose = (f: Fixture, on: boolean) => {
      (f.view as unknown as { input: { composing: boolean } }).input.composing = on;
    };

    it('leaves the blocks alone for a pointer, a realize and a measuring pass', () => {
      vi.useFakeTimers();
      try {
        const f = mount(400);
        compose(f, true);
        f.view.dom.children[350].dispatchEvent(new Event('pointerover', { bubbles: true }));
        f.ctx.actions!.realize(250);
        const seen = f.ctx.actions!.withLive([300], () => isShell(f, 300));
        expect(seen).toBe(true);
        expect(isShell(f, 350)).toBe(true);
        expect(isShell(f, 250)).toBe(true);
        compose(f, false);
        f.view.dom.dispatchEvent(new Event('compositionend', { bubbles: true }));
        vi.advanceTimersByTime(200);
        expect(isShell(f, 350)).toBe(false);
        expect(isShell(f, 250)).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('while the scrollbar thumb is held', () => {
    function grab(f: Fixture): void {
      Object.defineProperty(f.scroller, 'offsetWidth', { configurable: true, value: 810 });
      Object.defineProperty(f.scroller, 'clientWidth', { configurable: true, value: 800 });
      f.scroller.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 805, button: 0 }));
    }
    const release = () => window.dispatchEvent(new Event('pointerup'));

    it('widens the window only on the side the scroll is heading to, and restores it at the end', () => {
      const f = mount(400);
      grab(f);
      expect(f.ctx.dragging).toBe(true);
      f.scrollTo(200 * PITCH + 100);
      const centre = f.ctx.model.indexAt(200 * PITCH);
      expect(isShell(f, centre)).toBe(false);
      expect(isShell(f, f.ctx.model.indexAt(200 * PITCH + 100 + VIEWPORT) + 2)).toBe(false);
      // Behind the viewport the blocks stay shells until the drag ends.
      expect(isShell(f, centre - 25)).toBe(true);
      release();
      expect(f.ctx.dragging).toBe(false);
      expect(isShell(f, centre - 25)).toBe(false);
    });

    it('turns scroll anchoring off for the drag and gives it back after', () => {
      const f = mount(400);
      grab(f);
      expect(f.scroller.style.overflowAnchor).toBe('none');
      release();
      expect(f.scroller.style.overflowAnchor).toBe('');
    });

    it('holds the total height with a spacer until the drag ends', () => {
      const f = mount(400);
      grab(f);
      const beside = f.view.dom.parentElement!;
      expect(beside.children.length).toBe(2);
      expect(beside.children[1].hasAttribute('data-windowing')).toBe(false);
      release();
      expect(beside.children.length).toBe(1);
    });

    it('does not move the position by hand on an engine without native anchoring', () => {
      engine.name = 'webkit';
      const f = mount(400);
      layOut(f);
      f.scrollTo(300 * PITCH);
      grab(f);
      // Heading up, the blocks above the viewport are made live and 20px taller.
      f.scrollTo(150 * PITCH);
      expect(isShell(f, f.ctx.model.indexAt(150 * PITCH - 100 - VIEWPORT / 2))).toBe(false);
      expect(f.scroller.scrollTop).toBe(150 * PITCH);
      release();
    });

    it('ends a drag that is torn down and gives anchoring back', () => {
      const f = mount(400);
      grab(f);
      expect(f.scroller.style.overflowAnchor).toBe('none');
      f.destroy();
      expect(f.ctx.dragging).toBe(false);
      expect(f.scroller.style.overflowAnchor).toBe('');
    });

    it('keeps anchoring off after the drag on an engine that anchors by hand', () => {
      engine.name = 'webkit';
      const f = mount(400);
      grab(f);
      release();
      expect(f.scroller.style.overflowAnchor).toBe('none');
    });
  });

  describe('on an engine without native scroll anchoring', () => {

    it('corrects the scroll position when blocks above the viewport change height in a swap', () => {
      engine.name = 'webkit';
      const f = mount(400);
      layOut(f);
      const top = 150 * PITCH;
      f.scroller.scrollTop = top;
      const index = f.ctx.model.indexAt(top - 100);
      const before = f.view.dom.children[index].getBoundingClientRect().top;
      f.scroller.dispatchEvent(new Event('scroll'));
      expect(isShell(f, f.ctx.model.indexAt(top - 100 - VIEWPORT))).toBe(false);
      expect(f.scroller.scrollTop).not.toBe(top);
      expect(f.view.dom.children[index].getBoundingClientRect().top).toBeCloseTo(before, 5);
    });

    it('does not move the position on an engine that anchors natively', () => {
      const f = mount(400);
      layOut(f);
      const top = 150 * PITCH;
      f.scroller.scrollTop = top;
      f.scroller.dispatchEvent(new Event('scroll'));
      expect(f.scroller.scrollTop).toBe(top);
    });
  });
});
