import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { useT } from '@/i18n/useT';
import { isComposingKey } from '@/lib/composing';
import { FillingDatabaseContext } from '@/lib/scroller-context';
import { cn } from '@/lib/utils';

import type { DatabaseReadServices } from '../registry/types';

const MAX_TITLE = 200;

function DatabaseTitleField({
  title,
  onRename,
  autoFocus,
  onFocused,
}: {
  title: string;
  onRename: (title: string) => void;
  autoFocus?: boolean;
  onFocused?: () => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!autoFocus) return;
    // Leaves focus alone if the person moved on to another pane or dialog before the database loaded.
    const active = document.activeElement;
    const editor = field.current?.closest(".ProseMirror");
    if (!active || active === document.body || (editor && editor.contains(active))) field.current?.focus({ preventScroll: true });
    onFocused?.();
  }, [autoFocus, onFocused]);
  // The typed name stays shown until the saved title arrives, so the old one does not flash back.
  useEffect(() => setDraft(null), [title]);
  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false;
      setDraft(null);
      return;
    }
    if (draft === null) return;
    if (draft.trim() === title.trim()) setDraft(null);
    else onRename(draft.trim());
  };
  return (
    <input
      ref={field}
      value={draft ?? title}
      maxLength={MAX_TITLE}
      aria-label={t('NotesEditor', 'DatabaseTitleField')}
      placeholder={t('NotesEditor', 'DatabaseUntitled')}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (isComposingKey(event)) return;
        if (event.key === 'Enter') {
          event.currentTarget.blur();
        } else if (event.key === 'Escape') {
          cancelled.current = true;
          event.currentTarget.blur();
        }
      }}
      className="block h-8 w-full min-w-0 rounded-sm bg-transparent text-[20px] leading-8 font-semibold text-ink outline-none placeholder:text-ink-3"
    />
  );
}

/**
 * The title line, and the place the view tabs go. With no tabs the header is the title alone, and
 * a page database, whose note title is already the page title, has no header at all.
 */
export function DatabaseHeader({
  title,
  onRename,
  viewTabs,
  tools,
  focusTitle,
  onTitleFocused,
}: {
  /** Null for a page database. An empty string is an inline database nobody has named. */
  title: string | null;
  /** Makes the title a field. Called with the new name when it changes. */
  onRename?: (title: string) => void;
  /** Puts the caret in the title field when it appears, as for a database made a moment ago. */
  focusTitle?: boolean;
  onTitleFocused?: () => void;
  /** The view tab bar, drawn under the title. Absent until there are tabs to show. */
  viewTabs?: ReactNode;
  /** Controls at the right end of the tab bar. */
  tools?: ReactNode;
}) {
  const t = useT();
  if (title === null && viewTabs == null) return null;
  const untitled = title !== null && title.trim() === '';
  return (
    <div className={viewTabs != null ? 'mb-2.5' : 'mb-1.5'}>
      {title !== null && (
        onRename ? (
          <DatabaseTitleField title={title} onRename={onRename} autoFocus={focusTitle} onFocused={onTitleFocused} />
        ) : (
          <div className={cn('min-h-8 text-[20px] leading-8 font-semibold', untitled ? 'text-ink-3' : 'text-ink')}>
            {untitled ? t('NotesEditor', 'DatabaseUntitled') : title}
          </div>
        )
      )}
      {viewTabs != null && (
        <div data-slot="database-view-tabs" className={cn('relative flex items-center gap-2', title !== null && 'mt-1.5')}>
          {viewTabs}
          {tools != null && (
            <div className="flex shrink-0 items-center gap-0.5">
              {tools}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** A database inside a note, drawn by the view its services carry. */
export function DatabaseBlock({
  services,
  databaseId,
  editable = false,
}: {
  services: DatabaseReadServices;
  databaseId: string;
  /** Whether the note is editable, read once when the block was made. */
  editable?: boolean;
}) {
  const { View } = services;
  const fills = useContext(FillingDatabaseContext) === databaseId;
  return (
    <div data-fills-page={fills ? '' : undefined}>
      <View databaseId={databaseId} editable={editable} />
    </div>
  );
}
