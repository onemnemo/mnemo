// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { EditorView } from 'prosemirror-view';

import { buildNoteEditState } from '../edit/build-edit-state';
import { block, span } from '../editor/mapper/fixtures';
import { NoteIndex } from './NoteIndex';
import { railLines, relativeDepths } from './rail-lines';
import type { HeadingEntry } from '../editor/projection/headings';

vi.mock('@/i18n/useT', () => ({ useT: () => (ns: string, key: string) => `${ns}.${key}` }));

let frames: Map<number, FrameRequestCallback>;
let nextFrame: number;
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  frames = new Map();
  nextFrame = 1;
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    frames.set(nextFrame, run);
    return nextFrame++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function renderChip(headingCount: number, paneWidth = 900, subscribe: (listener: () => void) => () => void = () => () => {}) {
  const built = buildNoteEditState(Array.from({ length: headingCount }, (_, i) => block('Heading2', [span(`Section ${String(i)}`)])));
  if (!built.ok) throw new Error('fixture did not build');
  const measured: number[] = [];
  const view = {
    state: built.state,
    coordsAtPos: (pos: number) => {
      measured.push(pos);
      return { top: pos * 10, bottom: pos * 10, left: 0, right: 0 };
    },
  } as unknown as EditorView;
  const scroller = document.createElement('div');
  scroller.getBoundingClientRect = () => ({ top: 1e9 }) as DOMRect;
  const scrollRef = createRef<HTMLElement>() as { current: HTMLElement | null };
  scrollRef.current = scroller;
  const pane = document.createElement('div');
  Object.defineProperty(pane, 'clientWidth', { value: paneWidth });
  Object.defineProperty(pane, 'clientHeight', { value: 700 });
  const paneRef = { current: pane };
  act(() =>
    root.render(
      <NoteIndex view={view} registry={built.registry} scrollRef={scrollRef} paneRef={paneRef} subscribe={subscribe} />,
    ),
  );
  return { scroller, measured, view };
}

describe('NoteIndex scroll tracking', () => {
  it('coalesces a burst of scroll events into one frame of a few measurements', () => {
    const { scroller, measured } = renderChip(500);
    measured.length = 0;

    act(() => {
      for (let i = 0; i < 20; i++) scroller.dispatchEvent(new Event('scroll'));
    });
    expect(frames.size).toBe(1);
    expect(measured).toEqual([]);

    act(() => {
      for (const run of frames.values()) run(0);
    });
    expect(measured.length).toBeGreaterThan(0);
    expect(measured.length).toBeLessThanOrEqual(10);
  });

  it('cancels a pending frame when it unmounts', () => {
    const { scroller } = renderChip(3);
    act(() => scroller.dispatchEvent(new Event('scroll')));
    expect(frames.size).toBe(1);

    act(() => root.unmount());
    root = createRoot(host);
    expect(frames.size).toBe(0);
  });
});

const heading = (level: 1 | 2 | 3 | 4, i: number): HeadingEntry => ({ sid: `h${String(i)}`, pos: i * 10, level, text: `H${String(i)}` });

describe('NoteIndex', () => {
  it('draws nothing until the note has two headings', () => {
    renderChip(1);
    expect(host.querySelector('button')).toBeNull();
  });

  it('draws one rail line per heading in a wide pane', () => {
    renderChip(5);
    expect(host.querySelector('button[aria-label="Notes.IndexChip"]')?.children).toHaveLength(5);
  });

  it('falls back to the chip in a narrow pane', () => {
    renderChip(5, 400);
    expect(host.querySelector('button[aria-label*="Notes.IndexRead"]')).not.toBeNull();
  });

  it('ranks the levels a note uses from the top', () => {
    expect(relativeDepths([heading(2, 0), heading(3, 1), heading(2, 2)])).toEqual([0, 1, 0]);
  });

  it('drops the smallest headings first when the rail has no room', () => {
    const list = [heading(1, 0), heading(2, 1), heading(3, 2), heading(2, 3), heading(3, 4)];
    const depths = relativeDepths(list);
    expect(railLines(list, depths, 5)).toEqual([0, 1, 2, 3, 4]);
    expect(railLines(list, depths, 3)).toEqual([0, 1, 3]);
    expect(railLines(list, depths, 1)).toEqual([0]);
  });
});

describe('NoteIndex refresh', () => {
  it('reads the headings again once edits pause, and stops when it unmounts', () => {
    vi.useFakeTimers();
    try {
      let listener: () => void = () => {};
      const unsubscribe = vi.fn();
      const { view } = renderChip(2, 900, (next) => {
        listener = next;
        return unsubscribe;
      });
      act(() => vi.advanceTimersByTime(2000));
      const rail = () => host.querySelector('button[aria-label="Notes.IndexChip"]');
      expect(rail()?.children).toHaveLength(2);

      const edited = buildNoteEditState(Array.from({ length: 4 }, (_, i) => block('Heading2', [span(`Part ${String(i)}`)])));
      if (!edited.ok) throw new Error('fixture did not build');
      (view as { state: unknown }).state = edited.state;
      act(() => listener());
      expect(rail()?.children).toHaveLength(2);
      act(() => vi.advanceTimersByTime(2000));
      expect(rail()?.children).toHaveLength(4);

      act(() => listener());
      act(() => root.unmount());
      root = createRoot(host);
      expect(unsubscribe).toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
