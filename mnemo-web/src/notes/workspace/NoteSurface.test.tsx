// @vitest-environment jsdom

import { StrictMode, act, cloneElement } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { NoteDto, NoteSummaryDto } from '@/api/types';
import { queryClient } from '@/app/query-client';
import { notifySubscribers } from '@/events/subscribers';
import { EventType } from '@/events/types';
import { useImageEditorStore } from '@/components/ui/image-editor/store';
import { GUTTER_WIDTH } from '@/databases/table/RowGutter';
import { useSettingsStore } from '@/settings/store';
import { useToastStore } from '@/stores/toast';
import { noteKey, refreshNotesAfterImport } from '../api';
import { buildNoteEditState, type NoteEditState } from '../edit/build-edit-state';
import { block, span } from '../editor/mapper/fixtures';
import type { EditorServices } from '../editor/registry/types';
import { proofingStatusOf } from '../proofing/fixtures';
import { PROOFING_STATUS_KEY } from '../proofing/status';
import type { ProofingStatus } from '../proofing/types';
import { COVER_BANNER_HEIGHT } from './CoverBanner';
import { PageBar } from '@/components/shell/pagebar/PageBar';

import { NoteSurface } from './NoteSurface';
import type { PageFill } from './page-fill';

const mocks = vi.hoisted(() => ({ commit: vi.fn(), restore: vi.fn() }));

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  useNoteContentCommitter: () => mocks.commit,
}));
vi.mock('../edit/restore-deleted-note', () => ({ restoreDeletedNote: mocks.restore }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function editStateOf(...blocks: Parameters<typeof buildNoteEditState>[0]) {
  const built = buildNoteEditState(blocks);
  if (!built.ok) throw new Error(`quarantined: ${built.reason.message}`);
  return built as Extract<NoteEditState, { ok: true }>;
}

function withClient(node: ReactNode, client: QueryClient): ReactNode {
  return <QueryClientProvider client={client}>{node}</QueryClientProvider>;
}

const note: NoteSummaryDto = {
  id: 'n1', sid: 'n0001', ver: 1, title: 'Note one', folderId: null, parentNoteId: null,
  order: 0, isFavorite: false, createdAt: '2026-01-01T00:00:00Z', modifiedAt: '2026-01-01T00:00:00Z',
  emoji: null, cover: null, coverCrop: null, tags: [],
};

const remount = vi.fn();

function surfaceOf(over: Partial<NoteSummaryDto>, blocks: Parameters<typeof buildNoteEditState>[0], fill: PageFill | null = null): ReactNode {
  const built = editStateOf(...blocks);
  return (
    <NoteSurface
      noteId="n1"
      sid="n0001"
      ver={1}
      state={built.state}
      registry={built.registry}
      mapper={built.mapper}
      onReload={() => undefined}
      onRefetch={() => Promise.resolve()}
      onRemount={remount}
      gone={false}
      onGone={() => undefined}
      note={{ ...note, ...over }}
      fill={fill}
    />
  );
}

function surface(...blocks: Parameters<typeof buildNoteEditState>[0]): ReactNode {
  return surfaceOf({}, blocks);
}

let container: HTMLElement;
let root: Root;
let disposed: boolean;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  disposed = false;
  remount.mockClear();
  useSettingsStore.setState({ values: {}, loaded: true });
  useImageEditorStore.setState({ pending: null });
});

function dispose(): void {
  if (disposed) return;
  disposed = true;
  act(() => root.unmount());
}

afterEach(() => {
  dispose();
  container.remove();
  useSettingsStore.setState({ values: {}, loaded: false });
});

function autosave(on: boolean): void {
  useSettingsStore.setState({ values: { 'Editor.AutoSave': on }, loaded: true });
}

function saveState(): HTMLElement | null {
  return container.querySelector('[data-testid="save-state"]');
}

/** jsdom does not produce browser text insertion so Enter stands in for typing. */
function edit(): void {
  act(() => {
    proseMirror().dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Enter', key: 'Enter' }),
    );
  });
}

function render(node: ReactNode, client = new QueryClient()): void {
  act(() =>
    root.render(
      <StrictMode>
        {withClient(
          <>
            <PageBar crumbs={[]} />
            {node}
          </>,
          client,
        )}
      </StrictMode>,
    ),
  );
}

function proseMirror(): HTMLElement {
  return container.querySelector('.ProseMirror') as HTMLElement;
}

function headerPadding(): string {
  const head = container.querySelector('div.px-14 > div > [data-note-head]') as HTMLElement;
  return head.classList.contains('pt-0') ? 'pt-0' : 'pt-10';
}

