import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { EditorView } from 'prosemirror-view';
import { AppIcon } from '@/components/icon/AppIcon';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { FOCUS } from '@/components/ui/interaction';
import { useT } from '@/i18n/useT';
import { isComposingKey } from '@/lib/composing';
import { cn } from '@/lib/utils';
import type { BlockRegistry } from '../editor/registry/build';
import { useNoteFind } from './useNoteFind';

const PANEL_WIDTH = 540;
// Below this the panel runs past the editor's left edge instead of squeezing the field.
const PANEL_MIN_WIDTH = 440;
// Below this the replace toggle shows only its chevron.
const COMPACT_BELOW = 500;

function useAnchor(view: EditorView): { top: number; left: number; width: number } {
  const [anchor, setAnchor] = useState({ top: 72, left: 0, width: PANEL_WIDTH });

  useLayoutEffect(() => {
    const compute = () => {
      const host = view.dom.closest('main') ?? document.documentElement;
      const rect = host.getBoundingClientRect();
      const width = Math.max(PANEL_MIN_WIDTH, Math.min(PANEL_WIDTH, rect.width - 16));
      setAnchor({ top: rect.top + 8, left: Math.max(8, rect.right - width - 8), width });
    };
    compute();
    // The editor column also changes width when the sidebar or a side peek opens.
    const host = view.dom.closest('main');
    const observer = host && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(compute) : null;
    if (host) observer?.observe(host);
    window.addEventListener('resize', compute);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', compute);
    };
  }, [view]);

  return anchor;
}

function Field({ icon, invalid, children }: { icon: string; invalid?: boolean; children: ReactNode }) {
  return (
    <label
      className={cn(
        'notes-find-field flex h-8 min-w-0 flex-1 items-center gap-2.5 rounded-md px-2.5 text-ink-3',
        'transition-shadow duration-[var(--duration-fast)]',
        invalid
          ? 'shadow-[inset_0_0_0_1.5px_var(--danger)] focus-within:shadow-[inset_0_0_0_1.5px_var(--danger),0_0_0_3px_var(--danger-wash)]'
          : 'shadow-[inset_0_0_0_1px_var(--line)] focus-within:shadow-[inset_0_0_0_1.5px_var(--accent),0_0_0_3px_var(--accent-wash)]',
      )}
    >
      <AppIcon name={icon} size={15} strokeWidth={1.75} className="shrink-0" />
      {children}
    </label>
  );
}

const INPUT = 'notes-find-input min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-3';

interface ToggleChipProps {
  readonly active: boolean;
  readonly label: string;
  readonly title: string;
  readonly underline?: boolean;
  readonly onClick: () => void;
}

function ToggleChip({ active, label, title, underline, onClick }: ToggleChipProps) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'notes-find-chip inline-grid size-7 shrink-0 place-items-center rounded-md text-[14px] font-semibold text-ink-3',
        'transition-colors duration-[var(--duration-fast)] hover:bg-frame-hover hover:text-ink',
        'aria-pressed:bg-frame-active aria-pressed:text-ink',
        underline && 'underline decoration-[1.5px] underline-offset-[3px]',
        FOCUS,
      )}
    >
      {label}
    </button>
  );
}

