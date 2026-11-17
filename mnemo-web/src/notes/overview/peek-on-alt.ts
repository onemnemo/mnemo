import type { MouseEvent } from 'react';

import { openNoteInPeek } from '@/peek/store';

/** Alt+click opens the page in the side peek, as it does in the tree. */
export function peekOnAlt(id: string) {
  return (event: MouseEvent) => {
    if (!event.altKey) return;
    event.preventDefault();
    openNoteInPeek(id);
  };
}
