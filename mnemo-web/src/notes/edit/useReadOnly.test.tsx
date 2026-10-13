// @vitest-environment jsdom

// A read-only editor that is remounted must not touch its destroyed view, under StrictMode.

import { StrictMode, act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useSettingsStore } from '@/settings/store';
import { defaultTextStyle, type Block } from '../model/types';
import { buildNoteEditState, type NoteEditState } from './build-edit-state';
import { useNoteSession } from './useNoteSession';
import { useReadOnly } from './useReadOnly';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const block: Block = {
  id: 'id-0',
  sid: 's0000',
  type: 'Text',
  spans: [{ kind: 'text', text: 'hello', style: { ...defaultTextStyle } }],
  payload: { kind: 'empty' },
  meta: {},
  order: 0,
  children: null,
};

let built: Extract<NoteEditState, { ok: true }>;
let container: HTMLElement;
let root: Root;

function Editor() {
  const { ref, view } = useNoteSession({
    noteId: 'n',
    sid: 'n0001',
    ver: 1,
    state: built.state,
    registry: built.registry,
    persist: () => Promise.resolve({ status: 'applied', ver: 2 }),
  });
  useReadOnly(view, true);
  return <div ref={ref} />;
}

function Surface() {
  const [nonce, setNonce] = useState(0);
  return (
    <>
      <button onClick={() => setNonce(nonce + 1)}>remount</button>
      <Editor key={nonce} />
    </>
  );
}

beforeEach(() => {
  const state = buildNoteEditState([block]);
  if (!state.ok) throw new Error('quarantined');
  built = state;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  useSettingsStore.setState({ values: {}, loaded: true });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('a read-only editor', () => {
  it('can be remounted and unmounted without touching its destroyed view', () => {
    act(() =>
      root.render(
        <StrictMode>
          <Surface />
        </StrictMode>,
      ),
    );

    expect(() => act(() => container.querySelector('button')!.click())).not.toThrow();
    expect(container.querySelector('.ProseMirror')).not.toBeNull();
  });
});