function button(label: string): HTMLButtonElement | null {
  const found = [...document.querySelectorAll('button')].find((el) => (el.textContent ?? '').trim() === label);
  return (found as HTMLButtonElement | undefined) ?? null;
}

function click(target: Element | null): void {
  expect(target).not.toBeNull();
  act(() => {
    (target as HTMLElement).click();
  });
}

/** jsdom lays nothing out so clientWidth is always 0 unless a test sets it. */
function withClientWidth(width: number, body: () => void): void {
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => width });
  try {
    body();
  } finally {
    if (original === undefined) delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
    else Object.defineProperty(HTMLElement.prototype, 'clientWidth', original);
  }
}

describe('NoteSurface', () => {
  it('mounts exactly one editable view that renders the note', () => {
    render(surface(block('Text', [span('hello world')])));
    expect(container.querySelectorAll('.ProseMirror')).toHaveLength(1);
    expect(proseMirror().getAttribute('contenteditable')).toBe('true');
    expect(container.textContent).toContain('hello world');
  });

  it('keeps the caret live (does not hide it the way the read-only view does)', () => {
    render(surface(block('Text', [span('x')])));
    expect(proseMirror().matches('[contenteditable="false"]')).toBe(false);
  });

  it('renders the note title as the document heading around the editor', () => {
    render(surface(block('Text', [span('body text')])));
    expect(container.textContent).toContain('Note one');
    expect(container.textContent).toContain('body text');
  });

  it('pads the header down when the note has no cover', () => {
    render(surface(block('Text', [span('x')])));
    expect(headerPadding()).toBe('pt-10');
  });

  it('lifts the header under a preset cover', () => {
    render(surfaceOf({ cover: 'sunset' }, [block('Text', [span('x')])]));
    expect(headerPadding()).toBe('pt-0');
  });

  it('takes the same branch for an uploaded cover as for a preset', () => {
    render(surfaceOf({ cover: 'asset:abcd.png' }, [block('Text', [span('x')])]));
    expect(headerPadding()).toBe('pt-0');
  });
});

describe('the page of a database', () => {
  it('spans the pane while the text keeps the note width, and is a note again without remounting the editor', () => {
    const blocks = [block('Text', [span('hello')])];
    const node = surfaceOf({}, blocks, { databaseId: 'db', filled: true, toggle: () => undefined }) as ReactElement<{ fill: PageFill }>;
    const draw = (fill: PageFill) => act(() => root.render(withClient(cloneElement(node, { fill }), queryClient)));

    draw({ databaseId: 'db', filled: true, toggle: () => undefined });
    const doc = container.querySelector<HTMLElement>('.notes-doc')!;
    const text = doc.closest<HTMLElement>('div[style*="max-width"]')!;
    expect(text.style.maxWidth).toBe('720px');
    expect(text.parentElement!.style.maxWidth).toBe('');

    // The controls beside the rows are drawn in the margin.
    expect(text.parentElement!.classList.contains('px-19')).toBe(true);
    expect(19 * 4).toBeGreaterThanOrEqual(GUTTER_WIDTH);

    draw({ databaseId: 'db', filled: false, toggle: () => undefined });
    expect(text.parentElement!.style.maxWidth).toBe('832px');
    expect(container.querySelector('.notes-doc')).toBe(doc);
  });

  it('widens only the block of that database', async () => {
    const database = (databaseId: string) => block('Database', [span('')], { kind: 'database', databaseId });
    const databases = { View: () => null } as unknown as EditorServices['databases'];
    const node = surfaceOf({}, [database('db'), database('other')], null) as ReactElement<{ fill: PageFill | null; services: Partial<EditorServices> }>;
    const draw = (fill: PageFill | null) =>
      act(async () => {
        root.render(withClient(cloneElement(node, { fill, services: { databases } }), queryClient));
        await Promise.resolve();
      });
    // The same path as the rule in notes-editor.css.
    const wide = () =>
      [...container.querySelectorAll('.notes-doc .ProseMirror > .notes-database-block')].map(
        (el) => el.querySelector(':scope > * > [data-fills-page]') !== null,
      );

    await draw({ databaseId: 'db', filled: true, toggle: () => undefined });
    expect(wide()).toEqual([true, false]);
    await draw({ databaseId: 'db', filled: false, toggle: () => undefined });
    expect(wide()).toEqual([false, false]);
  });
});

