// What an open note does about a write from elsewhere: only a clean, idle editor is ever rebuilt.

import type { NoteStatus } from '../authority/authority';

export interface NoteChangeNotice {
  readonly noteId: string;
  readonly ver: number;
  readonly kind: 'content' | 'metadata' | 'deleted';
}

export type NoteChangeAction =
  /** Nothing to do: the notice is old news, about another note, or about something not shown. */
  | 'ignore'
  /** Only the title, tags or cover moved: refetch the note and leave the document alone. */
  | 'refresh-metadata'
  /** The body moved, nothing is unsaved and nobody is typing: rebuild on the stored version. */
  | 'reload'
  /** The body moved but the user is in the editor: offer the newer version instead. */
  | 'offer'
  /** The body moved and there is unsaved text: keep it and surface the conflict. */
  | 'flag'
  /** The note is gone: the editor becomes read-only. */
  | 'deleted';

/** Whether the user is in the editor right now, by focus or by an open composition. */
export interface EditorActivity {
  readonly focused: boolean;
  readonly composing: boolean;
}

export function decideNoteChange(
  notice: NoteChangeNotice,
  status: NoteStatus | null,
  activity: EditorActivity,
): NoteChangeAction {
  if (!status || notice.noteId !== status.noteId) return 'ignore';
  if (notice.kind === 'deleted') return 'deleted';
  if (notice.kind === 'metadata') return 'refresh-metadata';

  // An echo or a late event carries a version the editor already has.
  if (notice.ver <= status.ver) return 'ignore';
  // Already told the user, and autosave has stopped on purpose.
  if (status.saveState === 'version_conflict') return 'ignore';

  if (status.dirty || status.saveState === 'saving') return 'flag';
  return activity.focused || activity.composing ? 'offer' : 'reload';
}

/** Whether a refetch that took a while left the editor as idle as it found it. */
export function stillIdle(before: NoteStatus, after: NoteStatus | null, activity: EditorActivity): boolean {
  return after !== null && !after.dirty && after.rev === before.rev && !activity.focused && !activity.composing;
}
