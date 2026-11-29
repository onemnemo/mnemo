import type { MouseEvent } from 'react';

import { openNoteInPeek } from '@/peek/store';

export function peekOnAlt(id: string) {
  return (event: MouseEvent) => {
    if (!event.altKey) return;
    event.preventDefault();
    openNoteInPeek(id);
  };
}