describe('the save chrome', () => {
  it('says nothing about a note that has only been opened', () => {
    autosave(false);
    render(surface(block('Text', [span('x')])));
    expect(saveState()).toBeNull();
  });

  it('calls an edited note unsaved when the user owns the saving', () => {
    autosave(false);
    render(surface(block('Text', [span('x')])));
    edit();
    expect(saveState()?.dataset.saveState).toBe('dirty');
    expect(saveState()?.textContent).toContain('SaveStateUnsaved');
  });

  it('stays out of the way while autosave owns the saving', () => {
    autosave(true);
    render(surface(block('Text', [span('x')])));
    edit();
    expect(saveState()).toBeNull();
  });

  it('defaults to autosave on, so an unconfigured install is not narrated at', () => {
    render(surface(block('Text', [span('x')])));
    edit();
    expect(saveState()).toBeNull();
  });

  it('says unsaved once, not once per keystroke', () => {
    autosave(false);
    render(surface(block('Text', [span('x')])));
    edit();
    const first = saveState();
    edit();
    edit();
    expect(saveState()).toBe(first);
    expect(saveState()?.dataset.saveState).toBe('dirty');
  });

  it('speaks up as soon as autosave is switched off under a note already edited', () => {
    autosave(true);
    render(surface(block('Text', [span('x')])));
    edit();
    expect(saveState()).toBeNull();

    act(() => autosave(false));
    expect(saveState()?.dataset.saveState).toBe('dirty');
  });

  it('goes quiet again when autosave is switched back on', () => {
    autosave(false);
    render(surface(block('Text', [span('x')])));
    edit();
    expect(saveState()).not.toBeNull();

    act(() => autosave(true));
    expect(saveState()).toBeNull();
  });

  it('sits in the page bar ahead of the actions, beside when the note was edited', () => {
    autosave(false);
    render(surface(block('Text', [span('x')])));
    edit();
    const meta = saveState()?.parentElement;
    expect(meta?.textContent).toContain('EditedFormat');
    expect(meta?.nextElementSibling?.querySelector('button[aria-label="NoteActions"]')).not.toBeNull();
  });
});

describe('block equation alignment', () => {
  const align = () => container.querySelector('.notes-doc')?.getAttribute('data-equation-align');

  it('centres block equations until the setting says left', () => {
    render(surface(block('Text', [span('x')])));
    expect(align()).toBe('centre');
  });

  it('carries the left choice on the document', () => {
    useSettingsStore.setState({ values: { 'Editor.EquationAlign': 'left' }, loaded: true });
    render(surface(block('Text', [span('x')])));
    expect(align()).toBe('left');
  });
});

describe('who owns the underlines', () => {
  function renderWithStatus(status: ProofingStatus): void {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData([...PROOFING_STATUS_KEY, 'n1'], status);
    render(surface(block('Text', [span('x')])), client);
  }

  function spellCheck(): string | null {
    return container.querySelector('.notes-doc')?.getAttribute('spellcheck') ?? null;
  }

  it('leaves browser underlines off while ours has nothing to say', () => {
    renderWithStatus(proofingStatusOf(['es-ES']));
    expect(spellCheck()).toBe('false');
  });

  it('stands the browser down while ours is marking', () => {
    renderWithStatus(proofingStatusOf(['en-US']));
    expect(spellCheck()).toBe('false');
  });

  it('stands the browser down on a note nobody wants checked', () => {
    renderWithStatus(proofingStatusOf(['en-US'], { note: { mode: 'off', languages: [], effective: [] } }));
    expect(spellCheck()).toBe('false');
  });
});

describe('the cover editor aspect', () => {
  afterEach(() => {
    useImageEditorStore.setState({ pending: null });
  });

  it('frames a first-ever cover against the scroller itself, not the 30/7 fallback', () => {
    withClientWidth(860, () => {
      render(surface(block('Text', [span('x')])));
      click(button('AddCover'));
      click(button('UploadCover'));

      expect(useImageEditorStore.getState().pending?.aspect).toBeCloseTo(860 / COVER_BANNER_HEIGHT);
    });
  });
});

