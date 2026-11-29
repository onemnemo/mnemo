// @vitest-environment jsdom

import { StrictMode, act } from 'react';
import type { ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { NoteSummaryDto } from '@/api/types';

import { useI18nStore } from '@/i18n/store';
import { installNativeKeyGuard } from '@/lib/native-keys';
import { useTrail } from '@/nav/trail';
import { usePaletteStore } from '@/stores/palette';

import { NotesWorkspace } from './NotesWorkspace';

// The export overlay imports pdf.js. jsdom lacks the canvas APIs it needs.
vi.mock('../pdf/NotePdfExportOverlay', () => ({ NotePdfExportOverlay: () => null }));

// The primary modifier is read at import so the host platform would pick the chord.
vi.mock('@/keybinds/chord', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/keybinds/chord')>()),
  isMac: false,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;
let mounted: boolean;
let client: QueryClient;
let fetchCalls: number;
let reads: 'fail' | 'succeed';
let library: NoteSummaryDto[];

const realFetch = globalThis.fetch;

function withClient(node: ReactNode): ReactNode {
  return <QueryClientProvider client={client}>{node}</QueryClientProvider>;
}

function render(): void {
  act(() => root.render(<StrictMode>{withClient(<NotesWorkspace />)}</StrictMode>));
  mounted = true;
}

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

function failed(): boolean {
  return container.textContent?.includes('ListErrorTitle') ?? false;
}

function retryButton(): HTMLButtonElement | null {
  const buttons = Array.from(container.querySelectorAll('button'));
  return (buttons.find((b) => b.textContent?.includes('Retry')) as HTMLButtonElement | undefined) ?? null;
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  mounted = false;
  fetchCalls = 0;
  reads = 'fail';
  library = [];
  localStorage.clear();
  window.location.hash = '';

  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    fetchCalls += 1;
    if (reads === 'fail') throw new Error('offline');
    const url = String(input instanceof Request ? input.url : input);
    const body = url.endsWith('/notes') ? JSON.stringify(library) : '[]';
    return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
});

afterEach(() => {
  if (mounted) act(() => root.unmount());
  container.remove();
  client.clear();
  globalThis.fetch = realFetch;
  localStorage.clear();
});

describe('a library that could not be read', () => {
  it('says so rather than drawing an empty pane', async () => {
    render();
    await settle();

    expect(failed()).toBe(true);
  });

  it('offers a way back, and takes it', async () => {
    render();
    await settle();
    const before = fetchCalls;
    expect(retryButton()).not.toBeNull();

    reads = 'succeed';
    act(() => retryButton()?.click());
    await settle();

    expect(fetchCalls).toBeGreaterThan(before);
    expect(failed()).toBe(false);
  });
});

describe('the print chord', () => {
  it('still opens the search after the key guard has refused the engine', async () => {
    reads = 'succeed';
    render();
    await settle();

    // Set the platform explicitly because the guard reads it on each event.
    Object.defineProperty(navigator, 'platform', { value: 'Win32', configurable: true });
    const disposeGuard = installNativeKeyGuard();
    usePaletteStore.setState({ open: false });

    try {
      const press = new KeyboardEvent('keydown', {
        key: 'p',
        code: 'KeyP',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      act(() => {
        container.dispatchEvent(press);
      });

      expect(press.defaultPrevented).toBe(true);
      expect(usePaletteStore.getState().open).toBe(true);
    } finally {
      vi.unstubAllGlobals();
      disposeGuard();
    }
  });

  it('stands down for the caret, for a dialog, and for a chord already answered', async () => {
    reads = 'succeed';
    render();
    await settle();

    const field = document.createElement('input');
    document.body.appendChild(field);
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('data-state', 'open');

    const press = (from: EventTarget, init: KeyboardEventInit = {}): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', {
        key: 'n',
        code: 'KeyN',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
        ...init,
      });
      act(() => {
        from.dispatchEvent(event);
      });
      return event;
    };

    expect(press(field).defaultPrevented).toBe(false);
    document.body.appendChild(dialog);
    expect(press(container).defaultPrevented).toBe(false);
    dialog.remove();
    const claimed = new KeyboardEvent('keydown', {
      key: 'n',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    claimed.preventDefault();
    act(() => {
      container.dispatchEvent(claimed);
    });
    expect(press(container, { shiftKey: true }).defaultPrevented).toBe(false);

    expect(press(container).defaultPrevented).toBe(true);
    field.remove();
    await settle();
  });
});

function TrailProbe() {
  return <output data-testid="trail">{useTrail()?.map((crumb) => crumb.label).join('|')}</output>;
}

describe('the breadcrumb', () => {
  afterEach(() => useI18nStore.setState({ bundle: {} }));

  it('follows a change of interface language', async () => {
    reads = 'succeed';
    useI18nStore.setState({ bundle: { Notes: { Title: 'Pages' } } });
    act(() =>
      root.render(
        <StrictMode>
          {withClient(
            <>
              <TrailProbe />
              <NotesWorkspace />
            </>,
          )}
        </StrictMode>,
      ),
    );
    mounted = true;
    await settle();
    const trail = () => container.querySelector('[data-testid="trail"]')?.textContent;
    expect(trail()).toBe('Pages');

    act(() => useI18nStore.setState({ bundle: { Notes: { Title: 'Seiten' } } }));
    await settle();
    expect(trail()).toBe('Seiten');
  });
});

describe('a library that read fine', () => {
  it('shows the pages overview and no failure when no note is open', async () => {
    reads = 'succeed';
    render();
    await settle();

    expect(failed()).toBe(false);
    expect(container.textContent).toContain('ListEmptyTitle');
  });
});
