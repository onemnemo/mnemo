import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useT } from '@/i18n/useT';
import { whenIdle } from '@/lib/idle';
import { cn } from '@/lib/utils';

import type { BlockRegistry } from '../editor/registry/build';
import { topLevelBlockAt } from '../editor/pipeline/ensure-realized';
import { documentHeadings, type HeadingEntry } from '../editor/projection/headings';
import { windowingOf } from '../editor/windowing/live-plugin';
import { SHELL_ATTRIBUTE } from '../editor/windowing/shell-views';
import { currentHeadingIndex } from './current-heading';
import { railLines, relativeDepths } from './rail-lines';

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

// Below this pane width the rail would crowd the text, so the index sits in a chip.
const RAIL_MIN_WIDTH = 600;
const LINE_PITCH = 9;
const LINE_WIDTH = [18, 12, 7] as const;
const SETTLE_MS = 400;
const HOVER_OPEN_MS = 120;
const HOVER_CLOSE_MS = 150;

export function NoteIndex({
  view,
  registry,
  scrollRef,
  paneRef,
  subscribe,
}: {
  view: EditorView;
  registry: BlockRegistry;
  scrollRef: RefObject<HTMLElement | null>;
  paneRef: RefObject<HTMLElement | null>;
  subscribe: (listener: () => void) => () => void;
}) {
  const t = useT();
  const nt = (key: string, args?: Record<string, string | number>) => t('Notes', key, args);

  const [headings, setHeadings] = useState<HeadingEntry[]>([]);
  const [current, setCurrent] = useState(0);
  const [percent, setPercent] = useState(0);
  const [pane, setPane] = useState({ width: 0, height: 0 });
  const [open, setOpen] = useState<'hover' | 'pinned' | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentItem = useRef<HTMLButtonElement | null>(null);
  const outline = useRef<{ doc: PMNode; list: HeadingEntry[] } | null>(null);
  const headingsRef = useRef(headings);
  headingsRef.current = headings;
  const chip = pane.width > 0 && pane.width < RAIL_MIN_WIDTH;
  const chipRef = useRef(chip);
  chipRef.current = chip;

  const readOutline = useCallback(() => {
    const doc = view.state.doc;
    if (outline.current?.doc !== doc) outline.current = { doc, list: documentHeadings(doc, registry) };
    return outline.current.list;
  }, [view, registry]);

  const currentIndex = useCallback(
    (list: readonly HeadingEntry[]): number => {
      const container = scrollRef.current;
      if (!container || list.length === 0) return 0;
      const top = container.getBoundingClientRect().top + 8;
      return currentHeadingIndex(list.length, (i) => headingTop(view, list[i].pos), top);
    },
    [scrollRef, view],
  );

  // Scrolling only measures the headings already read, so a scroll frame never walks the document.
  const track = useCallback(() => {
    const container = scrollRef.current;
    if (!container) return;
    if (chipRef.current) {
      const scrollable = container.scrollHeight - container.clientHeight;
      setPercent(scrollable <= 0 ? 100 : Math.round((container.scrollTop / scrollable) * 100));
    }
    setCurrent(currentIndex(headingsRef.current));
  }, [scrollRef, currentIndex]);

  const refresh = useCallback(() => {
    const list = readOutline();
    headingsRef.current = list;
    setHeadings(list);
    track();
  }, [readOutline, track]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    let frame: number | null = null;
    const onScroll = () => {
      frame ??= requestAnimationFrame(() => {
        frame = null;
        track();
      });
    };
    container.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      container.removeEventListener('scroll', onScroll);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [scrollRef, track]);

  // Edits and the blocks a long note streams in after opening reach the index once the document
  // stops changing, so neither a keystroke nor a loading chunk walks the document.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelIdle: (() => void) | null = null;
    let seen: PMNode | null = null;
    const stop = () => {
      if (timer) clearTimeout(timer);
      cancelIdle?.();
    };
    const settle = () => {
      stop();
      timer = setTimeout(() => {
        cancelIdle = whenIdle(
          () => {
            const doc = view.state.doc;
            const changed = doc !== seen;
            seen = doc;
            refresh();
            if (changed) settle();
          },
          { timeoutMs: 600 },
        );
      }, SETTLE_MS);
    };
    refresh();
    seen = view.state.doc;
    settle();
    const unsubscribe = subscribe(settle);
    return () => {
      unsubscribe();
      stop();
    };
  }, [subscribe, refresh, view]);

  useLayoutEffect(() => {
    const element = paneRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const measure = () => setPane({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [paneRef]);

  useEffect(() => {
    if (chip) track();
  }, [chip, track]);

  // Hover leaves the caret in the note. A pinned list takes the focus so the keyboard can use it.
  useEffect(() => {
    if (open === 'hover') currentItem.current?.scrollIntoView({ block: 'nearest' });
    if (open === 'pinned') currentItem.current?.focus();
  }, [open]);

  useEffect(
    () => () => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
    },
    [],
  );

  const depths = useMemo(() => relativeDepths(headings), [headings]);
  const room = Math.max(4, Math.floor((pane.height * 0.7) / LINE_PITCH));
  const lines = useMemo(() => railLines(headings, depths, room), [headings, depths, room]);

  if (headings.length < 2) return null;

  const later = (run: () => void, ms: number) => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(run, ms);
  };
  const hoverOpen = () =>
    later(() => {
      if (open === null) refresh();
      setOpen((prev) => prev ?? 'hover');
    }, HOVER_OPEN_MS);
  const hoverClose = () => later(() => setOpen((prev) => (prev === 'hover' ? null : prev)), HOVER_CLOSE_MS);

  // Radix only closes it, on Escape or an outside press. A click pins a list that hover opened.
  const onOpenChange = (next: boolean) => {
    if (!next) setOpen(null);
  };
  const toggle = (event: { preventDefault: () => void }) => {
    event.preventDefault();
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    if (open === null) refresh();
    setOpen(open === 'pinned' ? null : 'pinned');
  };

  const scrollTo = (heading: HeadingEntry) => {
    setOpen(null);
    const container = scrollRef.current;
    if (!container) return;
    // Looked up again by id, since an edit since the list was read moves every position after it.
    const fresh = readOutline().find((entry) => entry.sid === heading.sid) ?? heading;
    try {
      const actions = windowingOf(view)?.actions;
      const located = actions ? topLevelBlockAt(view, fresh.pos) : null;
      if (actions && located) {
        container.scrollTop += actions.blockTop(located.index) - container.getBoundingClientRect().top - 24;
        actions.realize(located.index);
        return;
      }
      const dom = view.nodeDOM(fresh.pos);
      const element = dom instanceof HTMLElement ? dom : (dom?.parentElement ?? null);
      if (!element) return;
      const delta = element.getBoundingClientRect().top - container.getBoundingClientRect().top;
      container.scrollTop += delta - 24;
    } catch {
      // A virtualized-out block has no node. Leave the scroll where it is.
    }
  };

  const hover = chip ? {} : { onPointerEnter: hoverOpen, onPointerLeave: hoverClose };
  const label = headings[current]?.text ?? nt('IndexChip');

  const trigger = chip ? (
    <button
      type="button"
      onClick={toggle}
      aria-label={`${label}, ${nt('IndexRead', { 0: percent })}`}
      className={cn(
        'absolute bottom-3.5 right-[22px] z-20 flex h-7 items-center gap-2 rounded-md bg-canvas pl-[7px] pr-2.5 text-[12.5px] font-medium shadow-pop transition-colors',
        open ? 'bg-frame-hover text-ink-2' : 'text-ink-3 hover:text-ink-2',
      )}
      style={{ transitionDuration: 'var(--duration-fast)' }}
    >
      <ProgressRing percent={percent} />
      <span className="max-w-[150px] truncate">{label}</span>
    </button>
  ) : (
    <button
      type="button"
      onClick={toggle}
      aria-label={nt('IndexChip')}
      className="group/rail absolute right-4 top-1/2 z-20 flex -translate-y-1/2 flex-col items-end gap-[7px] rounded-md px-1.5 py-2"
      {...hover}
    >
      {lines.map((index) => (
        <span
          key={headings[index].sid || `l:${String(index)}`}
          className={cn(
            'block h-[2px] rounded-full transition-colors',
            index === lines.reduce((lit, i) => (i <= current ? i : lit), lines[0])
              ? 'bg-ink'
              : open
                ? 'bg-ink-3'
                : 'bg-ink-4 group-hover/rail:bg-ink-3',
          )}
          style={{ width: LINE_WIDTH[Math.min(depths[index], 2)], transitionDuration: 'var(--duration-fast)' }}
        />
      ))}
    </button>
  );

  return (
    <Popover open={open !== null} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        side={chip ? 'top' : 'left'}
        align={chip ? 'end' : 'center'}
        label={nt('IndexChip')}
        className="w-[220px] p-0"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => {
          if (open !== 'pinned') event.preventDefault();
        }}
      >
        <div className="scroll-thin max-h-[min(420px,70vh)] overflow-y-auto p-[5px]" {...hover}>
          {headings.map((heading, i) => (
            <button
              key={heading.sid || `h:${String(i)}`}
              ref={i === current ? currentItem : undefined}
              type="button"
              aria-current={i === current ? 'location' : undefined}
              onClick={() => scrollTo(heading)}
              className={cn(
                'relative block h-7 w-full truncate rounded-md pr-2.5 text-left text-[13px] outline-none hover:bg-frame-hover hover:text-ink focus-visible:bg-frame-hover',
                i === current
                  ? "font-medium text-ink before:absolute before:inset-y-[7px] before:left-[3px] before:w-[2px] before:rounded-full before:bg-ink before:content-['']"
                  : 'text-ink-3',
              )}
              style={{ paddingLeft: 12 + Math.min(depths[i], 2) * 12 }}
            >
              {heading.text}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function ProgressRing({ percent }: { percent: number }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" className="-rotate-90">
      <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <circle
        cx="8"
        cy="8"
        r="2.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="4.8"
        pathLength="100"
        strokeDasharray={`${String(percent)} 100`}
      />
    </svg>
  );
}
