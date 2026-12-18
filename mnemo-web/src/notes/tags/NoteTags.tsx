import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { AppIcon } from '@/components/icon/AppIcon';
import { FOCUS } from '@/components/ui/interaction';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { TagPill } from '@/components/ui/tag-pill';
import { tPlural } from '@/i18n/plural';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/utils';

import { TagEditor, type EditorFocus } from './TagEditor';
import { TagPicker } from './TagPicker';
import { hueOfTag, setTagColour, useTagColours } from './tag-colours';
import { normalizeTag, sameTag } from './tag-model';
import { fitTags } from './tag-layout';
import { useTagPickerRequests } from './tag-picker-request';
import { openTagSearch } from './tag-search';

const LONG_PRESS_MS = 500;

const QUIET_BUTTON =
  'inline-flex h-5 shrink-0 items-center rounded-[5px] text-ink-3 transition-[opacity,background-color,color] duration-[var(--duration-fast)] hover:bg-frame-hover hover:text-ink data-[state=open]:bg-frame-hover data-[state=open]:text-ink';

export function NoteTags({
  tags,
  onAdd,
  onRemove,
}: {
  tags: string[] | undefined;
  onAdd: (tag: string) => void;
  onRemove: (tag: string) => void;
}) {
  const t = useT();
  const nt = (key: string, params?: Record<string, string | number>) => t('Notes', key, params);
  const colours = useTagColours();
  const rowRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const plusRef = useRef<HTMLButtonElement>(null);
  const pressTimer = useRef<number | null>(null);
  const longPressed = useRef(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [anchorLeft, setAnchorLeft] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [shown, setShown] = useState<number | null>(null);
  // A tag to focus once it is drawn, for a rename that lands after its editor closed.
  const pendingFocus = useRef<string | null>(null);
  const editorFocus = useRef<EditorFocus>(undefined);

  // A note saved before tags existed has no list at all.
  const list = tags ?? [];
  const key = list.join('\u0000');

  useLayoutEffect(() => {
    const row = rowRef.current;
    const measure = measureRef.current;
    if (!row || !measure) return;
    const compute = () => {
      // A row that is not laid out yet, or is hidden, has no width to fit tags into.
      if (row.clientWidth === 0) {
        setShown(null);
        return;
      }
      const pills = Array.from(measure.querySelectorAll<HTMLElement>('[data-measure-tag]'));
      const more = measure.querySelector<HTMLElement>('[data-measure-more]');
      const next = fitTags(
        pills.map((pill) => pill.offsetWidth),
        row.clientWidth,
        more?.offsetWidth ?? 28,
      );
      setShown(next);
    };
    compute();
    // A web font that arrives later changes the widths without resizing the row.
    let live = true;
    void document.fonts?.ready.then(() => live && compute());
    if (typeof ResizeObserver === 'undefined') return () => void (live = false);
    const observer = new ResizeObserver(compute);
    observer.observe(row);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [key]);

  // The list changes once the rename lands, and the renamed pill is drawn by then.
  useEffect(() => {
    const name = pendingFocus.current;
    if (name === null) return;
    pendingFocus.current = null;
    if (document.activeElement && document.activeElement !== document.body) return;
    (stopFor(name) ?? plusRef.current)?.focus();
  }, [key]);

  function stopFor(name: string): HTMLElement | undefined {
    return Array.from(rowRef.current?.querySelectorAll<HTMLElement>('[data-tag-stop]') ?? []).find(
      (el) => el.dataset.tagStop === name,
    ) ?? Array.from(rowRef.current?.querySelectorAll<HTMLElement>('[data-tag-stop]') ?? []).find(
      // A rename into a tag the page has merges into that one.
      (el) => el.dataset.tagStop !== '' && sameTag(el.dataset.tagStop ?? '', name),
    );
  }

  /** Puts focus back after a panel closes, unless something already took it. */
  function restoreFocus(event: Event, target: EditorFocus, fallback: string | null) {
    event.preventDefault();
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const name = target === undefined ? fallback : target;
    if (name === null) {
      plusRef.current?.focus();
      return;
    }
    const pill = stopFor(name);
    if (pill) pill.focus();
    else pendingFocus.current = name;
  }

  const requests = useTagPickerRequests();
  const seen = useRef(requests);
  useEffect(() => {
    if (requests === seen.current) return;
    seen.current = requests;
    openPicker();
  });

  function openPicker() {
    const row = rowRef.current;
    const plus = plusRef.current;
    if (row && plus) setAnchorLeft(plus.getBoundingClientRect().left - row.getBoundingClientRect().left);
    setPickerOpen(true);
  }

  const add = (raw: string, hue?: number) => {
    const label = normalizeTag(raw);
    if (!label || list.some((tag) => sameTag(tag, label))) return;
    if (hue !== undefined) setTagColour(label, hue);
    onAdd(label);
  };

  const remove = (tag: string) => {
    const stops = Array.from(rowRef.current?.querySelectorAll<HTMLElement>('[data-tag-stop]') ?? []);
    const at = stops.findIndex((el) => el.dataset.tagStop === tag);
    (stops[at + 1] ?? plusRef.current)?.focus();
    onRemove(tag);
  };

  const cancelPress = () => {
    if (pressTimer.current !== null) window.clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };

  const visible = expanded || shown === null ? list : list.slice(0, shown);
  const hidden = list.length - visible.length;

  return (
    <div ref={rowRef} className="group/tags relative mt-3 flex min-h-5 flex-wrap items-center gap-1">
      <div ref={measureRef} aria-hidden className="pointer-events-none invisible absolute left-0 top-0 flex gap-1">
        {list.map((tag) => (
          <TagPill key={tag} hue={0} data-measure-tag="" className="max-w-[240px]">
            <span className="truncate">{tag}</span>
          </TagPill>
        ))}
        <span data-measure-more="" className="inline-flex h-5 items-center px-1.5 text-[12px] font-medium">
          +{list.length}
        </span>
      </div>

      {visible.map((tag) => (
        <Popover
          key={tag}
          open={editing === tag}
          onOpenChange={(open) => {
            if (open) editorFocus.current = undefined;
            setEditing(open ? tag : null);
          }}
        >
          <PopoverAnchor asChild>
            <TagPill hue={hueOfTag(tag, colours)} asChild>
              <button
                type="button"
                data-tag-stop={tag}
                aria-label={nt('TagFindPagesFormat', { 0: tag })}
                onClick={() => {
                  if (longPressed.current) {
                    longPressed.current = false;
                    return;
                  }
                  openTagSearch(tag);
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  editorFocus.current = undefined;
                  setEditing(tag);
                }}
                onPointerDown={(event) => {
                  longPressed.current = false;
                  if (event.pointerType !== 'touch') return;
                  cancelPress();
                  pressTimer.current = window.setTimeout(() => {
                    longPressed.current = true;
                    editorFocus.current = undefined;
                    setEditing(tag);
                  }, LONG_PRESS_MS);
                }}
                onPointerUp={cancelPress}
                onPointerLeave={cancelPress}
                onPointerCancel={cancelPress}
                onKeyDown={(event) => {
                  if (event.key === 'Delete' || event.key === 'Backspace') {
                    event.preventDefault();
                    remove(tag);
                  } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                    event.preventDefault();
                    editorFocus.current = undefined;
                    setEditing(tag);
                  }
                }}
                className={cn('max-w-[240px] transition-[filter] hover:brightness-110', FOCUS)}
              >
                <span className="truncate">{tag}</span>
              </button>
            </TagPill>
          </PopoverAnchor>
          <PopoverContent
            sideOffset={6}
            className="p-1.5"
            label={nt('TagMenuFormat', { 0: tag })}
            onCloseAutoFocus={(event) => restoreFocus(event, editorFocus.current, tag)}
          >
            <TagEditor
              tag={tag}
              onPage
              onRemoveFromPage={() => remove(tag)}
              onDone={(focus) => {
                editorFocus.current = focus;
                setEditing(null);
              }}
            />
          </PopoverContent>
        </Popover>
      ))}

      {hidden > 0 ? (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          aria-label={tPlural(t, 'Notes', 'TagShowMore', hidden)}
          className={cn(QUIET_BUTTON, 'bg-frame-hover px-1.5 text-[12px] font-medium text-ink-2 hover:bg-frame-active', FOCUS)}
        >
          +{hidden}
        </button>
      ) : null}

      <Popover
        open={pickerOpen}
        onOpenChange={(open) => {
          if (open) openPicker();
          else setPickerOpen(false);
        }}
      >
        <PopoverAnchor asChild>
          <span aria-hidden className="pointer-events-none absolute top-0 h-5 w-px" style={{ left: anchorLeft }} />
        </PopoverAnchor>
        <button
          ref={plusRef}
          type="button"
          data-tag-stop=""
          aria-label={nt('AddTag')}
          title={list.length > 0 ? nt('AddTag') : undefined}
          aria-expanded={pickerOpen}
          data-state={pickerOpen ? 'open' : 'closed'}
          onClick={() => (pickerOpen ? setPickerOpen(false) : openPicker())}
          className={cn(
            QUIET_BUTTON,
            'opacity-0 focus-visible:opacity-100 group-hover/tags:opacity-100 data-[state=open]:opacity-100',
            list.length > 0 ? 'w-5 justify-center' : 'gap-1 px-1.5 text-[12px]',
            FOCUS,
          )}
        >
          <AppIcon name="plus" size={13} />
          {list.length > 0 ? null : nt('AddTag')}
        </button>
        <PopoverContent
          sideOffset={6}
          className="p-1.5"
          label={nt('AddTag')}
          // The + toggles the picker itself, so a press on it is not a press outside.
          onPointerDownOutside={(event) => {
            if (plusRef.current?.contains(event.target as Node)) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => restoreFocus(event, null, null)}
        >
          <TagPicker current={list} onAdd={add} onRemove={onRemove} />
        </PopoverContent>
      </Popover>
    </div>
  );
}
