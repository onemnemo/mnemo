import { useEffect, useRef, type RefObject } from "react"

import { intlLocale } from "@/i18n/intl-locale"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"

import type { DatabaseRow } from "../api"
import { visiblePropertiesOf, type DatabaseSchema, type View } from "../model/schema"
import { writeClipboard } from "./clipboard"
import { isTextTarget } from "./history-keys"
import { planClear, rangeCopy, type PlanInput } from "./range-plan"
import type { CellWrites } from "./use-cell-writes"

/** Copy and cut use the selected rows if the focus is in the view or on the body. */
export function useTickedClipboard({
  databaseId,
  viewRef,
  held,
  schema,
  view,
  rows,
  openTicked,
  writes,
  editable,
}: {
  databaseId: string
  viewRef: RefObject<HTMLElement | null>
  /** False after a click outside the view. */
  held: () => boolean
  schema: DatabaseSchema | undefined
  view: View | undefined
  rows: readonly DatabaseRow[] | undefined
  openTicked: readonly string[]
  writes: CellWrites
  editable: boolean
}): void {
  const t = useT()
  const language = useI18nStore((state) => state.language)
  const copyTicked = useRef<(event: ClipboardEvent) => void>(() => undefined)
  copyTicked.current = (event) => {
    const target = event.target
    if (openTicked.length === 0 || event.defaultPrevented || !event.clipboardData || !held() || isTextTarget(target)) return
    // Copy the selected text instead of the rows.
    const marked = window.getSelection()
    if (marked && !marked.isCollapsed && marked.anchorNode && viewRef.current?.contains(marked.anchorNode)) return
    if (target !== document.body && !(target instanceof Node && viewRef.current?.contains(target))) return
    const shown = schema && view ? visiblePropertiesOf(view, schema) : []
    const byId = new Map((rows ?? []).map((row) => [row.noteId, row]))
    const input: PlanInput = {
      databaseId,
      checkWords: { yes: t("NotesEditor", "DatabaseCheckYes"), no: t("NotesEditor", "DatabaseCheckNo") },
      rowIds: openTicked,
      columnIds: shown.map((property) => property.id),
      rowOf: (id) => byId.get(id),
      propertyOf: (id) => shown.find((property) => property.id === id),
      locale: intlLocale(language),
    }
    const range = { rowFrom: 0, rowTo: openTicked.length - 1, columnFrom: 0, columnTo: shown.length - 1 }
    event.preventDefault()
    writeClipboard(event.clipboardData, rangeCopy(range, input))
    if (event.type === "cut" && editable) void writes.applyPlan(planClear(range, input, shown.find((property) => property.type === "title")?.id ?? null), "cut")
  }
  useEffect(() => {
    const onClipboard = (event: ClipboardEvent) => copyTicked.current(event)
    document.addEventListener("copy", onClipboard)
    document.addEventListener("cut", onClipboard)
    return () => {
      document.removeEventListener("copy", onClipboard)
      document.removeEventListener("cut", onClipboard)
    }
  }, [])
}
