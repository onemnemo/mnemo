// Decides what an open note does about a write from elsewhere. Only a clean and idle editor is rebuilt.

import type { NoteStatus } from '../authority/authority';

export interface NoteChangeNotice {
  readonly noteId: string;
  readonly ver: number;
  readonly kind: 'content' | 'metadata' | 'deleted';
}

export type NoteChangeAction =
  /** The notice is old, about another note or about something not shown. */
  | 'ignore'
  /** Only the title, tags or cover changed. The note is read again and the document stays as it is. */
  | 'refresh-metadata'
  /** The text changed and the editor is clean and idle. It is rebuilt. */
  | 'reload'
  /** The text changed while the user is in the editor. The newer version is offered. */
  | 'offer'
  /** The text changed and there is unsaved text. The conflict is shown. */
  | 'flag'
  /** The note is gone. The editor becomes read only. */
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
  // Autosave stops during a conflict. The user already sees the warning.
  if (status.saveState === 'version_conflict') return 'ignore';

  if (status.dirty || status.saveState === 'saving') return 'flag';
  return activity.focused || activity.composing ? 'offer' : 'reload';
}

/** Whether a refetch that took a while left the editor as idle as it found it. */
export function stillIdle(before: NoteStatus, after: NoteStatus | null, activity: EditorActivity): boolean {
  return after !== null && !after.dirty && after.rev === before.rev && !activity.focused && !activity.composing;
}
