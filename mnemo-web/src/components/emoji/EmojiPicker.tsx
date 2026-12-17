import { useEffect, useMemo, useRef, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { EMOJI_CATEGORY_KEY, RECENT_CATEGORY, type EmojiCategoryId } from "@/emoji/categories"
import { orderCategories } from "@/emoji/context"
import { loadEmojiIndex } from "@/emoji/dataset"
import { readRecentEmoji, rememberEmoji } from "@/emoji/recent"
import { searchEmoji } from "@/emoji/search"
import type { EmojiEntry, EmojiIndex } from "@/emoji/types"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

interface Section {
  id: string
  label: string
  entries: readonly EmojiEntry[]
}

export function EmojiPicker({
  value,
  context = "",
  onSelect,
  onClear,
}: {
  value: string | null
  context?: string
  onSelect: (char: string) => void
  onClear: () => void
}) {
  const t = useT()
  const tr = (key: string) => t("EmojiPicker", key)

  const [index, setIndex] = useState<EmojiIndex | null>(null)
  const [query, setQuery] = useState("")
  const [recent, setRecent] = useState<readonly string[]>(() => readRecentEmoji())

  useEffect(() => {
    let live = true
    void loadEmojiIndex().then((loaded) => {
      if (live) setIndex(loaded)
    })
    return () => {
      live = false
    }
  }, [])

  const sections = useMemo<Section[]>(() => {
    if (!index) return []

    const needle = query.trim()
    if (needle) {
      const entries = searchEmoji(index, needle)
      return entries.length > 0 ? [{ id: "results", label: tr("Results"), entries }] : []
    }

    const available: EmojiCategoryId[] = recent.length > 0 ? [RECENT_CATEGORY] : []
    for (const [id, entries] of index.byCategory) {
      if (id !== RECENT_CATEGORY && entries.length > 0) available.push(id)
    }

    return orderCategories(context, available)
      .map((id) => ({
        id,
        label: tr(EMOJI_CATEGORY_KEY[id]),
        entries: id === RECENT_CATEGORY ? resolve(index, recent) : (index.byCategory.get(id) ?? []),
      }))
      .filter((section) => section.entries.length > 0)
    // tr only changes with the language bundle and is safe to omit from the deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, query, recent, context, t])

  const pick = (char: string) => {
    setRecent(rememberEmoji(char))
    onSelect(char)
  }

  return (
    <div className="w-[292px]">
      <div className="flex h-9 items-center justify-between border-b border-line-soft pl-3 pr-1.5">
        <span className="relative flex h-full items-center text-[12.5px] font-medium text-ink after:absolute after:inset-x-0 after:-bottom-px after:h-[1.5px] after:rounded-full after:bg-ink">
          {tr("Emoji")}
        </span>
        <button
          type="button"
          onClick={onClear}
          disabled={value === null}
          className="h-6 rounded-md px-1.5 text-[12px] text-ink-3 transition-colors hover:bg-frame-hover hover:text-ink disabled:pointer-events-none disabled:opacity-40"
        >
          {tr("Remove")}
        </button>
      </div>

      <div className="p-2">
        <div className="flex h-8 items-center gap-1.5 rounded-md bg-canvas-sunken px-2 shadow-[inset_0_0_0_1px_var(--line-soft)] transition-shadow focus-within:shadow-[inset_0_0_0_1.5px_var(--accent)]">
          <AppIcon name="common/search" size={14} strokeWidth={1.7} className="shrink-0 text-ink-icon" />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={tr("SearchPlaceholder")}
            aria-label={tr("SearchPlaceholder")}
            className="min-w-0 flex-1 bg-transparent text-[13px] text-ink placeholder:text-ink-3 focus:outline-none"
          />
        </div>

        <div data-emoji-scroll className="scroll-thin mt-2 max-h-[232px] overflow-y-auto">
          {index !== null && sections.length === 0 ? (
            <p className="px-1 py-6 text-center text-[12.5px] text-ink-3">{tr("NoMatchFormat").replace("{0}", query.trim())}</p>
          ) : null}

          {sections.map((section) => (
            <Section key={section.id} section={section} value={value} onPick={pick} />
          ))}
        </div>
      </div>
    </div>
  )
}

/** Height of one row in px. */
const ROW_HEIGHT = 34

// Grids build near the viewport only. Two thousand buttons up front is too slow.
// The placeholder keeps the scrollbar accurate.
function Section({
  section,
  value,
  onPick,
}: {
  section: Section
  value: string | null
  onPick: (char: string) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(false)

  useEffect(() => {
    const element = ref.current
    if (!element || shown) return

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setShown(true)
      },
      // Well ahead of the scroll so a fast flick does not reach a placeholder.
      { root: element.closest("[data-emoji-scroll]"), rootMargin: "400px" },
    )

    observer.observe(element)
    return () => observer.disconnect()
  }, [shown])

  const rows = Math.ceil(section.entries.length / 8)

  return (
    <div ref={ref} className="mb-1">
      <p className="px-1 pt-1 pb-1 text-[11.5px] text-ink-3">{section.label}</p>
      {shown ? (
        <div className="grid grid-cols-8 gap-0.5">
          {section.entries.map((entry) => (
            <button
              key={entry.char}
              type="button"
              title={entry.name}
              aria-label={entry.name}
              onClick={() => onPick(entry.char)}
              // Full width because eight fixed cells and the scrollbar overflow the popover.
              className={cn(
                "flex h-8 w-full items-center justify-center rounded-md text-[17px] leading-none transition-colors",
                entry.char === value ? "bg-frame-active shadow-[inset_0_0_0_1px_var(--line)]" : "hover:bg-frame-hover",
              )}
            >
              {entry.char}
            </button>
          ))}
        </div>
      ) : (
        <div style={{ height: rows * ROW_HEIGHT - 2 }} />
      )}
    </div>
  )
}

function resolve(index: EmojiIndex, chars: readonly string[]): readonly EmojiEntry[] {
  return chars.map((char) => index.byChar.get(char)).filter((entry): entry is EmojiEntry => entry !== undefined)
}
