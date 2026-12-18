import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';

import { AppIcon } from '@/components/icon/AppIcon';
import { TagPill } from '@/components/ui/tag-pill';
import { HINT_CLASS, SEPARATOR_CLASS } from '@/components/ui/menu-styles';
import { useT } from '@/i18n/useT';
import { isComposingKey } from '@/lib/composing';
import { cn } from '@/lib/utils';
import { useNotesQuery } from '@/notes/api';

import { TagEditor } from './TagEditor';
import { hueOfTag, nextTagHue, useTagColours } from './tag-colours';
import { normalizeTag, pickerOptions, replaceTag, sameTag, tagCounts, type TagCount } from './tag-model';

type Option = { kind: 'tag'; entry: TagCount; on: boolean } | { kind: 'create'; label: string };

/** Keeps focus in the field while a row is pressed. */
const keepFocus = (event: { preventDefault: () => void }) => event.preventDefault();

/**
 * The list inside the tag picker. Choosing a tag adds or removes it and leaves the picker open. Shift+Enter
 * or the context menu key opens the editor for the active tag.
 */
export function TagPicker({
  current,
  onAdd,
  onRemove,
}: {
  current: readonly string[];
  onAdd: (tag: string, hue?: number) => void;
  onRemove: (tag: string) => void;
}) {
  const t = useT();
  const nt = (key: string, params?: Record<string, string | number>) => t('Notes', key, params);
  const notes = useNotesQuery();
  const colours = useTagColours();
  const [draft, setDraft] = useState('');
  const [active, setActive] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  // Ordered by the page's tags at the time the picker opened so a row does not jump when it is toggled.
  const [opened, setOpened] = useState(() => [...current]);
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const query = normalizeTag(draft);
  // A tag removed from this page stays in the list while the picker is open so it can be added back.
  const all = useMemo(() => {
    const counts = tagCounts(notes.data ?? []);
    const gone = opened.filter((tag) => !counts.some((entry) => sameTag(entry.tag, tag)));
    return [...counts, ...gone.map((tag) => ({ tag, count: 0 }))];
  }, [notes.data, opened]);
  const options = useMemo<Option[]>(() => {
    const tags: Option[] = pickerOptions(all, opened, query).map((entry) => ({
      kind: 'tag',
      entry,
      on: current.some((tag) => sameTag(tag, entry.tag)),
    }));
    const exact = all.some((entry) => sameTag(entry.tag, query)) || current.some((tag) => sameTag(tag, query));
    return query && !exact ? [...tags, { kind: 'create', label: query }] : tags;
  }, [all, current, opened, query]);
  const newHue = nextTagHue(all.length);
  const option = options[active];
  const optionId = (index: number) => `${listId}-${index}`;

  useEffect(() => setActive(0), [query]);
  useEffect(() => setActive((at) => Math.min(at, Math.max(0, options.length - 1))), [options.length]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-option="${active}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  const back = useCallback(() => {
    setEditing(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  const choose = (chosen: Option | undefined) => {
    if (!chosen) return;
    if (chosen.kind === 'create') onAdd(chosen.label, newHue);
    else if (chosen.on) onRemove(chosen.entry.tag);
    else onAdd(chosen.entry.tag);
    // Clears the field so the full list is back for the next tag.
    if (chosen.kind === 'create' || !chosen.on) setDraft('');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const editKey = event.key === 'ContextMenu' || (event.shiftKey && (event.key === 'Enter' || event.key === 'F10'));
    if (editKey) {
      event.preventDefault();
      if (option?.kind === 'tag') setEditing(option.entry.tag);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (options.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((at) => (at + step + options.length) % options.length);
    } else if (event.key === 'Enter') {
      if (isComposingKey(event)) return;
      event.preventDefault();
      choose(option);
    }
  };

  if (editing) {
    return (
      <TagEditor
        tag={editing}
        onPage={current.some((tag) => sameTag(tag, editing))}
        onRemoveFromPage={() => onRemove(editing)}
        onDone={back}
        onEscape={back}
        onChanged={(from, to) => setOpened((tags) => replaceTag(tags, from, to))}
      />
    );
  }

  const tagRows = options.filter((each) => each.kind === 'tag');
  const create = options.find((each) => each.kind === 'create');

  return (
    <div className="flex w-[248px] flex-col">
      <label className="flex h-8 items-center gap-2 rounded-md px-2.5 text-ink-3 shadow-[inset_0_0_0_1px_var(--line)] transition-shadow focus-within:shadow-[inset_0_0_0_1.5px_var(--accent),0_0_0_3px_var(--accent-wash)]">
        <AppIcon name="search" size={14} strokeWidth={1.75} className="shrink-0" />
        <input
          ref={inputRef}
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={option ? optionId(active) : undefined}
          value={draft}
          spellCheck={false}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={nt('TagPickerPlaceholder')}
          aria-label={nt('TagPickerPlaceholder')}
          className="min-w-0 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-ink-3"
        />
      </label>

      <div
        ref={listRef}
        id={listId}
        role="listbox"
        aria-multiselectable
        aria-label={nt('AddTag')}
        className="scroll-thin mt-1 max-h-[196px] overflow-y-auto"
      >
        {tagRows.map((row) => {
          if (row.kind !== 'tag') return null;
          const index = options.indexOf(row);
          const { tag, count } = row.entry;
          const isActive = index === active;
          return (
            <div
              key={tag}
              id={optionId(index)}
              role="option"
              aria-selected={row.on}
              data-option={index}
              onMouseDown={keepFocus}
              onMouseMove={() => setActive(index)}
              onClick={() => choose(row)}
              className={cn(
                'group/opt flex h-[30px] cursor-pointer items-center gap-2 rounded-md pl-1.5 pr-1 transition-colors duration-[var(--duration-instant)]',
                isActive && 'bg-frame-hover',
              )}
            >
              <span className="min-w-0 flex-1">
                <TagPill hue={hueOfTag(tag, colours)} className="max-w-full">
                  <span className="truncate">{tag}</span>
                </TagPill>
              </span>
              <span className={cn(HINT_CLASS, isActive && 'hidden', 'group-hover/opt:hidden')}>{count}</span>
              {/* The field keeps focus and the pencil is for the pointer. Shift+Enter does the same from the keyboard. */}
              <span
                aria-hidden
                title={nt('TagEditFormat', { 0: tag })}
                data-tag-edit={tag}
                onClick={(event) => {
                  event.stopPropagation();
                  setEditing(tag);
                }}
                className={cn(
                  'size-6 place-items-center rounded-md text-ink-3 hover:bg-frame-active hover:text-ink',
                  isActive ? 'grid' : 'hidden group-hover/opt:grid',
                )}
              >
                <AppIcon name="pencil" size={13} />
              </span>
              <span className="grid size-6 place-items-center text-ink-2">
                {row.on ? <AppIcon name="check" size={14} strokeWidth={2} /> : null}
              </span>
            </div>
          );
        })}

        {create && create.kind === 'create' ? (
          <>
            {tagRows.length > 0 ? <div className={SEPARATOR_CLASS} /> : null}
            <div
              id={optionId(options.length - 1)}
              role="option"
              aria-selected={false}
              data-option={options.length - 1}
              onMouseDown={keepFocus}
              onMouseMove={() => setActive(options.length - 1)}
              onClick={() => choose(create)}
              className={cn(
                'flex h-[30px] cursor-pointer items-center gap-2 rounded-md px-1.5 text-[13.5px] text-ink transition-colors duration-[var(--duration-instant)]',
                active === options.length - 1 && 'bg-frame-hover',
              )}
            >
              <AppIcon name="plus" size={14} className="text-ink-3" />
              {nt('TagCreate')}
              <TagPill hue={newHue} className="min-w-0">
                <span className="truncate">{create.label}</span>
              </TagPill>
            </div>
          </>
        ) : null}

        {options.length === 0 ? (
          <p className="m-0 px-2 py-1.5 text-[13px] text-ink-3">
            {notes.isPending ? nt('TagPickerLoading') : notes.isError && !notes.data ? nt('TagPickerFailed') : nt('TagPickerEmpty')}
          </p>
        ) : null}
      </div>
    </div>
  );
}
