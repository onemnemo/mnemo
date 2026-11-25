// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { NoteSummaryDto } from '@/api/types';

import { useI18nStore } from '@/i18n/store';

import { NotesOverview } from './NotesOverview';

const mocks = vi.hoisted(() => ({ peek: vi.fn(), toast: vi.fn() }));
vi.mock('@/peek/store', () => ({ openNoteInPeek: mocks.peek }));
vi.mock('@/stores/toast', () => ({ toast: { success: mocks.toast } }));

let container: HTMLElement;
let root: Root;
let client: QueryClient;
let library: NoteSummaryDto[];
let reads: 'fail' | 'succeed' | 'hang';
let posts: unknown[];
let folderPosts: unknown[];
let folderWrite: 'succeed' | 'fail';
const realFetch = globalThis.fetch;

const HOUR = 3_600_000;

function note(id: string, over: Partial<NoteSummaryDto> = {}): NoteSummaryDto {
  return {
    id,
    sid: id,
    ver: 1,
    title: id,
    folderId: null,
    parentNoteId: null,
    order: 0,
    isFavorite: false,
    createdAt: new Date(Date.now() - 100 * HOUR).toISOString(),
    modifiedAt: new Date(Date.now() - 50 * HOUR).toISOString(),
    emoji: null,
    cover: null,
    coverCrop: null,
    tags: [],
    ...over,
  };
}

function ago(hours: number): string {
  return new Date(Date.now() - hours * HOUR).toISOString();
}

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function show(): Promise<void> {
  act(() => root.render(<QueryClientProvider client={client}><NotesOverview /></QueryClientProvider>));
  await settle();
}

const rows = () => Array.from(container.querySelectorAll<HTMLElement>('[role="grid"] [role="row"]')).slice(1);
const link = (index: number) => rows()[index].querySelector('[data-row-link]') as HTMLElement;
const names = () => rows().map((row) => row.querySelector('[role="gridcell"]')?.textContent);
const button = (label: string) =>
  Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes(label)) as HTMLButtonElement;

