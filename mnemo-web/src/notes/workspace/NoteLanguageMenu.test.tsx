// @vitest-environment jsdom

/**
 * The Language submenu against a stubbed client and a seeded status.
 *
 * Two things here are worth the setup. The write does not touch the cache, so
 * every row has to invalidate after it or the checker keeps running over the
 * note in the languages it was already using. And the rows stay open, so a
 * second tick has to compose on the first rather than on a status that has not
 * heard about it yet, which is what the gated writes below are for.
 *
 * The menu owns its open state here, the way the pane does, so a row that
 * should leave the menu standing can be told apart from one that closes it.
 */

import { act, StrictMode, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import { Menu, MenuContent, MenuTrigger } from '@/components/ui/menu';

import { PROOFING_IGNORES_KEY, PROOFING_STATUS_KEY } from '../proofing/status';
import type {
  NoteProofing,
  NoteProofingChoice,
  ProofingLanguage,
  ProofingStatus,
} from '../proofing/types';
import { NoteLanguageMenu } from './NoteLanguageMenu';

vi.mock('@/i18n/useT', () => ({ useT: () => (_ns: string, key: string) => key }));
// Nothing here should reach the host: the status is seeded and the write is stubbed.
vi.mock('@/api/client', () => ({
  apiFetch: () => Promise.reject(new Error('no requests from this test')),
  apiSend: () => Promise.reject(new Error('no requests from this test')),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOTE_ID = 'note-1';

function language(id: string, name: string, region: string): ProofingLanguage {
  return {
    id,
    name,
    region,
    state: 'ready',
    source: 'bundled',
    removable: false,
    revision: '1',
  };
}

const CATALOGUE = [
  language('en-US', 'English', 'United States'),
  language('es-ES', 'Spanish', 'Spain'),
  language('de-DE', 'German', 'Germany'),
];

function statusWith(note: NoteProofing, active: readonly string[] = ['en-US']): ProofingStatus {
  return { enabled: true, active, languages: CATALOGUE, personalWordCount: 0, note };
}

const DEFAULTS = statusWith({ mode: 'default', languages: [], effective: ['en-US'] });
/** What the host answers a write with, near enough for the menu to read back. */
function echo(choice: NoteProofingChoice): NoteProofing {
  if (choice.mode === 'custom') {
    const languages = choice.languages ?? [];
    return { mode: 'custom', languages, effective: languages };
  }
  if (choice.mode === 'off') return { mode: 'off', languages: [], effective: [] };
  return { mode: 'default', languages: [], effective: ['en-US'] };
}

let container: HTMLElement;
let root: Root;
let queryClient: QueryClient;
let setNoteLanguages: Mock<(noteId: string, choice: NoteProofingChoice) => Promise<NoteProofing>>;
let invalidations: unknown[];

beforeEach(() => {
  vi.clearAllMocks();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false, gcTime: Infinity } },
  });
  invalidations = [];
  // Recorded rather than run: what matters is that the write asks for the
  // refetch, and a real one would only chase a host this test does not have.
  vi.spyOn(queryClient, 'invalidateQueries').mockImplementation((filters) => {
    invalidations.push(filters);
    return Promise.resolve();
  });
  setNoteLanguages = vi
    .fn<(noteId: string, choice: NoteProofingChoice) => Promise<NoteProofing>>()
    .mockImplementation((_noteId, choice) => Promise.resolve(echo(choice)));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function Harness() {
  const [open, setOpen] = useState(true);
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger />
      <MenuContent>
        <NoteLanguageMenu noteId={NOTE_ID} onManageIgnores={() => {}} client={{ setNoteLanguages }} />
      </MenuContent>
    </Menu>
  );
}

/** Renders the submenu inside an open menu and walks into it, as a pointer would. */
function open(status?: ProofingStatus): void {
  if (status) queryClient.setQueryData([...PROOFING_STATUS_KEY, NOTE_ID], status);
  act(() =>
    root.render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <Harness />
        </QueryClientProvider>
      </StrictMode>,
    ),
  );
  act(() => {
    subTrigger().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
}

function subTrigger(): HTMLElement {
  const trigger = document.querySelector<HTMLElement>("[role='menuitem'][aria-haspopup='menu']");
  expect(trigger, 'the submenu row is missing').not.toBeNull();
  return trigger!;
}

function rows(): HTMLElement[] {
  return [
    ...document.querySelectorAll<HTMLElement>("[role='menuitemcheckbox'], [role='menuitem']"),
  ];
}

/** A row's label and its second line, run together, without the layout's whitespace. */
function text(element: Element): string {
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function row(label: string): HTMLElement {
  const found = rows().find((element) => text(element).startsWith(label));
  expect(found, `no row labelled ${label}`).not.toBeUndefined();
  return found!;
}

/** Drains the write chain, which runs several promise hops deep. */
async function settle(): Promise<void> {
  for (let hop = 0; hop < 20; hop += 1) await Promise.resolve();
}

/** Clicks a row and lets the write settle, so the invalidation after it has run. */
async function choose(label: string): Promise<void> {
  const target = row(label);
  await act(async () => {
    target.click();
    await settle();
  });
}

/** Holds every write open, so what is sent while one is outstanding can be seen. */
function gateWrites(): Array<() => void> {
  const waiting: Array<() => void> = [];
  setNoteLanguages.mockImplementation(
    (_noteId, choice) =>
      new Promise<NoteProofing>((resolve) => waiting.push(() => resolve(echo(choice)))),
  );
  return waiting;
}

function bodyOf(call: number): NoteProofingChoice {
  return setNoteLanguages.mock.calls[call][1];
}

describe('the summary on the row', () => {
  it('shows no label while the note is checked', () => {
    open(
      statusWith({ mode: 'custom', languages: ['en-US', 'es-ES'], effective: ['en-US', 'es-ES'] }),
    );

    expect(text(subTrigger())).toBe('SpellingLanguage');
  });

  it('says off when the note is not checked', () => {
    open(statusWith({ mode: 'off', languages: [], effective: [] }));

    expect(text(subTrigger())).toBe('SpellingLanguageSpellingOff');
  });

  it('says nothing at all before the status arrives', () => {
    open();

    expect(text(subTrigger())).toBe('SpellingLanguage');
  });
});

describe('the rows', () => {
  it('offers the defaults and not a language nobody uses', () => {
    open(DEFAULTS);

    const labels = rows().map(text);
    expect(labels).toContain('English');
    expect(labels).not.toContain('Spanish');
    expect(labels).not.toContain('German');
  });

  it('adds a language the note already uses', () => {
    open(statusWith({ mode: 'custom', languages: ['en-US', 'de-DE'], effective: ['en-US', 'de-DE'] }));

    expect(row('German').getAttribute('aria-checked')).toBe('true');
  });

  it('ticks the defaults while the note follows them', () => {
    open(statusWith({ mode: 'default', languages: [], effective: ['en-US'] }, ['en-US', 'es-ES']));

    expect(row('English').getAttribute('aria-checked')).toBe('true');
    expect(row('Spanish').getAttribute('aria-checked')).toBe('true');
    expect(row('SpellingOffForNote').getAttribute('aria-checked')).toBe('false');
  });

  it("ticks the note's own list once it has one", () => {
    open(statusWith({ mode: 'custom', languages: ['es-ES'], effective: ['es-ES'] }, ['en-US', 'es-ES']));

    expect(row('English').getAttribute('aria-checked')).toBe('false');
    expect(row('Spanish').getAttribute('aria-checked')).toBe('true');
  });

  it('ticks only Off for this note on a note that is not checked', () => {
    open(statusWith({ mode: 'off', languages: [], effective: [] }));

    expect(row('English').getAttribute('aria-checked')).toBe('false');
    expect(row('SpellingOffForNote').getAttribute('aria-checked')).toBe('true');
  });

  it('leaves out Same as Settings while the note follows them', () => {
    open(DEFAULTS);

    expect(rows().map(text)).not.toContain('SpellingSameAsSettings');
  });

  it('shows Same as Settings once the note differs', () => {
    open(statusWith({ mode: 'custom', languages: ['es-ES'], effective: ['es-ES'] }));

    expect(rows().map(text)).toContain('SpellingSameAsSettings');
  });

  it('shows Same as Settings for a note that is off', () => {
    open(statusWith({ mode: 'off', languages: [], effective: [] }));

    expect(rows().map(text)).toContain('SpellingSameAsSettings');
  });

  it('shows how many words are ignored on the right of that row', () => {
    queryClient.setQueryData([...PROOFING_IGNORES_KEY, NOTE_ID], { words: ['a', 'b', 'c'] });
    open(DEFAULTS);

    expect(text(row('SpellingManageIgnored'))).toBe('SpellingManageIgnored3');
  });

  it('shows no count while no words are ignored', () => {
    queryClient.setQueryData([...PROOFING_IGNORES_KEY, NOTE_ID], { words: [] });
    open(DEFAULTS);

    expect(text(row('SpellingManageIgnored'))).toBe('SpellingManageIgnored');
  });

  it('has no row for the old defaults caption, skip or settings entries', () => {
    open(DEFAULTS);

    const labels = rows().map(text).join('|');
    expect(labels).not.toContain('SpellingUseDefaults');
    expect(labels).not.toContain('SpellingSkipNote');
    expect(labels).not.toContain('SpellingSettings');
  });
});

describe('what the rows write', () => {
  const TWO = statusWith({ mode: 'default', languages: [], effective: ['en-US'] }, ['en-US', 'es-ES']);

  it('copies the defaults before changing them', async () => {
    open(TWO);

    await choose('English');

    expect(setNoteLanguages).toHaveBeenCalledWith(NOTE_ID, { mode: 'custom', languages: ['es-ES'] });
  });

  it('writes off rather than an empty list when the last language goes', async () => {
    open(statusWith({ mode: 'custom', languages: ['es-ES'], effective: ['es-ES'] }));

    await choose('Spanish');

    expect(setNoteLanguages).toHaveBeenCalledWith(NOTE_ID, { mode: 'off' });
  });

  it('writes default when the ticks come out equal to the defaults', async () => {
    open(statusWith({ mode: 'custom', languages: ['es-ES'], effective: ['es-ES'] }, ['en-US', 'es-ES']));

    await choose('English');

    expect(setNoteLanguages).toHaveBeenCalledWith(NOTE_ID, { mode: 'default' });
  });

  it('turns a note back on with the language that was ticked', async () => {
    open(statusWith({ mode: 'off', languages: [], effective: [] }, ['en-US', 'es-ES']));

    await choose('Spanish');

    expect(setNoteLanguages).toHaveBeenCalledWith(NOTE_ID, { mode: 'custom', languages: ['es-ES'] });
  });

  it('turns checking off from the Off row', async () => {
    open(DEFAULTS);

    await choose('SpellingOffForNote');

    expect(setNoteLanguages).toHaveBeenCalledWith(NOTE_ID, { mode: 'off' });
  });

  it('does nothing when Off is chosen on a note that is already off', async () => {
    open(statusWith({ mode: 'off', languages: [], effective: [] }));

    await choose('SpellingOffForNote');

    expect(setNoteLanguages).not.toHaveBeenCalled();
  });

  it('puts a note back on the defaults', async () => {
    open(statusWith({ mode: 'custom', languages: ['es-ES'], effective: ['es-ES'] }));

    await choose('SpellingSameAsSettings');

    expect(setNoteLanguages).toHaveBeenCalledWith(NOTE_ID, { mode: 'default' });
  });

  it('invalidates the status after every write, so the checker rebuilds', async () => {
    open(TWO);
    invalidations.length = 0;

    await choose('Spanish');

    expect(setNoteLanguages).toHaveBeenCalledTimes(1);
    expect(invalidations).toContainEqual({ queryKey: PROOFING_STATUS_KEY });
  });

  it('leaves the note as it was when the write is refused, and goes back for the truth', async () => {
    open(TWO);
    invalidations.length = 0;
    setNoteLanguages.mockRejectedValueOnce(new Error('refused'));

    await choose('Spanish');

    expect(row('Spanish').getAttribute('aria-checked')).toBe('true');
    expect(row('English').getAttribute('aria-checked')).toBe('true');
    expect(invalidations).toContainEqual({ queryKey: PROOFING_STATUS_KEY });
  });
});

describe('two ticks before either has come back', () => {
  const TWO = statusWith({ mode: 'default', languages: [], effective: ['en-US'] }, ['en-US', 'es-ES']);

  it('composes the second on the first rather than on the stale status', async () => {
    const waiting = gateWrites();
    open(TWO);

    await choose('Spanish');
    expect(bodyOf(0)).toEqual({ mode: 'custom', languages: ['en-US'] });

    // Nothing has come back and nothing has refetched, so the status still says
    // this note follows the defaults. The second tick must not read it.
    await choose('English');
    await act(async () => {
      waiting[0]();
      await settle();
    });

    expect(setNoteLanguages).toHaveBeenCalledTimes(2);
    expect(bodyOf(1)).toEqual({ mode: 'off' });
  });

  it('sends them one after the other rather than side by side', async () => {
    const waiting = gateWrites();
    open(TWO);

    await choose('Spanish');
    expect(setNoteLanguages).toHaveBeenCalledTimes(1);

    await choose('English');
    expect(setNoteLanguages, 'the second write went out beside the first').toHaveBeenCalledTimes(1);

    await act(async () => {
      waiting[0]();
      await settle();
    });

    expect(setNoteLanguages).toHaveBeenCalledTimes(2);
  });

  it('keeps the menu standing across both', async () => {
    gateWrites();
    open(TWO);

    await choose('Spanish');

    expect(
      rows().some((element) => text(element) === 'English'),
      'the menu closed on a language tick',
    ).toBe(true);
  });
});

describe('staying open', () => {
  it('closes on the rows that are not a tick among several', async () => {
    open(statusWith({ mode: 'custom', languages: ['es-ES'], effective: ['es-ES'] }));

    await choose('SpellingSameAsSettings');

    expect(rows()).toHaveLength(0);
  });
});
