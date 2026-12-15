// @vitest-environment jsdom

import { QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { refreshAppliedChanges } from '@/sync/applied';

import type { SaveState } from '../authority/authority';
import { useSyncReload } from './useSyncReload';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Probe({ noteId, saveState, reload }: { noteId: string; saveState: SaveState; reload: () => void }) {
  useSyncReload(noteId, saveState, reload);
  return null;
}

let container: HTMLDivElement;
let root: Root;
const client = new QueryClient();

beforeEach(() => {
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
});

function mount(saveState: SaveState, reload: () => void) {
  act(() => root.render(<Probe noteId="n1" saveState={saveState} reload={reload} />));
}

function apply(ids: Record<string, string[]>, kinds = ['note']) {
  refreshAppliedChanges({ kinds, ids }, client, async () => {});
}

describe('useSyncReload', () => {
  it.each(['loaded', 'saved'] as const)('reloads a %s note that sync rewrote', (state) => {
    const reload = vi.fn();
    mount(state, reload);
    apply({ note: ['n1'] });
    expect(reload).toHaveBeenCalledOnce();
  });

  it('reloads when the host named only the kind', () => {
    const reload = vi.fn();
    mount('saved', reload);
    apply({});
    expect(reload).toHaveBeenCalledOnce();
  });

  it('leaves another note alone', () => {
    const reload = vi.fn();
    mount('saved', reload);
    apply({ note: ['n2'] });
    apply({ mindmap: ['n1'] }, ['mindmap']);
    expect(reload).not.toHaveBeenCalled();
  });

  it.each(['dirty', 'saving', 'retrying', 'save_failed', 'version_conflict'] as const)(
    'keeps unsaved edits while %s',
    (state) => {
      const reload = vi.fn();
      mount(state, reload);
      apply({ note: ['n1'] });
      expect(reload).not.toHaveBeenCalled();
    },
  );

  it('reads the save state at the moment the run lands', () => {
    const reload = vi.fn();
    mount('dirty', reload);
    mount('saved', reload);
    apply({ note: ['n1'] });
    expect(reload).toHaveBeenCalledOnce();
  });

  it('stops listening when the editor closes', () => {
    const reload = vi.fn();
    mount('saved', reload);
    act(() => root.render(null));
    apply({ note: ['n1'] });
    expect(reload).not.toHaveBeenCalled();
  });
});
