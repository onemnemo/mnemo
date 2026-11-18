import { useEffect, useId, useMemo, useRef, useState } from "react"
import { Popover as RadixPopover } from "radix-ui"

import { AppIcon } from "@/components/icon/AppIcon"
import { FOCUS } from "@/components/ui/interaction"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { Rect } from "../floating/position"
import type { SymbolEntry } from "./catalog"
import {
  PICKER_COLUMNS,
  PICKER_TABS,
  pickerSections,
  stepCell,
  type PickerSectionKey,
  type PickerStep,
} from "./picker-model"

const STEPS: Readonly<Record<string, PickerStep>> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
}

/** Room a sticky group label takes at the top of the scroll area. */
const LABEL_ROOM = 30

const FADE = "24px"

export interface SymbolPickerProps {
  anchor: Rect
  /** Where the popover is mounted, so the opener can remove it in one step. */
  container: HTMLElement
  recents: readonly string[]
  onPick: (entry: SymbolEntry, keepOpen: boolean) => void
  /** Escape closes and gives the caret back. */
  onCancel: () => void
  /** A press or focus outside closes it and leaves focus where it went. */
  onDismiss: () => void
}

function virtualAnchor(anchor: Rect) {
  const rect = {
    x: anchor.left,
    y: anchor.top,
    top: anchor.top,
    left: anchor.left,
    bottom: anchor.bottom,
    right: anchor.right,
    width: anchor.right - anchor.left,
    height: anchor.bottom - anchor.top,
  }
  return { current: { getBoundingClientRect: () => ({ ...rect, toJSON: () => rect }) as DOMRect } }
}

/**
 * The browsing path to a symbol: a small popover over the note with a search
 * field, a row of group buttons that scroll one list, and a footer naming the
 * character under the pointer or the cursor with the name that types it.
 * Focus stays in the search field, so typing always searches and the arrow keys
 * walk the grid.
 */
