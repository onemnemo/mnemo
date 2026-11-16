// @vitest-environment jsdom

import { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useRowWindow } from './useRowWindow';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let listTop = 0;
const observers: { callback: () => void; observed: Element[] }[] = [];

class FakeObserver {
  entry = { callback: () => {}, observed: [] as Element[] };
  constructor(callback: () => void) {
    this.entry.callback = callback;
    observers.push(this.entry);
  }
  observe(element: Element) {
    this.entry.observed.push(element);
  }
  disconnect() {}
}

let seen = { start: -1, end: -1 };

function Probe() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  seen = useRowWindow({ count: 1000, scrollRef, listRef });
  return (
    <div ref={scrollRef} data-testid="scroll">
      <div data-testid="content">
        <div data-testid="above" />
        <div ref={listRef} />
      </div>
    </div>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('useRowWindow', () => {
  it('draws again when content above the list changes height without a scroll', () => {
    vi.stubGlobal('ResizeObserver', FakeObserver);
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => (run(), 1));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    listTop = 3100;
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const top = this.getAttribute('data-testid') === 'scroll' ? 0 : listTop;
      return { top, left: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: top, toJSON: () => ({}) };
    });
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(<Probe />));
    expect(seen.end).toBe(0);

    const watched = observers.flatMap((entry) => entry.observed).map((el) => el.getAttribute('data-testid'));
    expect(watched).toContain('content');

    listTop = 0;
    act(() => observers.forEach((entry) => entry.callback()));
    expect(seen.end).toBeGreaterThan(0);

    act(() => root.unmount());
    host.remove();
    spy.mockRestore();
  });
});
