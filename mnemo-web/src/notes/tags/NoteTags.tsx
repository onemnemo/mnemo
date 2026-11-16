import { useRef, useState, type CSSProperties } from 'react';

import { Menu, MenuTrigger } from '@/components/ui/menu';
import { useT } from '@/i18n/useT';

import { TagMenu } from './TagMenu';
import { TagPicker } from './TagPicker';
import { hueOfTag, useTagColours } from './tag-colours';

/** Page tags under the title as coloured pills, with a picker to add and a menu on each. */
export function NoteTags({
  tags,
  onAdd,
  onRemove,
  onRename,
}: {
  tags: string[] | undefined;
  onAdd: (tag: string) => void;
  onRemove: (tag: string) => void;
  onRename: (from: string, to: string) => void;
}) {
  const t = useT();
  const nt = (key: string, params?: Record<string, string | number>) => t('Notes', key, params);
  const colours = useTagColours();
  const rowRef = useRef<HTMLDivElement>(null);
  const cancelled = useRef(false);
  const [menuTag, setMenuTag] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  // A note saved before tags existed has no list at all.
  const list = tags ?? [];

  const add = (raw: string) => {
    const label = raw.trim().replace(/^#/, '');
    if (!label || list.some((tag) => tag.toLowerCase() === label.toLowerCase())) return;
    onAdd(label);
  };

  const startEditing = (tag: string) => {
    cancelled.current = false;
    setEditing(tag);
  };

  const commitRename = (from: string, to: string) => {
    setEditing(null);
    const label = to.trim().replace(/^#/, '');
    if (label && label !== from) onRename(from, label);
  };

  const remove = (tag: string) => {
    const stops = Array.from(rowRef.current?.querySelectorAll<HTMLElement>('[data-tag-stop]') ?? []);
    const at = stops.findIndex((el) => el.dataset.tagStop === tag);
    stops[at + 1]?.focus();
    onRemove(tag);
  };

  return (
    <div ref={rowRef} className="group/tags mt-3 flex flex-wrap items-center gap-1.5">
      {list.map((tag) => {
        if (editing === tag) {
          return (
            <input
              key={tag}
              autoFocus
              defaultValue={tag}
              aria-label={nt('TagRename')}
              onFocus={(event) => event.currentTarget.select()}
              onBlur={(event) => {
                if (cancelled.current) return;
                commitRename(tag, event.currentTarget.value);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
                if (event.key === 'Escape') {
                  cancelled.current = true;
                  setEditing(null);
                }
              }}
              className="h-6 w-28 rounded-full bg-canvas-sunken px-2.5 text-[12px] text-ink outline-none"
            />
          );
        }
        const hue = hueOfTag(tag, colours);
        return (
          <Menu key={tag} open={menuTag === tag} onOpenChange={(open) => setMenuTag(open ? tag : null)}>
            <MenuTrigger asChild>
              <button
                type="button"
                data-tag-stop={tag}
                aria-label={nt('TagMenuFormat', { 0: tag })}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setMenuTag(tag);
                }}
                onDoubleClick={() => {
                  setMenuTag(null);
                  startEditing(tag);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Delete' || event.key === 'Backspace') {
                    event.preventDefault();
                    remove(tag);
                  }
                }}
                className="inline-flex items-center rounded-full bg-[oklch(0.62_0.14_var(--tag-hue)/0.16)] px-2 py-0.5 text-[12px] font-medium text-[oklch(0.78_0.12_var(--tag-hue))] outline-none focus-visible:ring-2 focus-visible:ring-accent [[data-theme=light]_&]:text-[oklch(0.42_0.13_var(--tag-hue))]"
                style={{ '--tag-hue': hue } as CSSProperties}
              >
                {tag}
              </button>
            </MenuTrigger>
            <TagMenu tag={tag} onRename={() => startEditing(tag)} onRemove={() => remove(tag)} />
          </Menu>
        );
      })}

      <TagPicker current={list} onAdd={add} />
    </div>
  );
}
