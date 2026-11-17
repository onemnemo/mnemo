import { useEffect } from 'react';

import { useT } from '@/i18n/useT';
import { toast } from '@/stores/toast';

const told = new Set<string>();

/** Test seam: forget which notes have already been told about. */
export function resetProofingPausedToasts(): void {
  told.clear();
}

/** Says once per note per session that spelling paused, in a toast rather than on the page. */
export function useProofingPausedToast(noteId: string, paused: boolean): void {
  const t = useT();
  useEffect(() => {
    if (!paused || told.has(noteId)) return;
    told.add(noteId);
    toast.info(t('NotesEditor', 'ProofingPausedNotice'));
  }, [noteId, paused, t]);
}
