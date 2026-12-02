import { useEffect, useRef } from 'react';

import type { NoteDto } from '@/api/types';
import { noteKey, onNotesImported } from '../api';
import type { NoteStatus } from '../authority/authority';

interface ReloadAfterImportOptions {
  noteId: string;
  status: () => NoteStatus | null;
  onRemount: () => void;
}

// Unsaved text is left alone because the version conflict on save already reports it.
export function useReloadAfterImport(options: ReloadAfterImportOptions): void {
  const latest = useRef(options);
  latest.current = options;

  useEffect(
    () =>
      onNotesImported((client) => {
        const { noteId, status, onRemount } = latest.current;
        const stored = client.getQueryData<NoteDto>(noteKey(noteId));
        const open = status();
        if (!stored || !open) return;
        if (stored.ver <= open.ver || open.dirty || open.saveState === 'saving') return;
        onRemount();
      }),
    [],
  );
}