describe('a note changed elsewhere', () => {
  const hear = (kind: 'content' | 'deleted', ver: number) =>
    act(async () => {
      notifySubscribers({ type: EventType.NoteChanged, data: { noteId: 'n1', ver, kind, origin: 'another-window' } });
    });
  const banner = () => container.querySelector<HTMLElement>('[data-testid="note-remote-banner"]')?.dataset.remote;
  const toasts = () => useToastStore.getState().toasts.map((entry) => [entry.type, entry.title]);
  const press = (label: string) => act(async () => button(label)!.click());

  beforeEach(() => {
    autosave(false);
    useToastStore.setState({ toasts: [] });
  });

  it('is not rebuilt while the title is being typed', async () => {
    render(surface(block('Text', [span('x')])));
    container.querySelector<HTMLElement>('h1')!.focus();
    await hear('content', 2);
    expect(remount).not.toHaveBeenCalled();
    expect(banner()).toBe('newer');
  });

  it('stops offering the newer version once the text here was kept over it', async () => {
    render(surface(block('Text', [span('x')])));
    container.querySelector<HTMLElement>('h1')!.focus();
    await hear('content', 2);
    mocks.commit.mockResolvedValueOnce({ outcome: 'Stale', ver: 3 });
    mocks.commit.mockResolvedValueOnce({ outcome: 'Applied', ver: 4 });
    edit();
    await hear('content', 3);
    expect(saveState()?.dataset.saveState).toBe('version_conflict');
    expect(banner()).toBe('newer');

    await press('SaveStateKeepMine');
    expect(saveState()?.dataset.saveState).not.toBe('version_conflict');
    expect(banner()).toBeUndefined();
  });

  it('copies the text of a deleted note with its line breaks, and says whether it worked', async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'));
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    try {
      render(surface(block('Text', [span('one')]), block('Text', [span('two')])));
      await hear('deleted', 0);
      await press('NoteCopyText');
      expect(writeText.mock.calls[0][0]).toMatch(/^one\n+two/);
      await press('NoteCopyText');
      expect(toasts()).toEqual([
        ['success', 'CodeCopiedLabel'],
        ['warning', 'RequestFailed'],
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('says a note is not in Trash only when Trash was read', async () => {
    mocks.restore.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(false);
    render(surface(block('Text', [span('x')])));
    await hear('deleted', 0);
    await press('NoteRestoreFromTrash');
    await press('NoteRestoreFromTrash');
    expect(toasts()).toEqual([
      ['warning', 'RequestFailed'],
      ['warning', 'NoteRestoreMissing'],
    ]);
  });
});

describe('an import over the open note', () => {
  /** The pane observes its note, so the import refetch stores the version the file wrote. */
  async function importWrites(ver: number): Promise<void> {
    const observer = new QueryObserver(queryClient, {
      queryKey: noteKey('n1'),
      queryFn: async () => ({ id: 'n1', ver }) as NoteDto,
      staleTime: Infinity,
    });
    const stop = observer.subscribe(() => undefined);
    await act(async () => {
      await refreshNotesAfterImport(queryClient);
    });
    stop();
  }

  afterEach(() => queryClient.clear());

  it('asks for a remount once when the note is clean', async () => {
    render(surface(block('Text', [span('x')])));
    await importWrites(2);
    expect(remount).toHaveBeenCalledTimes(1);
  });

  it('leaves a note with unsaved text alone', async () => {
    autosave(false);
    render(surface(block('Text', [span('x')])));
    edit();
    await importWrites(2);
    expect(remount).not.toHaveBeenCalled();
  });
});

describe('the chrome around the document', () => {
  let frames: Map<number, FrameRequestCallback>;
  let nextFrame: number;

  beforeEach(() => {
    frames = new Map();
    nextFrame = 1;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      const id = nextFrame++;
      frames.set(id, callback);
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  });

  afterEach(() => {
    dispose();
    vi.unstubAllGlobals();
  });

  // The block gutter and the selection announcer each carry a polite live region.
  function overlayRegions(): number {
    return container.ownerDocument.querySelectorAll('.sr-only[role="status"]').length;
  }

  async function paintFrame(): Promise<void> {
    const due = [...frames.values()];
    frames.clear();
    await act(async () => {
      due.forEach((callback) => callback(performance.now()));
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }

  it('draws the gutter and the selection overlays only after a frame has painted', async () => {
    render(surface(block('Text', [span('hello')])));
    expect(proseMirror()).not.toBeNull();
    const before = overlayRegions();

    await paintFrame();

    expect(overlayRegions() - before).toBeGreaterThanOrEqual(2);
  });

  it('does not release them on a timer before a frame has painted', async () => {
    render(surface(block('Text', [span('hello')])));
    const before = overlayRegions();

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    expect(overlayRegions()).toBe(before);

    await paintFrame();
    expect(overlayRegions() - before).toBeGreaterThanOrEqual(2);
  });

  it('opens find from a keystroke made before the first frame', () => {
    render(surface(block('Text', [span('hello')])));
    const before = overlayRegions();

    act(() => {
      proseMirror().dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'f', code: 'KeyF', ctrlKey: true }),
      );
    });

    expect(overlayRegions()).toBe(before);
    expect(container.querySelector('.notes-find-chip')).not.toBeNull();
  });

  it('leaves no frame waiting when the note is left before it paints', () => {
    render(surface(block('Text', [span('hello')])));
    expect(frames.size).toBeGreaterThan(0);

    dispose();

    expect(frames.size).toBe(0);
  });
});
