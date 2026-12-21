/** Takes the tool side of the tab bar while rows are ticked: the count, what can be done with the rows and a way out. */

import type { ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/ui/icon-button"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"

export function SelectionBar({
  count,
  announce,
  onDuplicate,
  onDelete,
  onClear,
  children,
}: {
  count: number
  /** False for a second copy of the bar, so the count is read out once. */
  announce: boolean
  /** Null when every ticked row is in a collapsed group. */
  onDuplicate: (() => void) | null
  onDelete: () => void
  onClear: () => void
  children?: ReactNode
}) {
  const t = useT()
  return (
    <div data-selection-bar className="flex items-center gap-1 bg-canvas pl-3">
      <span role={announce ? "status" : undefined} className="mr-1 text-[13px] text-ink-2">
        {tPlural(t, "NotesEditor", "DatabaseSelected", count)}
      </span>
      {children}
      <Button variant="ghost" size="sm" icon={<AppIcon name="copy" size={14} />} disabled={onDuplicate === null} onClick={onDuplicate ?? undefined}>
        {t("NotesEditor", "DatabaseRowDuplicate")}
      </Button>
      <Button variant="danger" size="sm" icon={<AppIcon name="trash-2" size={14} />} onClick={onDelete}>
        {t("NotesEditor", "DatabaseSelectedDelete")}
      </Button>
      <IconButton icon="x" iconSize={15} label={t("NotesEditor", "DatabaseSelectionClear")} onClick={onClear} />
    </div>
  )
}
