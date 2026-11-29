import type { Node as PMNode } from 'prosemirror-model';
import type { CommitNoteContentDto, NoteCommitResultDto } from '@/api/types';
import type { CommitOutcome, NoteSnapshot, Persist } from '../authority/authority';
import type { Block } from '../model/types';
import { serializeBlocks } from '../model/wire';

export type CommitTransport = (
  noteId: string,
  body: CommitNoteContentDto,
) => Promise<NoteCommitResultDto>;

export interface PersistDeps {
  fromDoc(doc: PMNode): Block[];
  readonly commit: CommitTransport;
  readonly sessionId?: string;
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
  }
}

export function createPersist(deps: PersistDeps): Persist {
  const sessionId = deps.sessionId ?? crypto.randomUUID();

  return async (snapshot: NoteSnapshot): Promise<CommitOutcome> => {
    const blocks = serializeBlocks(deps.fromDoc(snapshot.doc));
    const result = await deps.commit(snapshot.noteId, {
      // The server checks conflicts against the version the snapshot was based on.
      baseVer: snapshot.ver,
      requestId: requestIdOf(sessionId, snapshot.rev),
      blocks,
    });
    return toCommitOutcome(result);
  };
}
