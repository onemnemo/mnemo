// @vitest-environment jsdom

import { act, StrictMode, type RefObject } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it } from 'vitest';

import type { NoteSummaryDto } from '@/api/types';

import { noteListKey } from '../api';
import { usePageFill, useWiderThan, type PageFill } from './page-fill';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let client: QueryClient;
let seen: Record<string, PageFill | null>;

function Reader({ name, noteId, note }: { name: string; noteId: string; note?: NoteSummaryDto }) {
  seen[name] = usePageFill(noteId, note);
  return null;
}

const page = (pageDatabaseId?: string) => ({ id: 'n1', pageDatabaseId }) as NoteSummaryDto;
// The query cache tells its readers on a timer.
const list = (...notes: NoteSummaryDto[]) =>
  act(async () => {
    client.setQueryData(noteListKey, notes);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

function render(...readers: { name: string; note?: NoteSummaryDto }[]) {
  act(() =>
    root.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          {readers.map((reader) => (
            <Reader key={reader.name} noteId="n1" {...reader} />
          ))}
        </QueryClientProvider>
      </StrictMode>,
    ),
  );
}

beforeEach(() => {
  localStorage.clear();
  client = new QueryClient();
  seen = {};
  root = createRoot(document.createElement('div'));
});

afterEach(() => {
  act(() => root.unmount());
  client.clear();
});

it('fills the page of a database and no other note', () => {
  render({ name: 'page', note: page('db') }, { name: 'plain', note: page() });
  expect(seen.page).toMatchObject({ databaseId: 'db', filled: true });
  expect(seen.plain).toBeNull();
});

it('follows the list, before the note is read and after its database is gone', async () => {
  render({ name: 'unread' }, { name: 'read', note: page('db') });
  expect(seen.unread).toBeNull();

  await list(page('db'));
  expect(seen.unread).toMatchObject({ databaseId: 'db', filled: true });

  await list(page());
  expect(seen.read).toBeNull();
});

it('keeps the note width for that database in every reader until it is switched back', () => {
  render({ name: 'a', note: page('db') }, { name: 'b', note: page('db') }, { name: 'other', note: page('db2') });
  act(() => seen.a!.toggle());
  expect([seen.a!.filled, seen.b!.filled, seen.other!.filled]).toEqual([false, false, true]);
  act(() => seen.b!.toggle());
  expect(seen.a!.filled).toBe(true);
  expect(localStorage.length).toBe(0);
});

it('says whether the pane has more room than a note', () => {
  const pane = { clientWidth: 900 } as HTMLElement;
  const ref: RefObject<HTMLElement> = { current: pane };
  const results: boolean[] = [];
  function Pane({ width, watch }: { width: number; watch: boolean }) {
    results.push(useWiderThan(ref, width, watch));
    return null;
  }
  const last = (width: number, watch = true) => {
    act(() => root.render(<Pane width={width} watch={watch} />));
    return results.at(-1);
  };
  expect([last(832), last(900), last(832, false)]).toEqual([true, false, false]);
});
