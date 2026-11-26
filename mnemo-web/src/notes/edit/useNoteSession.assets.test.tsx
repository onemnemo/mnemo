// @vitest-environment jsdom

import { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

import { defaultTextStyle } from '../model/types';
import { buildNoteEditState } from './build-edit-state';
import { useNoteSession } from './useNoteSession';

const api = vi.hoisted(() => ({
  open: vi.fn(),
  close: vi.fn(),
}));
vi.mock('../assets/api', () => ({
  openNoteAssetSession: api.open,
  closeNoteAssetSession: api.close,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const result = buildNoteEditState([
  {
    id: 'id-0',
    sid: 's0000',
    type: 'Text',
    spans: [{ kind: 'text', text: 'hi', style: { ...defaultTextStyle } }],
    payload: { kind: 'empty' },
    meta: {},
    order: 0,
    children: null,
  },
]);
if (!result.ok) throw new Error('quarantined');
const { state, registry } = result;

function Editor() {
  const { ref } = useNoteSession({
    noteId: 'n1',
    sid: 'n0001',
    ver: 1,
    state,
    registry,
    persist: async (snapshot) => ({ status: 'applied', ver: snapshot.ver + 1 }),
    autosave: { debounceMs: 60_000, maxWaitMs: 60_000 },
  });
  return <div ref={ref} />;
}

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

it('registers the asset session after the open, and never for a note closed first', async () => {
  vi.useFakeTimers();
  api.open.mockResolvedValue('session-1');
  api.close.mockResolvedValue(undefined);
  const container = document.createElement('div');
  const root = createRoot(container);

  act(() => root.render(<Editor />));
  expect(api.open).not.toHaveBeenCalled();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  expect(api.open).toHaveBeenCalledTimes(1);

  await act(async () => root.unmount());
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10);
  });
  expect(api.close).toHaveBeenCalledWith('session-1');

  api.open.mockClear();
  const second = createRoot(document.createElement('div'));
  act(() => second.render(<StrictMode><Editor /></StrictMode>));
  await act(async () => second.unmount());
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  expect(api.open).not.toHaveBeenCalled();
});
