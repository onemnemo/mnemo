// @vitest-environment jsdom

/**
 * The island a database block draws: loading, ready, empty, missing, failed and unknown layout,
 * the 50 row cap, and the reads. Rendered under StrictMode, which runs every effect twice, so a read
 * that loops or a subscription that leaks shows up here.
 */

import { act, StrictMode, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useI18nStore } from '@/i18n/store';

import type { DatabaseReadServices, DatabaseRowSummary, DatabaseSnapshot } from '../registry/types';
import { DatabaseBlock, DATABASE_BLOCK_ROW_LIMIT } from './DatabaseBlock';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const EN = {
  DatabaseUntitled: 'Untitled database',
  DatabaseNameColumn: 'Name',
  DatabaseRowUntitled: 'Untitled',
  DatabaseLoading: 'Loading database',
  DatabaseMissing: 'This database is not on this device',
  DatabaseLoadFailed: 'This database could not be loaded',
  DatabaseRetry: 'Try again',
  DatabaseViews: 'Views',
  DatabaseViewUntitled: 'Untitled view',
  DatabaseViewTable: 'Table',
  DatabaseViewBoard: 'Board',
  DatabaseLayoutNote: 'This layout is not shown here, so only the Name column appears.',
  DatabaseMoreRows_one: '{count} more row',
  DatabaseMoreRows_other: '{count} more rows',
};

const roots: Root[] = [];

beforeEach(() => {
  useI18nStore.setState({ language: 'en', bundle: { NotesEditor: EN } });
});

afterEach(() => {
  while (roots.length > 0) {
    const root = roots.pop()!;
    act(() => root.unmount());
  }
  document.body.replaceChildren();
  useI18nStore.setState({ bundle: {} });
});

function snapshot(overrides: Partial<DatabaseSnapshot> = {}): DatabaseSnapshot {
  return {
    id: 'db',
    title: 'Reading list',
    placement: 'inline',
    views: [{ id: 'v1', name: 'Table', layout: 'table' }],
    ...overrides,
  };
}

function names(count: number, from = 0): DatabaseRowSummary[] {
  return Array.from({ length: count }, (_, i) => ({ noteId: `row-${String(from + i)}`, title: `Row ${String(from + i)}` }));
}

interface Fake extends DatabaseReadServices {
  readonly gets: string[];
  readonly rowReads: { id: string; limit: number }[];
  fire(): void;
  listeners(): number;
}

/** Services under the test's control: the answers are set per call and a change notice is fired by hand. */
function fake(options: {
  get?: () => Promise<DatabaseSnapshot | null>;
  rows?: () => Promise<{ rows: readonly DatabaseRowSummary[]; total: number }>;
} = {}): Fake {
  const subscribers = new Set<() => void>();
  const gets: string[] = [];
  const rowReads: { id: string; limit: number }[] = [];
  return {
    gets,
    rowReads,
    get: (id) => {
      gets.push(id);
      return options.get ? options.get() : Promise.resolve(snapshot());
    },
    firstRows: (id, limit) => {
      rowReads.push({ id, limit });
      return options.rows ? options.rows() : Promise.resolve({ rows: names(2), total: 2 });
    },
    subscribe: (listener) => {
      subscribers.add(listener);
      return () => subscribers.delete(listener);
    },
    fire: () => subscribers.forEach((listener) => listener()),
    listeners: () => subscribers.size,
  };
}

async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function render(node: ReactNode): Promise<HTMLElement> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(<StrictMode>{node}</StrictMode>));
  await settle();
  return host;
}

function state(host: HTMLElement): string | null {
  return host.querySelector('[data-database-state]')?.getAttribute('data-database-state') ?? null;
}

function cells(host: HTMLElement): string[] {
  return [...host.querySelectorAll('tbody td')].map((cell) => cell.textContent ?? '');
}

