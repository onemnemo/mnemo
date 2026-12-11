// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachThumbDrag, type ThumbDrag } from './drag';

const VIEWPORT = 600;
let resize: (() => void) | null = null;

function setup() {
  const scroller = document.body.appendChild(document.createElement('div'));
  const editor = scroller.appendChild(document.createElement('div'));
  Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: VIEWPORT });
  Object.defineProperty(scroller, 'offsetWidth', { configurable: true, value: 810 });
  Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 800 });
  let top = 0;
  Object.defineProperty(scroller, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => (top = v) });
  scroller.getBoundingClientRect = () => new DOMRect(0, 0, 810, VIEWPORT);
  let height = 10000;
  editor.getBoundingClientRect = () => new DOMRect(0, 0, 700, height);
  const events = { start: 0, end: 0 };
  const drag = attachThumbDrag({ scroller, editor, onStart: () => (events.start += 1), onEnd: () => (events.end += 1) });
  return {
    scroller,
    editor,
    drag,
    setScrollHeight: (v: number) => Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: v }),
    events,
    setHeight: (v: number) => (height = v),
    scrollTo(v: number) {
      top = v;
      drag.noteScroll();
    },
    press(x: number, target: EventTarget = scroller) {
      const event = new MouseEvent('pointerdown', { bubbles: true, clientX: x, clientY: 100, button: 0 });
      Object.defineProperty(event, 'target', { value: target });
      scroller.dispatchEvent(event);
    },
  };
}

const spacerOf = (scroller: HTMLElement) => scroller.children[1] as HTMLElement | undefined;
let current: ThumbDrag | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        resize = cb;
      }
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  current?.destroy();
  current = null;
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('thumb drag detection', () => {
  it('starts on a press in the scrollbar gutter and ends on release', () => {
    const t = setup();
    current = t.drag;
    t.press(805);
    expect(t.drag.active()).toBe(true);
    expect(t.events.start).toBe(1);
    window.dispatchEvent(new Event('pointerup'));
    expect(t.drag.active()).toBe(false);
    expect(t.events.end).toBe(1);
  });

  it('ignores a press on the content', () => {
    const t = setup();
    current = t.drag;
    t.press(400);
    expect(t.drag.active()).toBe(false);
  });

  it('ends a press whose release never arrived when a move shows no button down', () => {
    const t = setup();
    current = t.drag;
    t.press(805);
    window.dispatchEvent(new MouseEvent('pointermove', { buttons: 0 }));
    expect(t.drag.active()).toBe(false);
  });

  it('takes repeated long scrolls with no input for a drag and ends it when the scroll stops', () => {
    const t = setup();
    current = t.drag;
    vi.advanceTimersByTime(1000);
    t.scrollTo(VIEWPORT * 3);
    expect(t.drag.active()).toBe(false);
    vi.advanceTimersByTime(16);
    t.scrollTo(VIEWPORT * 6);
    expect(t.drag.active()).toBe(true);
    vi.advanceTimersByTime(300);
    expect(t.drag.active()).toBe(false);
  });

  it('does not take a long scroll right after a key, a wheel or a press for a drag', () => {
    const t = setup();
    current = t.drag;
    vi.advanceTimersByTime(1000);
    window.dispatchEvent(new Event('keydown'));
    vi.advanceTimersByTime(100);
    t.scrollTo(VIEWPORT * 3);
    vi.advanceTimersByTime(16);
    t.scrollTo(VIEWPORT * 6);
    expect(t.drag.active()).toBe(false);
  });

  it('does not take two long scrolls for a drag when the total height changed between them', () => {
    const t = setup();
    current = t.drag;
    t.setScrollHeight(10000);
    vi.advanceTimersByTime(1000);
    t.scrollTo(VIEWPORT * 3);
    t.setScrollHeight(12000);
    vi.advanceTimersByTime(16);
    t.scrollTo(VIEWPORT * 6);
    expect(t.drag.active()).toBe(false);
  });

  it('does not open a spacer for a drag taken from scrolling', () => {
    const t = setup();
    current = t.drag;
    vi.advanceTimersByTime(1000);
    t.scrollTo(VIEWPORT * 3);
    vi.advanceTimersByTime(16);
    t.scrollTo(VIEWPORT * 6);
    expect(t.drag.active()).toBe(true);
    expect(spacerOf(t.scroller)).toBeUndefined();
  });

  it('ends a held drag when the window loses focus', () => {
    const t = setup();
    current = t.drag;
    t.press(805);
    window.dispatchEvent(new Event('blur'));
    expect(t.drag.active()).toBe(false);
  });

  it('ends a held drag after the backstop time when no release arrives', () => {
    const t = setup();
    current = t.drag;
    t.press(805);
    vi.advanceTimersByTime(3900);
    expect(t.drag.active()).toBe(true);
    vi.advanceTimersByTime(200);
    expect(t.drag.active()).toBe(false);
  });

  it('does not take a short scroll, or one jump made by script, for a drag', () => {
    const t = setup();
    current = t.drag;
    vi.advanceTimersByTime(1000);
    t.scrollTo(VIEWPORT / 2);
    vi.advanceTimersByTime(16);
    t.scrollTo(VIEWPORT);
    expect(t.drag.active()).toBe(false);
    vi.advanceTimersByTime(1000);
    t.scrollTo(VIEWPORT * 8);
    expect(t.drag.active()).toBe(false);
  });
});

describe('thumb drag spacer', () => {
  it('adds nothing to the total height at the press and is gone at the end', () => {
    const t = setup();
    current = t.drag;
    t.press(805);
    const spacer = spacerOf(t.scroller)!;
    expect(spacer).toBeDefined();
    expect(10000 + parseFloat(spacer.style.height)).toBe(10000);
    window.dispatchEvent(new Event('pointerup'));
    expect(spacerOf(t.scroller)).toBeUndefined();
  });

  it('gives back the height the editor loses, so the total stays constant', () => {
    const t = setup();
    current = t.drag;
    t.press(805);
    t.setHeight(9800);
    resize!();
    expect(spacerOf(t.scroller)!.style.height).toBe('200px');
    t.setHeight(9500);
    resize!();
    expect(spacerOf(t.scroller)!.style.height).toBe('500px');
  });

  it('lets the total grow when the editor grows', () => {
    const t = setup();
    current = t.drag;
    t.press(805);
    t.setHeight(10300);
    resize!();
    expect(spacerOf(t.scroller)!.style.height).toBe('0px');
  });

  it('removes the spacer when destroyed mid drag', () => {
    const t = setup();
    t.press(805);
    t.drag.destroy();
    expect(spacerOf(t.scroller)).toBeUndefined();
  });
});
