// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';

import { createNoteAuthority, type CommitOutcome, type Persist } from '../authority/authority';
import type { EditorHandle } from '../authority/handle';
import { buildNoteEditState } from '../edit/build-edit-state';
import { scaleFixture } from '../editor/mapper/fixtures';
import { mountEditor, type MountedEditor } from '../editor/view/mount';
import { startAutosave, type Clock } from './autosave';

afterEach(() => {
  document.body.replaceChildren();
});

const idleClock: Clock = {
  now: () => 1_000,
  schedule: () => () => {},
};

const persist: Persist = async (snapshot): Promise<CommitOutcome> => ({
  status: 'applied',
  ver: snapshot.ver + 1,
});

function countingHandle(inner: EditorHandle): { handle: EditorHandle; reads: () => number } {
  let reads = 0;
  return {
    reads: () => reads,
    handle: {
      get state() {
        reads += 1;
        return inner.state;
      },
      apply: (tr) => inner.apply(tr),
      destroy: () => {
        inner.destroy();
      },
    },
  };
}

function chunkedMount(blockCount: number, firstChunkSize: number): MountedEditor {
  const built = buildNoteEditState(scaleFixture(blockCount).blocks);
  if (!built.ok) throw new Error('fixture failed to build');
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  return mountEditor({
    mount,
    state: built.state,
    registry: built.registry,
    chunkThreshold: firstChunkSize,
    firstChunkSize,
    chunkSize: firstChunkSize,
    schedule: () => {},
  });
}

describe('starting autosave over a freshly mounted session', () => {
  it('reads the handle state zero times', () => {
    const mounted = chunkedMount(12, 3);
    const { handle, reads } = countingHandle(mounted.handle);
    const authority = createNoteAuthority({
      noteId: 'note-1',
      sid: 'n0001',
      ver: 7,
      state: mounted.view.state,
      handle,
    });

    const before = reads();
    const autosave = startAutosave({ authority, persist, clock: idleClock });

    expect(reads() - before).toBe(0);

    autosave.destroy();
    mounted.destroy();
  });

  it('leaves the mount still chunked, so the background frames have work left', () => {
    const mounted = chunkedMount(12, 3);
    const authority = createNoteAuthority({
      noteId: 'note-1',
      sid: 'n0001',
      ver: 7,
      state: mounted.view.state,
      handle: mounted.handle,
    });

    const autosave = startAutosave({ authority, persist, clock: idleClock });
    expect(authority.status().saveState).toBe('loaded');

    expect(mounted.view.state.doc.childCount).toBe(3);

    autosave.destroy();
    mounted.destroy();
  });

  it('still reports the same status a snapshot would', () => {
    const mounted = chunkedMount(12, 3);
    const authority = createNoteAuthority({
      noteId: 'note-1',
      sid: 'n0001',
      ver: 7,
      state: mounted.view.state,
      handle: mounted.handle,
    });

    const status = authority.status();
    const snapshot = authority.snapshot();
    expect(status).toEqual({
      noteId: snapshot.noteId,
      sid: snapshot.sid,
      ver: snapshot.ver,
      rev: snapshot.rev,
      saveState: snapshot.saveState,
      dirty: snapshot.dirty,
    });

    mounted.destroy();
  });
});
