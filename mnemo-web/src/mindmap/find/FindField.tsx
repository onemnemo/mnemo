import { useEffect, useRef, type KeyboardEvent } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import type { TranslateFn } from "@/i18n/types"
import { useT } from "@/i18n/useT"

import { barIconButton, keepCanvasFocus } from "../chrome/bar-button"
import type { MindmapFind } from "./useMindmapFind"

/** What the walk is on, as words: nothing until there is a query, then the place or that nothing matched. */
export function findCountText(find: Pick<MindmapFind, "query" | "count" | "index" | "settled">, t: TranslateFn): string {
  if (find.query.trim().length === 0 || !find.settled) return ""
  if (find.count === 0) return t("Mindmap", "FindNoMatches")
  return t("Mindmap", "FindCountFormat", { 0: find.index + 1, 1: find.count })
}

/** The page bar's query field. */
export function FindField({ find }: { find: MindmapFind }) {
  const t = useT()
  const input = useRef<HTMLInputElement>(null)

  // Focus and select on open and on every further Ctrl+F.
  useEffect(() => {
    if (find.open) {
      input.current?.focus()
      input.current?.select()
    }
  }, [find.open, find.opened])

  // Handled keys still bubble, so app chords keep working while typing.
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault()
      if (event.shiftKey) find.previous()
      else find.next()
      return
    }
    if (event.key === "Escape") {
      event.preventDefault()
      find.close()
      return
    }
    if ((event.ctrlKey || event.metaKey) && (event.key === "f" || event.key === "F")) {
      // Ours, not the browser's own bar.
      event.preventDefault()
      input.current?.select()
    }
  }

  return (
    <input
      ref={input}
      type="text"
      value={find.query}
      placeholder={t("Mindmap", "FindInMap")}
      aria-label={t("Mindmap", "FindInMap")}
      onChange={(event) => find.setQuery(event.target.value)}
      onKeyDown={onKeyDown}
      onBlur={(event) => {
        if (!find.open || find.query.trim() !== "" || !document.hasFocus()) return
        if (event.currentTarget.closest("[role='search']")?.contains(event.relatedTarget as Node | null)) return
        find.close()
      }}
      className="h-7 min-w-0 flex-1 bg-transparent text-[13.5px] text-ink placeholder:text-ink-3 focus:outline-none"
    />
  )
}

/** Previous, next and close. A press leaves the keyboard in the field. */
export function FindSteps({ find }: { find: MindmapFind }) {
  const t = useT()
  return (
    <>
      <button
        type="button"
        {...keepCanvasFocus}
        disabled={find.count === 0}
        onClick={find.previous}
        aria-label={t("Mindmap", "FindPrevious")}
        title={t("Mindmap", "FindPrevious")}
        className={barIconButton()}
      >
        <AppIcon name="common/chevron-up" size={16} />
      </button>
      <button
        type="button"
        {...keepCanvasFocus}
        disabled={find.count === 0}
        onClick={find.next}
        aria-label={t("Mindmap", "FindNext")}
        title={t("Mindmap", "FindNext")}
        className={barIconButton()}
      >
        <AppIcon name="common/chevron-down" size={16} />
      </button>
    </>
  )
}
