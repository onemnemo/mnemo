import { useContext, useState } from "react"

import { ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"

import { TreePicksContext } from "./picks"

export function PicksMenu() {
  const t = useT()
  const picks = useContext(TreePicksContext)
  const [count] = useState(picks.count)
  return (
    <>
      <ContextMenuItem icon="common/x" onSelect={picks.clear}>
        {t("Library", "ClearSelection")}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem icon="common/trash" danger onSelect={picks.remove}>
        {tPlural(t, "Library", "MoveItemsToTrash", count)}
      </ContextMenuItem>
    </>
  )
}