describe('the database block island', () => {
  it('shows the title shape and skeleton rows while the read is in flight', async () => {
    const pending = new Promise<DatabaseSnapshot | null>(() => {});
    const host = await render(<DatabaseBlock services={fake({ get: () => pending })} databaseId="db" />);
    expect(state(host)).toBe('loading');
    expect(host.querySelector('[role="status"]')?.getAttribute('aria-label')).toBe('Loading database');
    expect(host.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThanOrEqual(3);
    expect(host.querySelector('[data-database-tabs-placeholder]')?.className).toContain('h-9');
    expect(host.querySelector('table')).toBeNull();
  });

  it('shows the title, the Name column and the rows in the order the route sent them', async () => {
    const services = fake({ rows: () => Promise.resolve({ rows: [{ noteId: 'b', title: 'Zebra' }, { noteId: 'a', title: 'Apple' }], total: 2 }) });
    const host = await render(<DatabaseBlock services={services} databaseId="db" />);
    expect(state(host)).toBe('ready');
    expect(host.textContent).toContain('Reading list');
    expect(host.querySelector('thead th')?.textContent).toBe('Name');
    expect(cells(host)).toEqual(['Zebra', 'Apple']);
    expect(host.querySelector('[data-database-more]')).toBeNull();
    expect(host.querySelector('[data-database-layout-note]')).toBeNull();
  });

  it('shows a grey translated placeholder for a row nobody named', async () => {
    const services = fake({ rows: () => Promise.resolve({ rows: [{ noteId: 'a', title: '' }, { noteId: 'b', title: '   ' }], total: 2 }) });
    const host = await render(<DatabaseBlock services={services} databaseId="db" />);
    expect(cells(host)).toEqual(['Untitled', 'Untitled']);
    expect(host.querySelector('tbody td span')?.className).toContain('text-ink-3');
  });

  it('shows the table with its one empty row for a database nothing was typed in', async () => {
    const services = fake({ rows: () => Promise.resolve({ rows: [{ noteId: 'a', title: '' }], total: 1 }) });
    const host = await render(<DatabaseBlock services={services} databaseId="db" />);
    expect(state(host)).toBe('ready');
    expect(host.querySelectorAll('tbody tr')).toHaveLength(1);
  });

  it('puts a translated placeholder over an inline database nobody named', async () => {
    const host = await render(<DatabaseBlock services={fake({ get: () => Promise.resolve(snapshot({ title: '' })) })} databaseId="db" />);
    expect(host.textContent).toContain('Untitled database');
  });

  it('draws no second title for a page database', async () => {
    const services = fake({ get: () => Promise.resolve(snapshot({ placement: 'page', title: 'Reading list' })) });
    const host = await render(<DatabaseBlock services={services} databaseId="db" />);
    expect(state(host)).toBe('ready');
    expect(host.textContent).not.toContain('Reading list');
    expect(host.querySelector('thead')).not.toBeNull();
  });

  it('says so when this device has no such database', async () => {
    const host = await render(<DatabaseBlock services={fake({ get: () => Promise.resolve(null) })} databaseId="db" />);
    expect(state(host)).toBe('missing');
    expect(host.textContent).toBe('This database is not on this device');
  });

  it('says so, without a read, when the block names no database', async () => {
    const services = fake();
    const host = await render(<DatabaseBlock services={services} databaseId="" />);
    expect(state(host)).toBe('missing');
    expect(services.gets).toEqual([]);
  });

  it('shows the failure with a Try again button that reads again', async () => {
    let down = true;
    const services = fake({
      get: () => (down ? Promise.reject(new Error('down')) : Promise.resolve(snapshot())),
    });
    const host = await render(<DatabaseBlock services={services} databaseId="db" />);
    expect(state(host)).toBe('error');
    expect(host.textContent).toContain('This database could not be loaded');
    const retry = host.querySelector<HTMLButtonElement>('button');
    expect(retry?.textContent).toBe('Try again');
    expect(retry?.getAttribute('data-slot')).toBe('button');

    down = false;
    await act(async () => retry!.click());
    await settle();
    expect(state(host)).toBe('ready');
  });

  it('keeps the rows on screen when a later read fails', async () => {
    let failing = false;
    const services = fake({ get: () => (failing ? Promise.reject(new Error('down')) : Promise.resolve(snapshot())) });
    const host = await render(<DatabaseBlock services={services} databaseId="db" />);
    failing = true;
    await act(async () => services.fire());
    await settle();
    expect(state(host)).toBe('ready');
    expect(cells(host)).toHaveLength(2);
  });

  it('shows the Name column and a note for a layout it cannot draw', async () => {
    const services = fake({ get: () => Promise.resolve(snapshot({ views: [{ id: 'v1', name: 'Timeline', layout: 'timeline' }] })) });
    const host = await render(<DatabaseBlock services={services} databaseId="db" />);
    expect(state(host)).toBe('ready');
    expect(cells(host)).toEqual(['Row 0', 'Row 1']);
    expect(host.querySelector('[data-database-layout-note]')?.textContent).toBe(
      'This layout is not shown here, so only the Name column appears.',
    );
  });

  it('shows the Name column and the note for a view whose layout could not be read', async () => {
    const services = fake({ get: () => Promise.resolve(snapshot({ views: [{ id: 'v1', name: 'Odd', layout: '' }] })) });
    const host = await render(<DatabaseBlock services={services} databaseId="db" />);
    expect(host.querySelector('[data-database-layout-note]')).not.toBeNull();
  });
});

describe('the row cap', () => {
  it('asks for 50 rows and shows no more than that, then says how many are left', async () => {
    const services = fake({ rows: () => Promise.resolve({ rows: names(DATABASE_BLOCK_ROW_LIMIT), total: 120 }) });
    const host = await render(<DatabaseBlock services={services} databaseId="db" />);
    expect(DATABASE_BLOCK_ROW_LIMIT).toBe(50);
    expect(services.rowReads.every((read) => read.limit === 50)).toBe(true);
    expect(host.querySelectorAll('tbody tr')).toHaveLength(50);
    expect(host.querySelector('[data-database-more]')?.textContent).toBe('70 more rows');
  });

  it('uses the singular form for one more row', async () => {
    const services = fake({ rows: () => Promise.resolve({ rows: names(50), total: 51 }) });
    const host = await render(<DatabaseBlock services={services} databaseId="db" />);
    expect(host.querySelector('[data-database-more]')?.textContent).toBe('1 more row');
  });

  it('cuts at 50 even when the services hand back more', async () => {
    const services = fake({ rows: () => Promise.resolve({ rows: names(60), total: 60 }) });
    const host = await render(<DatabaseBlock services={services} databaseId="db" />);
    expect(host.querySelectorAll('tbody tr')).toHaveLength(50);
    expect(host.querySelector('[data-database-more]')?.textContent).toBe('10 more rows');
  });

  it('says nothing about more rows when every row is shown', async () => {
    const host = await render(<DatabaseBlock services={fake({ rows: () => Promise.resolve({ rows: names(50), total: 50 }) })} databaseId="db" />);
    expect(host.querySelector('[data-database-more]')).toBeNull();
  });
});

describe('reads and refetches', () => {
  it('reads again on a change notice and shows what changed', async () => {
    let rows = names(1);
    const services = fake({ rows: () => Promise.resolve({ rows, total: rows.length }) });
    const host = await render(<DatabaseBlock services={services} databaseId="db" />);
    const before = services.gets.length;
    expect(cells(host)).toEqual(['Row 0']);

    rows = names(3);
    await act(async () => services.fire());
    await settle();
    expect(services.gets.length).toBe(before + 1);
    expect(cells(host)).toEqual(['Row 0', 'Row 1', 'Row 2']);
    // The rows stayed on screen while the read ran, so the block did not flash back to loading.
    expect(state(host)).toBe('ready');
  });

  it('does not read in a loop: a settled block makes no further reads', async () => {
    const services = fake();
    await render(<DatabaseBlock services={services} databaseId="db" />);
    const settled = services.gets.length;
    // StrictMode runs the effect twice at mount, and nothing after that.
    expect(settled).toBe(2);
    await settle();
    await settle();
    expect(services.gets.length).toBe(settled);
    expect(services.rowReads.length).toBe(settled);
  });

  it('reads once per mount when the block is remounted, and leaves no subscription behind', async () => {
    const services = fake();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(<StrictMode><DatabaseBlock services={services} databaseId="db" /></StrictMode>));
    await settle();
    expect(services.listeners()).toBe(1);

    const afterFirst = services.gets.length;
    await act(async () => root.unmount());
    expect(services.listeners()).toBe(0);

    const second = createRoot(host);
    roots.push(second);
    await act(async () => second.render(<StrictMode><DatabaseBlock services={services} databaseId="db" /></StrictMode>));
    await settle();
    expect(services.gets.length).toBe(afterFirst + 2);
    expect(services.listeners()).toBe(1);
  });

  it('ignores a read that finishes after a newer one', async () => {
    const answers: ((value: { rows: readonly DatabaseRowSummary[]; total: number }) => void)[] = [];
    const services = fake({
      rows: () => new Promise((resolve) => answers.push(resolve)),
    });
    const host = await render(<DatabaseBlock services={services} databaseId="db" />);
    await act(async () => services.fire());
    // StrictMode left two reads from mount, then the notice made a third; answer the newest first.
    const newest = answers.length - 1;
    await act(async () => answers[newest]!({ rows: names(1, 7), total: 1 }));
    await settle();
    await act(async () => answers.slice(0, newest).forEach((answer) => answer({ rows: names(1, 99), total: 1 })));
    await settle();
    expect(cells(host)).toEqual(['Row 7']);
  });
});

