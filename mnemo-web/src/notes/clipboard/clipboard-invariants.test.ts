// @vitest-environment node

import { afterEach, describe, expect, it } from 'vitest';
import { Selection, type EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { undo } from 'prosemirror-history';

import { block, resetFixtureIds, span } from '../editor/mapper/fixtures';
import { buildNoteEditState } from '../edit/build-edit-state';
import { blockSelectionKey } from '../selection/block-selection-plugin';
import { withFreshIdentity } from './clear-identity';
import { buildCopySlice } from './copy';
import { clearStashedSlice, stashSlice } from './internal-buffer';
import { handleInternalPaste } from './paste';
import { placeBlockRun } from './place-blocks';
import { MNEMO_CLIPBOARD_MIME } from './write-clipboard';
import type { Block } from '../model/types';

afterEach(() => clearStashedSlice());

function textBlocks(count: number): Block[] {
  resetFixtureIds();
  return Array.from({ length: count }, (_, i) => block('Text', [span(`para ${i}`)]));
}

function selectAll(state: EditorState, sids: readonly string[]): EditorState {
  return state.apply(
    state.tr.setMeta(blockSelectionKey, {
      type: 'set',
      selection: { selected: new Set(sids), anchorSid: sids[0] },
    }),
  );
}

function bufferedClipboard(copy: { slice: import('prosemirror-model').Slice; mode: 'blocks' | 'text' }): DataTransfer {
  const store = new Map<string, string>();
  const nonce = stashSlice(copy.slice, copy.mode);
  store.set(MNEMO_CLIPBOARD_MIME, JSON.stringify({ v: 1, nonce, mode: copy.mode, slice: copy.slice.toJSON() }));
  return {
    setData: (type: string, data: string) => store.set(type, data),
    getData: (type: string) => store.get(type) ?? '',
  } as unknown as DataTransfer;
}

describe('clipboard perf gate', () => {
  function measureCopyPaste(count: number): { copyMs: number; pasteMs: number; total: number } {
    const blocks = textBlocks(count);
    const built = buildNoteEditState(blocks);
    if (!built.ok) throw new Error('quarantined');
    let state = selectAll(built.state, blocks.map((b) => b.sid));

    const copyStart = performance.now();
    const copy = buildCopySlice(state, built.registry);
    const copyMs = performance.now() - copyStart;
    if (!copy) throw new Error('nothing copied');

    state = state.apply(state.tr.setSelection(Selection.atEnd(state.doc)));
    const prepared = withFreshIdentity(copy.slice, built.registry);

    const pasteStart = performance.now();
    state = state.apply(placeBlockRun(state, prepared));
    const pasteMs = performance.now() - pasteStart;

    return { copyMs, pasteMs, total: state.doc.childCount };
  }

  it('copies and places 500 blocks without a superlinear blowup', () => {
    measureCopyPaste(500);
    const { copyMs, pasteMs, total } = measureCopyPaste(500);

    expect(total).toBe(1000);

    expect(copyMs).toBeLessThan(1000);
    expect(pasteMs).toBeLessThan(1500);
  });

  it('places a run without the identity mint going quadratic in the block count', () => {
    measureCopyPaste(2000);
    const { pasteMs, total } = measureCopyPaste(2000);
    expect(total).toBe(4000);
    expect(pasteMs).toBeLessThan(1000);
  });
});

describe('clipboard one-event invariant', () => {
  it('a block paste is one document change and one undo step', () => {
    const blocks = textBlocks(3);
    const built = buildNoteEditState(blocks);
    if (!built.ok) throw new Error('quarantined');

    let state = built.state;
    let docChanges = 0;
    const view = {
      get state() {
        return state;
      },
      isDestroyed: false,
      dispatch(tr: import('prosemirror-state').Transaction) {
        if (tr.docChanged) docChanges += 1;
        state = state.apply(tr);
      },
    } as unknown as EditorView;

    state = selectAll(state, [blocks[0].sid, blocks[1].sid]);
    const copy = buildCopySlice(state, built.registry);
    expect(copy).not.toBeNull();
    const data = bufferedClipboard(copy!);

    state = state.apply(state.tr.setSelection(Selection.atEnd(state.doc)));
    const beforePaste = state.doc;

    docChanges = 0;
    expect(handleInternalPaste(view, data, built.registry)).toBe(true);

    expect(docChanges).toBe(1);
    expect(state.doc.childCount).toBe(5);

    undo(state, (tr) => {
      state = state.apply(tr);
    });
    expect(state.doc.eq(beforePaste)).toBe(true);
  });
});
