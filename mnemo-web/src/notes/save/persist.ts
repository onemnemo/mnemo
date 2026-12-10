import type { Node as PMNode } from 'prosemirror-model';
import type { CommitNoteChangeDto, CommitNoteContentDto, NoteCommitResultDto } from '@/api/types';
import type { CommitOutcome, NoteSnapshot, Persist } from '../authority/authority';
import { changeBetween } from './change';
import type { Block } from '../model/types';
import { serializeBlocks } from '../model/wire';

export type CommitTransport = (
  noteId: string,
  body: CommitNoteContentDto,
) => Promise<NoteCommitResultDto>;

export type ChangeTransport = (
  noteId: string,
  body: CommitNoteChangeDto,
) => Promise<NoteCommitResultDto>;

export interface PersistDeps {
  fromDoc(doc: PMNode, from?: number, to?: number): Block[];
  readonly commit: CommitTransport;
  readonly commitChange?: ChangeTransport;
  /** The document the editor opened with and the version it was read at. */
  readonly opened?: SavedDoc;
  readonly sessionId?: string;
}

interface SavedDoc {
  readonly doc: PMNode;
  readonly ver: number;
}

/** The session id keeps the id unique because a revision restarts at 0 on each open. */
export function requestIdOf(sessionId: string, rev: number): string {
  return `${sessionId}:${String(rev)}`;
}

/** AlreadyApplied counts as applied because a retry may have landed after a lost reply. */
export function toCommitOutcome(result: NoteCommitResultDto): CommitOutcome {
  switch (result.outcome) {
    case 'Applied':
    case 'AlreadyApplied':
      return { status: 'applied', ver: result.ver };
    case 'Stale':
      return { status: 'conflict', ver: result.ver };
    case 'NotFound':
      return { status: 'failed', error: new Error('the note no longer exists') };
    case 'Mismatch':
      return { status: 'failed', error: new Error('the change does not fit the stored note') };
  }
}

export function createPersist(deps: PersistDeps): Persist {
  const sessionId = deps.sessionId ?? crypto.randomUUID();

  let saved = deps.opened ?? null;

  async function send(snapshot: NoteSnapshot): Promise<NoteCommitResultDto> {
    // The server checks conflicts against the version the snapshot was based on.
    const head = { baseVer: snapshot.ver, requestId: requestIdOf(sessionId, snapshot.rev) };
    const change = deps.commitChange && saved?.ver === snapshot.ver ? changeBetween(saved.doc, snapshot.doc) : null;
    if (deps.commitChange && change) {
      const { from, to, ...fields } = change;
      const blocks = serializeBlocks(deps.fromDoc(snapshot.doc, from, to));
      const result = await deps.commitChange(snapshot.noteId, { ...head, from, ...fields, blocks });
      if (result.outcome !== 'Mismatch') return result;
      console.warn('[notes] the stored note did not match the editor, so the whole note is saved');
    }
    return deps.commit(snapshot.noteId, { ...head, blocks: serializeBlocks(deps.fromDoc(snapshot.doc)) });
  }

  return async (snapshot: NoteSnapshot): Promise<CommitOutcome> => {
    const outcome = toCommitOutcome(await send(snapshot));
    if (outcome.status === 'applied') saved = { doc: snapshot.doc, ver: outcome.ver };
    return outcome;
  };
}
