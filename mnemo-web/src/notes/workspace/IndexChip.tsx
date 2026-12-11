import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';

import { AppIcon } from '@/components/icon/AppIcon';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/utils';

import type { BlockRegistry } from '../editor/registry/build';
import { topLevelBlockAt } from '../editor/pipeline/ensure-realized';
import { documentHeadings, type HeadingEntry } from '../editor/projection/headings';
import { windowingOf } from '../editor/windowing/live-plugin';
import { SHELL_ATTRIBUTE } from '../editor/windowing/shell-views';
import { currentHeadingIndex } from './current-heading';

// A shell has no text to measure, so its top comes from the stored heights. A live block is read as before.
function headingTop(view: EditorView, pos: number): number {
  const actions = windowingOf(view)?.actions;
  const located = actions ? topLevelBlockAt(view, pos) : null;
  if (actions && located) {
    const dom = view.nodeDOM(located.pos);
    if (!(dom instanceof HTMLElement) || dom.hasAttribute(SHELL_ATTRIBUTE)) return actions.blockTop(located.index);
  }
  return view.coordsAtPos(pos + 1).top;
}

export function IndexChip({
  view,
  registry,
  scrollRef,
}: {
  view: EditorView;
  registry: BlockRegistry;
  scrollRef: RefObject<HTMLElement | null>;
}) {
  const t = useT();
  const nt = (key: string) => t('Notes', key);

  const [open, setOpen] = useState(false);
  const [percent, setPercent] = useState(0);
  const [headings, setHeadings] = useState<HeadingEntry[]>([]);
  const [activeSid, setActiveSid] = useState<string | null>(null);
  const [active, setActive] = useState(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chipRef = useRef<HTMLDivElement>(null);
  const outline = useRef<{ doc: PMNode; list: HeadingEntry[] } | null>(null);

  const readOutline = useCallback(() => {
    const doc = view.state.doc;
    if (outline.current?.doc !== doc) outline.current = { doc, list: documentHeadings(doc, registry) };
    return outline.current.list;
  }, [view, registry]);

  const currentHeading = useCallback(
    (list: HeadingEntry[]): string | null => {
      const container = scrollRef.current;
      if (!container || list.length === 0) return null;
      const top = container.getBoundingClientRect().top + 8;
      const index = currentHeadingIndex(list.length, (i) => headingTop(view, list[i].pos), top);
      return list[index].sid;
    },
    [scrollRef, view],
  );

  const updateProgress = useCallback(() => {
    const container = scrollRef.current;
    if (!container) return;
    const scrollable = container.scrollHeight - container.clientHeight;
    setPercent(scrollable <= 0 ? 100 : Math.round((container.scrollTop / scrollable) * 100));
    setActiveSid((prev) => {
      const next = currentHeading(readOutline());
      return next === prev ? prev : next;
    });
  }, [scrollRef, currentHeading, readOutline]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    updateProgress();
    let frame: number | null = null;
    const onScroll = () => {
      frame ??= requestAnimationFrame(() => {
        frame = null;
        updateProgress();
      });
      setActive(true);
      if (idleTimer.current) clearTimeout(idleTimer.current);
      idleTimer.current = setTimeout(() => setActive(false), 1300);
    };
    container.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      container.removeEventListener('scroll', onScroll);
      if (frame !== null) cancelAnimationFrame(frame);
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
  }, [scrollRef, updateProgress]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!chipRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const toggle = () => {
    const next = !open;
    if (next) {
      const list = readOutline();
      setHeadings(list);
      setActiveSid(currentHeading(list));
    }
    setOpen(next);
  };

  const scrollTo = (heading: HeadingEntry) => {
    setOpen(false);
    const container = scrollRef.current;
    if (!container) return;
    try {
      const actions = windowingOf(view)?.actions;
      const located = actions ? topLevelBlockAt(view, heading.pos) : null;
      if (actions && located) {
        container.scrollTop += actions.blockTop(located.index) - container.getBoundingClientRect().top - 24;
        actions.realize(located.index);
        return;
      }
      const dom = view.nodeDOM(heading.pos);
      const element = dom instanceof HTMLElement ? dom : (dom?.parentElement ?? null);
      if (!element) return;
      const delta = element.getBoundingClientRect().top - container.getBoundingClientRect().top;
      container.scrollTop += delta - 24;
    } catch {
      // A virtualized-out block has no node. Leave the scroll where it is.
    }
  };

  return (
    <div ref={chipRef} className="absolute bottom-3.5 left-4 z-20">
      {open ? (
        <div className="animate-pop-in absolute bottom-full mb-2 w-[254px] rounded-xl bg-canvas p-2 shadow-pop">
          <div className="scroll-thin max-h-[320px] overflow-y-auto">
            {headings.length === 0 ? (
              <div className="px-2 py-6 text-center text-body-extra-small text-text-faded">{nt('IndexEmpty')}</div>
            ) : (
              headings.map((heading, i) => (
                <button
                  key={heading.sid || `h:${String(i)}`}
                  type="button"
                  onClick={() => scrollTo(heading)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left',
                    heading.sid === activeSid ? 'bg-[var(--widget-background-hover)]' : 'hover:bg-[var(--widget-background-hover)]',
                  )}
                  style={{ paddingLeft: 8 + (heading.level - 1) * 10 }}
                >
                  <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-text-faded">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span
                    className={cn(
                      'min-w-0 flex-1 truncate text-body-extra-small',
                      heading.sid === activeSid ? 'font-medium text-text-primary' : 'text-text-secondary',
                    )}
                  >
                    {heading.text}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}

      <button
        type="button"
        onClick={toggle}
        aria-label={nt('IndexChip')}
        className={cn(
          'flex h-7 items-center gap-2 rounded-full bg-canvas px-3 shadow-pop transition-opacity',
          open || active ? 'opacity-100' : 'opacity-70 hover:opacity-100',
        )}
      >
        <AppIcon name="common/menu" size={12} className="text-ink-icon" />
        <span className="text-[12px] text-ink-2">{nt('IndexChip')}</span>
        <span className="h-3 w-px bg-line-soft" />
        <span className="font-mono text-[10.5px] tabular-nums text-ink-3">{percent}%</span>
      </button>
    </div>
  );
}
