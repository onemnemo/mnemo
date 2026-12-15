/** Loading and loaded show nothing so opening a note never flashes "Saved". */

import type { SaveState } from '../authority/authority';

export type SaveTone = 'quiet' | 'warning' | 'danger';

export interface SaveStateViewOptions {
  readonly autosave: boolean;
}

export interface SaveStateView {
  readonly labelKey: string;
  readonly descriptionKey?: string;
  readonly tone: SaveTone;
  readonly showReload: boolean;
  /** Whether to offer saving this text over the stored version. Only a version conflict does. */
  readonly showKeepMine: boolean;
  readonly showRetrySave: boolean;
}

/** `invalid_document` returns null because such a note never mounts an editor. */
export function describeSaveState(state: SaveState, options: SaveStateViewOptions): SaveStateView | null {
  const { autosave } = options;
  switch (state) {
    case 'loading':
    case 'loaded':
    case 'invalid_document':
      return null;
    case 'dirty':
      return autosave ? null : quiet('SaveStateUnsaved');
    case 'saving':
      return autosave ? null : quiet('SaveStateSaving');
    case 'saved':
      return autosave ? null : quiet('SaveStateSaved');
    case 'recovered':
      // Shown with autosave on too so an earlier failure message clears.
      return quiet('SaveStateRecovered');
    case 'retrying':
      return { labelKey: 'SaveStateRetrying', tone: 'warning', showReload: false, showKeepMine: false, showRetrySave: false };
    case 'save_failed':
      return {
        labelKey: 'SaveStateFailed',
        // Failed saves are only retried under autosave. Without it the user gets a button.
        descriptionKey: autosave ? 'SaveStateFailedDescription' : undefined,
        tone: 'danger',
        showReload: false,
        showKeepMine: false,
        showRetrySave: !autosave,
      };
    case 'version_conflict':
      return {
        labelKey: 'SaveStateConflict',
        descriptionKey: 'SaveStateConflictDescription',
        tone: 'danger',
        showReload: true,
        showKeepMine: true,
        showRetrySave: false,
      };
  }
}

function quiet(labelKey: string): SaveStateView {
  return { labelKey, tone: 'quiet', showReload: false, showKeepMine: false, showRetrySave: false };
}
