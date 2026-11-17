// @vitest-environment jsdom

/**
 * The tab overflow and nested note tooltips. jsdom lays nothing out, so the test supplies the
 * strip width and fires the resize itself.
 */

import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installControllableResizeObserver, type ResizeObserverController } from '@/test/setup';

import { TabStrip, type StripTab } from './TabStrip';

vi.mock('@/i18n/useT', () => ({ useT: () => (_ns: string, key: string) => key }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const tabs: readonly StripTab[] = [
  { id: 'a', title: 'Anatomy', icon: 'file-text', emoji: null },
  { id: 'b', title: 'Biology', icon: 'file-text', emoji: null, parents: ['Anatomy'] },
  { id: 'c', title: 'Cells', icon: 'file-text', emoji: null, parents: ['Anatomy', 'Biology'] },
  { id: 'd', title: 'Dental', icon: 'file-text', emoji: null },
  { id: 'e', title: 'Enzymes', icon: 'file-text', emoji: null },
];

// Room for n tabs and the plus, plus the overflow button when some must wait.
const WIDE = 800;
const NARROW = 28 + 48 + 240;
const MID = 28 + 48 + 480;

let container: HTMLElement;
let root: Root;
let resize: ResizeObserverController;
let width: number;
let selected: string[];
let reordered: [string, number][];

beforeEach(() => {
  width = WIDE;
  selected = [];
  reordered = [];
  resize = installControllableResizeObserver();
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mount(activeId = 'a', list: readonly StripTab[] = tabs): void {
  act(() => {
    root.render(
      <StrictMode>
        <TabStrip
          tabs={list}
          activeId={activeId}
          onSelect={(id) => selected.push(id)}
          onClose={() => {}}
          onCloseScope={() => {}}
          onReorder={(id, index) => reordered.push([id, index])}
          onAdd={() => {}}
        />
      </StrictMode>,
    );
  });
}

const trigger = () => container.querySelector<HTMLElement>('button[aria-label="MoreTabsFormat"]');
const shownIds = () => [...container.querySelectorAll<HTMLElement>('[role="tab"]')].map((el) => el.dataset.tabId);

async function openMenu(): Promise<HTMLElement[]> {
  await act(async () => {
    trigger()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
}

describe('the tab overflow', () => {
  it('stays away while every tab fits at its minimum width', () => {
    mount();
    expect(trigger()).toBeNull();
    expect(shownIds()).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('moves the tabs that do not fit into a button with their count, and back when there is room', () => {
    width = NARROW;
    mount();
    expect(shownIds()).toEqual(['a', 'b']);
    expect(trigger()?.textContent).toBe('+3');

    width = WIDE;
    act(() => resize.trigger(WIDE));
    expect(trigger()).toBeNull();
    expect(shownIds()).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('keeps the active tab in the last visible slot when it came from the overflow', () => {
    width = NARROW;
    mount('d');
    expect(shownIds()).toEqual(['a', 'd']);
    expect(trigger()?.textContent).toBe('+3');
  });

  it('lists only the hidden tabs', async () => {
    width = NARROW;
    mount('a');
    const items = await openMenu();
    expect(items.map((el) => el.textContent?.trim())).toEqual(['Cells', 'Dental', 'Enzymes']);
  });

  it('names the parent only beside a title another hidden tab shares', async () => {
    width = NARROW;
    mount('a', [...tabs, { id: 'f', title: 'Cells', icon: 'file-text', emoji: null, parents: ['Physics'] }]);
    const items = await openMenu();
    expect(items.map((el) => el.textContent?.trim())).toEqual([
      'CellsBiology',
      'Dental',
      'Enzymes',
      'CellsPhysics',
    ]);
  });

  it('activates the chosen hidden tab', async () => {
    width = NARROW;
    mount('a');
    const items = await openMenu();
    await act(async () => items[1].click());
    expect(selected).toEqual(['d']);
  });

  it('never goes below one visible tab', () => {
    width = 10;
    mount('a');
    expect(shownIds()).toEqual(['a']);
    expect(trigger()?.textContent).toBe('+4');
  });

  it('names the count and the tab positions for a screen reader', () => {
    width = NARROW;
    mount('d');
    expect(trigger()?.getAttribute('aria-label')).toBe('MoreTabsFormat');
    const tabEls = [...container.querySelectorAll<HTMLElement>('[role="tab"]')];
    expect(tabEls.map((el) => el.getAttribute('aria-posinset'))).toEqual(['1', '4']);
    expect(tabEls.map((el) => el.getAttribute('aria-setsize'))).toEqual(['5', '5']);
  });

  it('lists hidden tabs without a close button of their own', async () => {
    width = NARROW;
    mount('a');
    await openMenu();
    expect(document.querySelectorAll('[role="menuitem"] button').length).toBe(0);
  });

  it('has no sideways scroll to speak of', () => {
    width = NARROW;
    mount();
    const bar = container.querySelector<HTMLElement>('[role="tablist"]')!;
    expect(bar.className).not.toContain('overflow-x');
  });

  it('roves the arrows across the visible tabs only', () => {
    width = NARROW;
    mount('b');
    const second = container.querySelector<HTMLElement>('[data-tab-id="b"]')!;
    act(() => {
      second.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    });
    expect(selected).toEqual(['a']);
  });
});

function pointer(type: string, x: number): Event {
  const event = new Event(type) as Event & { clientX: number; clientY: number; pointerId: number };
  event.clientX = x;
  event.clientY = 10;
  event.pointerId = 1;
  return event;
}

/** Drags a tab to the left edge of the tab at `before`, or past the last tab when it is null. */
function dragTo(id: string, before: string | null): void {
  const els = [...container.querySelectorAll<HTMLElement>('[data-tab-id]')];
  els.forEach((el, i) =>
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
      left: i * 100,
      right: i * 100 + 100,
      width: 100,
      top: 0,
      bottom: 34,
      height: 34,
      x: i * 100,
      y: 0,
      toJSON: () => ({}),
    }),
  );
  const from = els.findIndex((el) => el.dataset.tabId === id);
  const to = before === null ? els.length * 100 : els.findIndex((el) => el.dataset.tabId === before) * 100 + 10;
  act(() => {
    els[from].dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 1, pointerType: 'mouse', clientX: from * 100 + 50, clientY: 10 }),
    );
  });
  act(() => void window.dispatchEvent(pointer('pointermove', to)));
  act(() => void window.dispatchEvent(pointer('pointerup', to)));
}

describe('dragging among the visible tabs', () => {
  it('moves a tab to where it was dropped when nothing is swapped in', () => {
    width = NARROW;
    mount('a');
    dragTo('a', null);
    expect(reordered).toEqual([['a', 1]]);
  });

  it('settles a swapped-in active tab first, so the dragged tab stays visible', () => {
    width = NARROW;
    mount('e');
    expect(shownIds()).toEqual(['a', 'e']);
    dragTo('a', null);
    expect(reordered).toEqual([
      ['e', 1],
      ['a', 1],
    ]);
  });

  it('keeps both the dragged tab and the swapped-in tab in the strip after the drop', () => {
    width = MID;
    mount('e');
    expect(shownIds()).toEqual(['a', 'b', 'c', 'e']);
    dragTo('a', 'e');
    expect(reordered).toEqual([
      ['e', 3],
      ['a', 2],
    ]);
  });
});

describe('focus', () => {
  const tabEl = (id: string) => container.querySelector<HTMLElement>(`[data-tab-id="${id}"]`)!;

  it('moves to the active tab when the focused tab leaves the strip', () => {
    width = MID;
    mount('a');
    act(() => tabEl('c').focus());
    mount('e');
    expect(shownIds()).toEqual(['a', 'b', 'c', 'e']);
    width = NARROW;
    act(() => resize.trigger(NARROW));
    expect(shownIds()).toEqual(['a', 'e']);
    expect(document.activeElement).toBe(tabEl('e'));
  });

  it('moves to the active tab when a switch swaps the focused tab out', () => {
    width = NARROW;
    mount('e');
    act(() => tabEl('e').focus());
    mount('c');
    expect(shownIds()).toEqual(['a', 'c']);
    expect(document.activeElement).toBe(tabEl('c'));
  });

  it('lands on a visible neighbour after a close, never a hidden one', () => {
    width = NARROW;
    mount('a');
    act(() => tabEl('b').focus());
    act(() => {
      tabEl('b').dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
    });
    mount('a', tabs.filter((tab) => tab.id !== 'b'));
    expect(document.activeElement).toBe(tabEl('a'));
  });

  it('leaves focus alone when it was not in the strip', () => {
    width = NARROW;
    mount('e');
    const outside = document.createElement('input');
    document.body.append(outside);
    outside.focus();
    mount('c');
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });
});

describe('the close button', () => {
  it('leaves an inactive title its full width and keeps the active tab its own slot', () => {
    mount('a');
    const slot = (id: string) =>
      container.querySelector<HTMLElement>(`[data-tab-id="${id}"] button[aria-label="CloseTabFormat"]`)!.parentElement!;
    expect(slot('b').className).toContain('absolute');
    expect(slot('b').className).toContain('opacity-0');
    expect(slot('a').className).not.toContain('absolute');
  });
});

describe('nested tabs', () => {
  it('show the notes above them in their tooltip and leave a top level tab without one', () => {
    mount();
    const titles = [...container.querySelectorAll<HTMLElement>('[role="tab"]')].map((el) => el.getAttribute('title'));
    expect(titles).toEqual([null, 'Anatomy / Biology', 'Anatomy / Biology / Cells', null, null]);
  });
});