function type(value: string) {
  const input = container.querySelector('input') as HTMLInputElement;
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  library = [];
  reads = 'succeed';
  posts = [];
  folderPosts = [];
  folderWrite = 'succeed';
  mocks.toast.mockClear();
  window.location.hash = '#/notes';
  mocks.peek.mockClear();
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (init?.method === 'POST' && url.endsWith('/notes')) {
      posts.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ id: 'created' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (init?.method === 'POST' && url.endsWith('/library/folders')) {
      folderPosts.push(JSON.parse(String(init.body)));
      if (folderWrite === 'fail') return new Response('{}', { status: 500, headers: { 'Content-Type': 'application/json' } });
      return new Response(JSON.stringify({ id: 'f2', name: 'NewFolder', parentId: null, order: 1 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (reads === 'hang') return new Promise<Response>(() => {});
    if (reads === 'fail') throw new Error('offline');
    const body = url.endsWith('/notes')
      ? library
      : url.endsWith('/library/folders')
        ? [{ id: 'f1', name: 'Biology', parentId: null, order: 0 }]
        : [];
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  client.clear();
  globalThis.fetch = realFetch;
  window.location.hash = '';
  useI18nStore.setState({ bundle: {} });
});

describe('the notes overview states', () => {
  it('draws skeleton rows while the pages load', async () => {
    reads = 'hang';
    await show();
    expect(container.querySelector('[role="status"]')).not.toBeNull();
    expect(rows()).toHaveLength(0);
  });

  it('says so when the pages could not be read, and reads again on retry', async () => {
    reads = 'fail';
    await show();
    expect(container.textContent).toContain('ListErrorTitle');
    reads = 'succeed';
    library = [note('a')];
    act(() => button('Retry').click());
    await settle();
    expect(container.textContent).not.toContain('ListErrorTitle');
    expect(names()).toEqual(['a']);
  });

  it('offers a new page when there are none', async () => {
    await show();
    expect(container.textContent).toContain('ListEmptyTitle');
    expect(container.querySelector('input')).toBeNull();
    await act(async () => button('NewPage').click());
    await settle();
    expect(posts).toEqual([{}]);
    expect(window.location.hash).toBe('#/notes/created');
  });

  it('says nothing matches a search, and brings the table back when it is cleared', async () => {
    library = [note('alpha'), note('beta')];
    await show();
    type('zzz');
    await settle();
    expect(container.textContent).toContain('OverviewNoMatchTitle');
    expect(rows()).toHaveLength(0);
    type('');
    await settle();
    expect(rows()).toHaveLength(2);
  });
});

describe('the jump back in strip', () => {
  it('stays drawn while a search is typed', async () => {
    library = [note('alpha'), note('beta'), note('gamma')];
    await show();
    expect(container.querySelector('section[aria-label="OverviewJumpBackIn"]')).not.toBeNull();
    type('zzz');
    await settle();
    expect(container.querySelector('section[aria-label="OverviewJumpBackIn"]')).not.toBeNull();
  });

  it('is named in the same style as the toolbar label', async () => {
    library = [note('alpha')];
    await show();
    const strip = container.querySelector('section[aria-label="OverviewJumpBackIn"] h2')!;
    const label = container.querySelector('.ml-auto')!.parentElement!.firstElementChild!;
    expect(strip.className).toBe(label.className);
  });
});

describe('the notes overview table', () => {
  it('shows folder, tags and when each page was edited', async () => {
    library = [
      note('root', { title: '', modifiedAt: ago(1) }),
      note('filed', { folderId: 'f1', tags: ['a', 'b', 'c', 'd', 'e'], modifiedAt: ago(2) }),
      note('child', { folderId: null, parentNoteId: 'filed', modifiedAt: ago(3) }),
    ];
    await show();
    const [root, filed, child] = rows().map((row) => Array.from(row.querySelectorAll('[role="gridcell"]')).map((c) => c.textContent));
    expect(root[0]).toBe('Untitled');
    expect(root[1]).toBe('');
    expect(filed.slice(0, 3)).toEqual(['filed', 'Biology', 'ab+3']);
    expect(child[1]).toBe('Biology');
    expect(container.textContent).not.toContain('OverviewCount_other');
  });

  it('lists the newest first and the three newest above the table', async () => {
    library = [
      note('old', { modifiedAt: ago(90) }),
      note('new', { modifiedAt: ago(1) }),
      note('mid', { modifiedAt: ago(5) }),
      note('mid2', { modifiedAt: ago(9) }),
    ];
    await show();
    expect(names()).toEqual(['new', 'mid', 'mid2', 'old']);
    const strip = container.querySelector('section')!;
    expect(Array.from(strip.querySelectorAll('button')).map((b) => b.textContent)).toEqual([
      expect.stringContaining('new'),
      expect.stringContaining('mid'),
      expect.stringContaining('mid2'),
    ]);
    type('mid');
    await settle();
    expect(container.querySelector('section')).not.toBeNull();
    expect(names()).toEqual(['mid', 'mid2']);
  });

  it('sorts by name from the sort menu', async () => {
    library = [note('b', { modifiedAt: ago(1) }), note('c', { modifiedAt: ago(2) }), note('a', { modifiedAt: ago(3) })];
    await show();
    expect(names()).toEqual(['b', 'c', 'a']);
    await act(async () => {
      const trigger = button('OverviewSortFormat');
      trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, ctrlKey: false }));
      trigger.click();
    });
    const item = Array.from(document.querySelectorAll('[role="menuitemradio"]')).find((el) => el.textContent?.includes('OverviewSortName')) as HTMLElement;
    await act(async () => item.click());
    expect(names()).toEqual(['a', 'b', 'c']);
  });

  it('puts the page and folder totals in the menu footer and the actions in the menu', async () => {
    useI18nStore.setState({
      bundle: { Notes: { OverviewCount_other: '{count} pages', OverviewFolderCount_one: '{count} folder' } },
    });
    library = [note('a'), note('b')];
    await show();
    expect(container.querySelector('header')?.textContent).not.toContain('pages');
    const trigger = container.querySelector('[aria-label="MoreActions"]') as HTMLElement;
    await act(async () => {
      trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, ctrlKey: false }));
      trigger.click();
    });
    const items = Array.from(document.querySelectorAll('[role="menuitem"]')).map((el) => el.textContent);
    expect(items).toEqual(['NewFolder', 'Import']);
    expect(Array.from(document.querySelectorAll('[data-menu-footer] p'), (el) => el.textContent)).toEqual([
      '2 pages',
      '1 folder',
    ]);
  });

  async function chooseMoreItem(label: string): Promise<void> {
    const trigger = container.querySelector('[aria-label="MoreActions"]') as HTMLElement;
    await act(async () => {
      trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, ctrlKey: false }));
      trigger.click();
    });
    const item = Array.from(document.querySelectorAll('[role="menuitem"]')).find((el) => el.textContent === label) as HTMLElement;
    await act(async () => item.click());
    await settle();
  }

  it('creates a folder from the menu and says so', async () => {
    library = [note('a')];
    await show();
    await chooseMoreItem('NewFolder');
    expect(folderPosts).toEqual([{ name: 'NewFolder', parentId: null }]);
    expect(mocks.toast).toHaveBeenCalledWith('OverviewFolderCreated');
  });

  it('stays quiet when the folder could not be created and leaves the error to the app handler', async () => {
    library = [note('a')];
    folderWrite = 'fail';
    await show();
    await chooseMoreItem('NewFolder');
    expect(folderPosts).toHaveLength(1);
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it('orders the toolbar label, search, then sort', async () => {
    library = [note('a')];
    await show();
    const toolbar = container.querySelector('input')!.parentElement!.parentElement!;
    expect(toolbar.firstElementChild?.textContent).toBe('OverviewTable');
    expect(toolbar.querySelector('input')?.getAttribute('placeholder')).toBe('OverviewSearch');
    expect(toolbar.lastElementChild?.textContent).toContain('OverviewSortFormat');
  });

  it('opens a page on click and in the side peek on Alt+click', async () => {
    library = [note('n1')];
    await show();
    act(() => link(0).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true })));
    expect(mocks.peek).toHaveBeenCalledWith('n1');
    expect(window.location.hash).toBe('#/notes');
    act(() => link(0).click());
    expect(window.location.hash).toBe('#/notes/n1');
  });

  it('offers the shared page verbs on right-click, without Rename', async () => {
    library = [note('n1')];
    await show();
    act(() => rows()[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
    const labels = Array.from(document.querySelectorAll('[role="menuitem"]')).map((el) => el.textContent?.trim());
    expect(labels).toEqual([
      'Favourite',
      'OpenInNewTab',
      'PeekOpenInSidePeek',
      'Duplicate',
      'Export',
      'DeleteNote',
    ]);
  });

  it('draws only the rows near the viewport for ten thousand pages', async () => {
    library = Array.from({ length: 10_000 }, (_, i) => note(`p${i}`, { modifiedAt: ago(i / 100) }));
    await show();
    expect(rows().length).toBeGreaterThan(10);
    expect(rows().length).toBeLessThan(80);
    expect(container.querySelector('[role="grid"]')?.getAttribute('aria-rowcount')).toBe('10001');
  });

  it('moves between rows with the arrow keys and keeps one row in the Tab order', async () => {
    library = [note('a', { modifiedAt: ago(1) }), note('b', { modifiedAt: ago(2) }), note('c', { modifiedAt: ago(3) })];
    await show();
    expect(rows().map((_, i) => link(i).tabIndex)).toEqual([0, -1, -1]);
    const press = (key: string) =>
      act(() => {
        (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      });
    act(() => link(0).focus());
    press('ArrowDown');
    expect(document.activeElement).toBe(link(1));
    press('End');
    expect(document.activeElement).toBe(link(2));
    press('ArrowDown');
    expect(document.activeElement).toBe(link(2));
    press('ArrowUp');
    expect(document.activeElement).toBe(link(1));
    expect(rows().map((_, i) => link(i).tabIndex)).toEqual([-1, 0, -1]);
  });

  it('keeps the focused row drawn when End jumps far outside the window', async () => {
    library = Array.from({ length: 10_000 }, (_, i) => note(`p${i}`, { modifiedAt: ago(i / 100) }));
    await show();
    act(() => link(0).focus());
    act(() => {
      link(0).dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
    });
    expect(document.activeElement?.closest('[role="row"]')?.getAttribute('aria-rowindex')).toBe('10001');
    expect(rows().length).toBeLessThan(90);
  });
});