export function SymbolPicker({ anchor, container, recents, onPick, onCancel, onDismiss }: SymbolPickerProps) {
  const t = useT()
  const nt = (key: string, params?: Record<string, string | number>) => t("NotesEditor", key, params)
  const id = useId()
  const [query, setQuery] = useState("")
  const [at, setAt] = useState(0)
  const [tab, setTab] = useState<PickerSectionKey>("recent")
  const [fade, setFade] = useState({ left: false, right: false })
  const grid = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const jumping = useRef<ReturnType<typeof setTimeout> | null>(null)
  const virtualRef = useMemo(() => virtualAnchor(anchor), [anchor])

  const sections = useMemo(() => pickerSections(query, recents), [query, recents])
  const flat = useMemo(() => sections.flatMap((section) => section.items), [sections])
  const shown = flat[at]
  const searching = query.trim().length > 0
  const tabs = PICKER_TABS.filter(({ key }) => sections.some((section) => section.key === key))
  const cellId = (index: number) => `${id}-cell-${String(index)}`

  useEffect(() => {
    setTab(sections[0]?.key ?? "recent")
    if (grid.current) grid.current.scrollTop = 0
  }, [sections])

  const measureFade = () => {
    const bar = strip.current
    if (!bar) return
    setFade({ left: bar.scrollLeft > 1, right: bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 1 })
  }

  useEffect(() => {
    const bar = strip.current
    const active = bar?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (bar && active) {
      if (active.offsetLeft < bar.scrollLeft + 8) bar.scrollLeft = Math.max(0, active.offsetLeft - 8)
      else if (active.offsetLeft + active.offsetWidth > bar.scrollLeft + bar.clientWidth - 8) {
        bar.scrollLeft = active.offsetLeft + active.offsetWidth - bar.clientWidth + 8
      }
    }
    measureFade()
  }, [tab, tabs.length])

  const reveal = (index: number) => {
    const scroller = grid.current
    const cell = scroller?.querySelector<HTMLElement>(`[data-cell="${String(index)}"]`)
    if (!scroller || !cell) return
    if (cell.offsetTop < scroller.scrollTop + LABEL_ROOM) scroller.scrollTop = cell.offsetTop - LABEL_ROOM
    else if (cell.offsetTop + cell.offsetHeight > scroller.scrollTop + scroller.clientHeight) {
      scroller.scrollTop = cell.offsetTop + cell.offsetHeight - scroller.clientHeight + 8
    }
  }

  const jump = (key: Exclude<PickerSectionKey, "results">) => {
    const section = grid.current?.querySelector<HTMLElement>(`[data-group="${key}"]`)
    if (!section || !grid.current) return
    setTab(key)
    if (jumping.current) clearTimeout(jumping.current)
    jumping.current = setTimeout(() => {
      jumping.current = null
    }, 450)
    grid.current.scrollTo({ top: section.offsetTop - 2, behavior: "smooth" })
  }

  useEffect(
    () => () => {
      if (jumping.current) clearTimeout(jumping.current)
    },
    [],
  )

  const onScroll = () => {
    const scroller = grid.current
    if (!scroller || searching || jumping.current) return
    let current: PickerSectionKey | null = null
    scroller.querySelectorAll<HTMLElement>("[data-group]").forEach((section) => {
      if (section.offsetTop <= scroller.scrollTop + LABEL_ROOM) current = section.dataset.group as PickerSectionKey
    })
    if (current) setTab(current)
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    const step = STEPS[event.key]
    if (step) {
      event.preventDefault()
      const next = stepCell(sections, at, step)
      if (next >= 0) {
        setAt(next)
        reveal(next)
      }
      return
    }
    if (event.key === "Enter") {
      event.preventDefault()
      if (shown) onPick(shown, event.shiftKey)
      return
    }
    // A key typed while a button has focus belongs to the search.
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && event.target !== input.current) input.current?.focus()
  }

  const maskImage = `linear-gradient(to right, ${fade.left ? `transparent, black ${FADE}` : "black, black"}, ${fade.right ? `black calc(100% - ${FADE}), transparent` : "black, black"})`

  let n = -1
  return (
    <RadixPopover.Root open onOpenChange={(open) => !open && onDismiss()}>
      <RadixPopover.Anchor virtualRef={virtualRef} />
      <RadixPopover.Portal container={container}>
        <RadixPopover.Content
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={8}
          role="dialog"
          aria-label={nt("SymbolPaletteLabel")}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            input.current?.focus()
          }}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => {
            event.preventDefault()
            if (!event.isComposing) onCancel()
          }}
          onKeyDown={onKeyDown}
          onMouseDown={(event) => {
            if (event.target !== input.current) event.preventDefault()
          }}
          style={{ maxHeight: "var(--radix-popper-available-height)" }}
          className="z-[95] flex w-[min(352px,calc(100vw-32px))] origin-[var(--radix-popper-transform-origin)] animate-menu-in flex-col rounded-[var(--radius-pop)] bg-surface-float font-sans text-[13.5px] text-ink shadow-[var(--e-pop)] outline-none"
        >
          <div className="flex shrink-0 items-center gap-2 px-3 pb-1 pt-2.5">
            <AppIcon name="search" size={15} className="shrink-0 text-ink-3" />
            <input
              ref={input}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setAt(0)
              }}
              role="combobox"
              aria-expanded="true"
              aria-controls={`${id}-list`}
              aria-activedescendant={shown ? cellId(at) : undefined}
              aria-autocomplete="list"
              placeholder={nt("SymbolPickerSearch")}
              aria-label={nt("SymbolPickerSearch")}
              autoComplete="off"
              spellCheck={false}
              className="h-7 min-w-0 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-ink-4"
            />
          </div>
          {!searching ? (
            <div
              ref={strip}
              role="toolbar"
              aria-label={nt("SymbolPickerGroups")}
              onScroll={measureFade}
              onWheel={(event) => {
                if (strip.current && Math.abs(event.deltaY) > Math.abs(event.deltaX)) strip.current.scrollLeft += event.deltaY
              }}
              style={{ maskImage, WebkitMaskImage: maskImage }}
              className="relative flex shrink-0 gap-0.5 overflow-x-auto px-2 pb-1.5 [scrollbar-width:none]"
            >
              {tabs.map(({ key, labelKey }) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={tab === key}
                  onClick={() => jump(key)}
                  className={cn(
                    "h-6 shrink-0 rounded-[5px] px-2 text-[12px] font-medium text-ink-3 transition-colors hover:text-ink-2 aria-pressed:bg-frame-hover aria-pressed:text-ink",
                    FOCUS,
                  )}
                >
                  {nt(labelKey)}
                </button>
              ))}
            </div>
          ) : null}
          <div className="h-px shrink-0 bg-line-soft" />
          <div
            ref={grid}
            id={`${id}-list`}
            role="listbox"
            aria-label={nt("SymbolPaletteLabel")}
            onScroll={onScroll}
            className="scroll-thin relative min-h-0 max-h-[232px] flex-[1_1_232px] overflow-y-auto px-2 pb-2"
          >
            {flat.length === 0 ? <p className="m-0 px-1.5 py-3 text-[13px] text-ink-3">{nt("SymbolPickerEmpty", { query })}</p> : null}
            {sections.map((section) => (
              <div key={section.key} role="group" data-group={section.key} aria-label={nt(section.labelKey)}>
                <div aria-hidden="true" className="sticky top-0 z-[1] bg-surface-float px-1.5 pb-1 pt-2 text-[11.5px] font-medium text-ink-3">
                  {nt(section.labelKey)}
                </div>
                <div style={{ gridTemplateColumns: `repeat(${String(PICKER_COLUMNS)}, minmax(0, 1fr))` }} className="grid gap-0.5">
                  {section.items.map((entry) => {
                    n += 1
                    const index = n
                    return (
                      <div
                        key={entry.name}
                        id={cellId(index)}
                        role="option"
                        aria-selected={index === at}
                        data-cell={index}
                        data-on={index === at ? "" : undefined}
                        aria-label={`\\${entry.name}`}
                        onPointerMove={() => setAt(index)}
                        onClick={(event) => onPick(entry, event.shiftKey)}
                        className="grid h-9 cursor-pointer place-items-center rounded-md font-math text-[18px] leading-none text-ink transition-colors duration-[var(--duration-instant)] data-[on]:bg-frame-hover"
                      >
                        {entry.char}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
          <div className="flex h-11 shrink-0 items-center gap-3 border-t border-line-soft px-3">
            {shown ? (
              <>
                <span className="grid size-7 shrink-0 place-items-center rounded-md bg-frame-hover font-math text-[19px] leading-none">{shown.char}</span>
                <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-ink-2">\{shown.name}</span>
              </>
            ) : null}
          </div>
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  )
}