function tabs(host: HTMLElement): HTMLButtonElement[] {
  return [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
}

function selectedTab(host: HTMLElement): string | null {
  return tabs(host).find((tab) => tab.getAttribute('aria-selected') === 'true')?.textContent ?? null;
}

const VIEWS = [
  { id: 'v1', name: 'All books', layout: 'table' },
  { id: 'v2', name: 'Shelf', layout: 'board' },
  { id: 'v3', name: 'Backlog', layout: 'table' },
];

describe('the view tabs', () => {
  it('draws a tab for each view in stored order, the first selected, under the title', async () => {
    const services = fake({ get: () => Promise.resolve(snapshot({ views: VIEWS })) });
    const host = await render(<DatabaseBlock services={services} databaseId="db" />);
    expect(host.querySelector('[role="tablist"]')?.getAttribute('aria-label')).toBe('Views');
    expect(tabs(host).map((tab) => tab.textContent)).toEqual(['All books', 'Shelf', 'Backlog']);
    expect(selectedTab(host)).toBe('All books');
    expect(host.querySelector('[data-slot="database-view-tabs"] [role="tablist"]')).not.toBeNull();
  });

  it('ties every tab to one panel named after the selected view', async () => {
    const services = fake({ get: () => Promise.resolve(snapshot({ views: VIEWS })) });
    const host = await render(<DatabaseBlock services={services} databaseId="db" />);
    const panel = host.querySelector('[role="tabpanel"]');
    expect(panel?.getAttribute('aria-label')).toBe('All books');
    expect(panel?.querySelector('table')).not.toBeNull();
    expect(tabs(host).every((tab) => tab.getAttribute('aria-controls') === panel?.id)).toBe(true);
  });

  it('draws a glyph on a table or board tab and none on another layout', async () => {
    const views = [...VIEWS, { id: 'v4', name: 'Plan', layout: 'timeline' }];
    const services = fake({ get: () => Promise.resolve(snapshot({ views })) });
    const host = await render(<DatabaseBlock services={services} databaseId="db" />);
    expect(tabs(host).map((tab) => tab.querySelector('svg') !== null)).toEqual([true, true, true, false]);
    expect(tabs(host)[0]!.querySelector('svg')?.outerHTML).not.toBe(tabs(host)[1]!.querySelector('svg')?.outerHTML);
  });

  it('shows the bar for a single view and for a page database, which has no title line', async () => {
    const one = await render(<DatabaseBlock services={fake()} databaseId="db" />);
    expect(tabs(one)).toHaveLength(1);
    const page = await render(
      <DatabaseBlock services={fake({ get: () => Promise.resolve(snapshot({ placement: 'page' })) })} databaseId="db" />,
    );
    expect(tabs(page)).toHaveLength(1);
    expect(page.textContent).not.toContain('Reading list');
  });

  it('draws no bar and keeps the full header rule for a database with no readable views', async () => {
    const host = await render(<DatabaseBlock services={fake({ get: () => Promise.resolve(snapshot({ views: [] })) })} databaseId="db" />);
    expect(host.querySelector('[role="tablist"]')).toBeNull();
    expect(host.querySelector('thead th')?.className).toContain('border-y');
  });

  it('leaves the header row with only its bottom line under the bar', async () => {
    const host = await render(<DatabaseBlock services={fake()} databaseId="db" />);
    const header = host.querySelector('thead th')?.className ?? '';
    expect(header).toContain('border-b');
    expect(header).not.toContain('border-y');
  });

  it('shows the layout note for a view that is not a table, and not for a table, as the tabs are clicked', async () => {
    const services = fake({ get: () => Promise.resolve(snapshot({ views: VIEWS })) });
    const host = await render(<DatabaseBlock services={services} databaseId="db" />);
    expect(host.querySelector('[data-database-layout-note]')).toBeNull();

    await act(async () => tabs(host)[1]!.click());
    expect(selectedTab(host)).toBe('Shelf');
    expect(host.querySelector('[data-database-layout-note]')).not.toBeNull();
    expect(host.querySelector('[data-database-state]')?.getAttribute('data-database-layout')).toBe('board');
    expect(cells(host)).toEqual(['Row 0', 'Row 1']);

    await act(async () => tabs(host)[2]!.click());
    expect(selectedTab(host)).toBe('Backlog');
    expect(host.querySelector('[data-database-layout-note]')).toBeNull();
  });

  it('switching a view reads nothing again', async () => {
    const services = fake({ get: () => Promise.resolve(snapshot({ views: VIEWS })) });
    const host = await render(<DatabaseBlock services={services} databaseId="db" />);
    const reads = services.gets.length;
    await act(async () => tabs(host)[1]!.click());
    await settle();
    expect(services.gets.length).toBe(reads);
  });

  it('falls back to the first view when a re-read drops the selected one', async () => {
    let views = VIEWS;
    const services = fake({ get: () => Promise.resolve(snapshot({ views })) });
    const host = await render(<DatabaseBlock services={services} databaseId="db" />);
    await act(async () => tabs(host)[1]!.click());
    expect(selectedTab(host)).toBe('Shelf');

    views = [VIEWS[0]!, VIEWS[2]!];
    await act(async () => services.fire());
    await settle();
    expect(tabs(host).map((tab) => tab.textContent)).toEqual(['All books', 'Backlog']);
    expect(selectedTab(host)).toBe('All books');
  });

  it('keeps the selected view across a re-read that still has it', async () => {
    const services = fake({ get: () => Promise.resolve(snapshot({ views: VIEWS })) });
    const host = await render(<DatabaseBlock services={services} databaseId="db" />);
    await act(async () => tabs(host)[2]!.click());
    await act(async () => services.fire());
    await settle();
    expect(selectedTab(host)).toBe('Backlog');
  });

  it('names a view nobody named after its layout, and keeps the untitled name for any other layout', async () => {
    const services = fake({
      get: () =>
        Promise.resolve(
          snapshot({
            views: [
              { id: 'v1', name: '', layout: 'board' },
              { id: 'v2', name: '  ', layout: 'table' },
              { id: 'v3', name: '', layout: 'timeline' },
              { id: 'v4', name: 'Mine', layout: 'table' },
            ],
          }),
        ),
    });
    const host = await render(<DatabaseBlock services={services} databaseId="db" />);
    expect(tabs(host).map((tab) => tab.textContent)).toEqual(['Board', 'Table', 'Untitled view', 'Mine']);
  });
});
