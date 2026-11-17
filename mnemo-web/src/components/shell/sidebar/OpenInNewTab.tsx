import type { MouseEvent, ReactNode } from "react"

import { tabs } from "@/app/tabs/store"
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu"
import { useT } from "@/i18n/useT"

/** Opens a page in a tab beside the current one and switches to it. */
export function OpenInNewTabItem({ route }: { route: string }) {
  const t = useT()
  return (
    <ContextMenuItem icon="plus" onSelect={() => tabs.openBeside(route)}>
      {t("Sidebar", "OpenInNewTab")}
    </ContextMenuItem>
  )
}

/** Props that make a middle click open the page in a new tab behind this one. */
export function middleClickOpens(route: string) {
  return {
    onMouseDown: (event: MouseEvent) => {
      if (event.button === 1) event.preventDefault()
    },
    onAuxClick: (event: MouseEvent) => {
      if (event.button !== 1) return
      event.preventDefault()
      tabs.openInBackground(route)
    },
  }
}

/** A sidebar control with a menu that offers its page in a new tab. */
export function NewTabMenu({ route, children }: { route: string; children: ReactNode }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        <OpenInNewTabItem route={route} />
      </ContextMenuContent>
    </ContextMenu>
  )
}
