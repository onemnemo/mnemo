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
  /** False on a second copy of the bar to avoid announcing the count twice. */
  announce: boolean
  /** Null if all selected rows are in collapsed groups. */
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
