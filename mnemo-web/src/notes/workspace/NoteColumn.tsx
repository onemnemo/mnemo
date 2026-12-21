import type { CSSProperties, ReactNode } from 'react';

import { cn } from '@/lib/utils';

import { useEditorMeasure } from './useEditorMeasure';

/**
 * The column a note is written in. A filled column is as wide as the pane but the text keeps the note width at its
 * left edge. Only the database of a page database uses the full width. It reads the width from this container (see
 * `data-fills-page`). The controls beside its rows need a wider margin than text.
 */
export function NoteColumn({
  filled,
  overhang = 0,
  className,
  children,
}: {
  filled: boolean;
  /**
   * How far past the note width a wide table or board may run. The database that fills the page has none (see
   * `--db-reach`).
   */
  overhang?: number;
  className?: string;
  children: ReactNode;
}) {
  const { measure, maxWidth } = useEditorMeasure();
  return (
    <div className={cn('mx-auto w-full', filled ? '@container px-19' : 'px-14', className)} style={{ maxWidth: filled ? undefined : maxWidth, '--note-overhang': `${String(overhang)}px` } as CSSProperties}>
      <div style={{ maxWidth: measure }}>{children}</div>
    </div>
  );
}
