import { useState } from 'react';

import { AppIcon } from '@/components/icon/AppIcon';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useT } from '@/i18n/useT';
import { useNotesQuery } from '@/notes/api';

import { tagCounts } from './tag-model';

/** The add control for coloured tags: a field over the tags already in use, with how many pages carry each. */
export function TagPicker({ current, onAdd }: { current: readonly string[]; onAdd: (tag: string) => void }) {
  const t = useT();
  const nt = (key: string, params?: Record<string, string | number>) => t('Notes', key, params);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const notes = useNotesQuery();

  const query = draft.trim().replace(/^#/, '');
  const taken = new Set(current.map((tag) => tag.toLowerCase()));
  const options = tagCounts(notes.data ?? []).filter(
    (entry) => !taken.has(entry.tag.toLowerCase()) && entry.tag.toLowerCase().includes(query.toLowerCase()),
  );
  const exact = options.find((entry) => entry.tag.toLowerCase() === query.toLowerCase());
  const onPage = taken.has(query.toLowerCase());

  const choose = (tag: string) => {
    onAdd(tag);
    setDraft('');
    setOpen(false);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setDraft('');
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          data-tag-stop=""
          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] text-ink-3 opacity-0 transition-opacity hover:bg-frame-hover hover:text-ink focus-visible:opacity-100 group-hover/tags:opacity-100 data-[state=open]:opacity-100"
        >
          <AppIcon name="tag" size={11} />
          {nt('AddTag')}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-56">
        <input
          autoFocus
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && query && !onPage) choose(exact?.tag ?? query);
          }}
          placeholder={nt('TagPickerPlaceholder')}
          aria-label={nt('AddTag')}
          className="mb-1 h-8 w-full rounded-md bg-canvas-sunken px-2 text-[13.5px] text-ink outline-none placeholder:text-ink-4"
        />
        <div className="max-h-56 overflow-y-auto">
          {query && !exact && !onPage ? (
            <button
              type="button"
              onClick={() => choose(query)}
              className="flex h-8 w-full items-center rounded-md px-2 text-left text-[13.5px] text-ink hover:bg-frame-hover"
            >
              {nt('TagCreateFormat', { 0: query })}
            </button>
          ) : null}
          {options.map((entry) => (
            <button
              key={entry.tag}
              type="button"
              onClick={() => choose(entry.tag)}
              className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13.5px] text-ink-2 hover:bg-frame-hover"
            >
              <span className="min-w-0 flex-1 truncate">{entry.tag}</span>
              <span className="text-[12px] tabular-nums text-ink-3">{entry.count}</span>
            </button>
          ))}
          {onPage ? <p className="px-2 py-1.5 text-[13px] text-ink-3">{nt('TagAlreadyAddedFormat', { 0: query })}</p> : null}
          {!query && options.length === 0 ? <p className="px-2 py-1.5 text-[13px] text-ink-3">{nt('TagPickerEmpty')}</p> : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
