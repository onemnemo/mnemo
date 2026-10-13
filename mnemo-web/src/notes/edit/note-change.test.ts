import { describe, expect, it } from 'vitest';

import type { NoteStatus } from '../authority/authority';
import { decideNoteChange, stillIdle, type EditorActivity, type NoteChangeNotice } from './note-change';

function status(patch: Partial<NoteStatus> = {}): NoteStatus {
  return { noteId: 'n', sid: 's', ver: 5, rev: 0, saveState: 'loaded', dirty: false, ...patch };
}

function notice(patch: Partial<NoteChangeNotice> = {}): NoteChangeNotice {
  return { noteId: 'n', ver: 6, kind: 'content', ...patch };
}

const idle: EditorActivity = { focused: false, composing: false };

describe('deciding what a change made elsewhere means for an open note', () => {
  it('rebuilds a clean, idle editor on a newer body', () => {
    expect(decideNoteChange(notice(), status(), idle)).toBe('reload');
  });

  it('offers the newer version instead of rebuilding under a focused editor', () => {
    expect(decideNoteChange(notice(), status(), { focused: true, composing: false })).toBe('offer');
  });

  it('offers the newer version instead of rebuilding mid composition', () => {
    expect(decideNoteChange(notice(), status(), { focused: false, composing: true })).toBe('offer');
  });

  it('keeps unsaved text and asks for the conflict to show', () => {
    expect(decideNoteChange(notice(), status({ dirty: true, saveState: 'dirty' }), idle)).toBe('flag');
  });

  it('treats a save in flight as unsaved text', () => {
    expect(decideNoteChange(notice(), status({ saveState: 'saving' }), idle)).toBe('flag');
  });

  it('says nothing more once the conflict is already showing', () => {
    expect(decideNoteChange(notice(), status({ dirty: true, saveState: 'version_conflict' }), idle)).toBe('ignore');
  });

  it('ignores a version the editor already holds or has passed', () => {
    expect(decideNoteChange(notice({ ver: 5 }), status(), idle)).toBe('ignore');
    expect(decideNoteChange(notice({ ver: 4 }), status(), idle)).toBe('ignore');
  });

  it('refreshes metadata whatever the editor holds, without touching the document', () => {
    expect(decideNoteChange(notice({ kind: 'metadata', ver: 5 }), status({ dirty: true }), idle)).toBe('refresh-metadata');
  });

  it('reports a delete, and ignores another note or a note with no session', () => {
    expect(decideNoteChange(notice({ kind: 'deleted' }), status(), idle)).toBe('deleted');
    expect(decideNoteChange(notice({ noteId: 'other' }), status(), idle)).toBe('ignore');
    expect(decideNoteChange(notice(), null, idle)).toBe('ignore');
  });
});

describe('whether the editor is still idle after a fetch', () => {
  it('is idle when nothing moved', () => {
    expect(stillIdle(status(), status(), idle)).toBe(true);
  });

  it('is not idle after a keystroke, focus or a composition', () => {
    expect(stillIdle(status(), status({ rev: 1, dirty: true }), idle)).toBe(false);
    expect(stillIdle(status(), status(), { focused: true, composing: false })).toBe(false);
    expect(stillIdle(status(), status(), { focused: false, composing: true })).toBe(false);
    expect(stillIdle(status(), null, idle)).toBe(false);
  });
});