export function FindReplaceOverlay({ view, registry }: { view: EditorView; registry: BlockRegistry }) {
  const t = useT();
  const find = useNoteFind(view, registry);
  const anchor = useAnchor(view);
  const findInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const wasReplaceOpen = useRef(find.replaceOpen);
  const replaceRowId = useId();
  const compact = anchor.width < COMPACT_BELOW;

  useEffect(() => {
    if (find.open) {
      const input = findInputRef.current;
      input?.focus();
      input?.select();
    }
  }, [find.open]);

  useEffect(() => {
    if (find.replaceOpen && !wasReplaceOpen.current) replaceInputRef.current?.focus();
    wasReplaceOpen.current = find.replaceOpen;
  }, [find.replaceOpen]);

  if (!find.open) return null;

  const noResults = find.query.length > 0 && find.count === 0;
  const countText =
    find.query.length === 0
      ? ''
      : noResults
        ? t('NotesEditor', 'FindNoResults')
        : t('NotesEditor', 'FindCountFormat', { 0: Math.max(find.activeIndex, 0) + 1, 1: find.count });

  const onFindKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (isComposingKey(event)) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (event.shiftKey) find.previous();
      else find.next();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      find.close();
    } else if ((event.ctrlKey || event.metaKey) && (event.key === 'f' || event.key === 'F')) {
      event.preventDefault();
      findInputRef.current?.select();
    }
  };

  const onReplaceKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (isComposingKey(event)) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      find.replaceCurrent();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      find.close();
    }
  };

  return (
    <div
      className="notes-find-replace fixed z-[41] flex flex-col rounded-pop bg-surface-float font-sans text-ink shadow-pop"
      style={{ top: anchor.top, left: anchor.left, width: anchor.width }}
      role="dialog"
      aria-label={t('NotesEditor', 'FindAndReplaceLabel')}
    >
      <div className="flex items-center gap-0.5 p-2.5">
        <Field icon="common/search" invalid={noResults}>
          <input
            ref={findInputRef}
            className={INPUT}
            type="text"
            placeholder={t('NotesEditor', 'FindTextPlaceholder')}
            aria-label={t('NotesEditor', 'FindTextPlaceholder')}
            value={find.query}
            onChange={(event) => find.setQuery(event.target.value)}
            onKeyDown={onFindKeyDown}
          />
          <span
            className={cn('notes-find-count shrink-0 text-[13px] tabular-nums', noResults ? 'text-danger' : 'text-ink-3')}
            aria-live="polite"
          >
            {countText}
          </span>
        </Field>
        <div className="ml-1.5 flex gap-0.5">
          <IconButton
            icon="common/chevron-up"
            iconSize={16}
            className="size-7 p-0"
            label={t('NotesEditor', 'FindPreviousMatch')}
            disabled={find.count === 0}
            onClick={find.previous}
          />
          <IconButton
            icon="common/chevron-down"
            iconSize={16}
            className="size-7 p-0"
            label={t('NotesEditor', 'FindNextMatch')}
            disabled={find.count === 0}
            onClick={find.next}
          />
        </div>
        <span className="mx-2 h-5 w-px shrink-0 bg-line" aria-hidden />
        <ToggleChip
          active={find.caseSensitive}
          label={t('NotesEditor', 'FindMatchCaseLabel')}
          title={t('NotesEditor', 'FindMatchCaseTitle')}
          onClick={find.toggleCaseSensitive}
        />
        <ToggleChip
          active={find.wholeWord}
          underline
          label={t('NotesEditor', 'FindWholeWordLabel')}
          title={t('NotesEditor', 'FindWholeWordTitle')}
          onClick={find.toggleWholeWord}
        />
        <Button
          variant="ghost"
          size="sm"
          className={cn('notes-find-toggle ml-1.5 gap-1.5 text-[14px] text-ink', compact ? 'px-1.5' : 'px-2')}
          aria-expanded={find.replaceOpen}
          aria-controls={find.replaceOpen ? replaceRowId : undefined}
          onClick={find.toggleReplaceOpen}
          trailing={<AppIcon name={find.replaceOpen ? 'common/chevron-up' : 'common/chevron-down'} size={14} />}
        >
          <span className={compact ? 'sr-only' : undefined}>{t('NotesEditor', 'FindReplaceToggle')}</span>
        </Button>
        <span className="mx-2 h-5 w-px shrink-0 bg-line" aria-hidden />
        <IconButton icon="common/x" iconSize={16} className="size-7 p-0" label={t('NotesEditor', 'FindClose')} onClick={find.close} />
      </div>

      {find.replaceOpen && (
        <div id={replaceRowId} className="flex items-center gap-2 border-t border-line p-2.5">
          <Field icon="corner-down-right">
            <input
              ref={replaceInputRef}
              className={cn(INPUT, 'notes-find-replace-input')}
              type="text"
              placeholder={t('NotesEditor', 'ReplaceWithPlaceholder')}
              aria-label={t('NotesEditor', 'ReplaceWithPlaceholder')}
              value={find.replaceText}
              onChange={(event) => find.setReplaceText(event.target.value)}
              onKeyDown={onReplaceKeyDown}
            />
          </Field>
          <Button
            size="sm"
            className="notes-find-action px-3 text-[14px]"
            disabled={find.count === 0}
            onClick={find.replaceCurrent}
          >
            {t('NotesEditor', 'FindReplaceCurrent')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="notes-find-action px-3 text-[14px]"
            disabled={find.count === 0}
            onClick={find.replaceAll}
          >
            {t('NotesEditor', 'FindReplaceAll')}
          </Button>
        </div>
      )}
    </div>
  );
}
