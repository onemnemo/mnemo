import type { ReactNode } from "react"

import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu"

import { OpenInNewTabItem } from "./OpenInNewTabItem"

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
