import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu';
import { useT } from '@/i18n/useT';

import type { SpellingRowsState } from './useSpellingSuggestions';

/** Up to five suggestions, Add to dictionary and Ignore in this note, then a separator. */
export function SpellingMenuRows<T>({
  state,
  onChoose,
  onAdd,
  onIgnore,
  separator = true,
}: {
  state: SpellingRowsState<T>;
  onChoose: (replacement: string) => void;
  onAdd: () => void;
  onIgnore: () => void;
  /** Drawn after the rows when more of the menu follows them. */
  separator?: boolean;
}) {
  const t = useT();
  const { suggestions, choosable } = state;
  return (
    <>
      {suggestions === null || (suggestions.list.length === 0 && !suggestions.settled) ? (
        <ContextMenuItem disabled>{t('NotesEditor', 'ProofingSuggestionsLoading')}</ContextMenuItem>
      ) : suggestions.list.length === 0 ? (
        <ContextMenuItem disabled>{t('NotesEditor', 'ProofingNoSuggestions')}</ContextMenuItem>
      ) : (
        suggestions.list.map((fix, index) => (
          <ContextMenuItem emphasis key={`${String(index)}-${fix.replacement}`} onSelect={() => onChoose(fix.replacement)}>
            {fix.label ?? fix.replacement}
          </ContextMenuItem>
        ))
      )}
      <ContextMenuItem icon="common/book-plus" disabled={!choosable} onSelect={onAdd}>
        {t('NotesEditor', 'ProofingAddToDictionary')}
      </ContextMenuItem>
      <ContextMenuItem icon="common/eye-off" disabled={!choosable} onSelect={onIgnore}>
        {t('NotesEditor', 'ProofingIgnoreInNote')}
      </ContextMenuItem>
      {separator ? <ContextMenuSeparator /> : null}
    </>
  );
}
