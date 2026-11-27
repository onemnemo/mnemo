import type { ReactNode } from "react"

import { OpenInNewTabItem } from "@/components/shell/sidebar/OpenInNewTabItem"
import { ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu"
import { useT } from "@/i18n/useT"
import { useNoteVerbs } from "@/notes/useNoteVerbs"
import { openNoteInPeek } from "@/peek/store"

import { routeOfItem } from "./selection"

/** The page verbs the tree and the notes overview share. */
export function NoteMenuItems({
  id,
  title,
  favourite,
  leading,
}: {
  id: string
  title: string
  favourite: boolean
  leading?: ReactNode
}) {
  const t = useT()
  const verbs = useNoteVerbs({ id, title, favourite })

  return (
    <>
      {leading}
      <ContextMenuItem icon={verbs.favourite.icon} onSelect={verbs.favourite.run}>
        {verbs.favourite.label}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <OpenInNewTabItem route={routeOfItem("note", id).join("/")} />
      <ContextMenuItem icon="common/panel-right" onSelect={() => openNoteInPeek(id)}>
        {t("App", "PeekOpenInSidePeek")}
      </ContextMenuItem>
      <ContextMenuItem icon={verbs.duplicate.icon} onSelect={verbs.duplicate.run}>
        {verbs.duplicate.label}
      </ContextMenuItem>
      <ContextMenuItem icon={verbs.export.icon} onSelect={verbs.export.run}>
        {verbs.export.label}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem icon={verbs.remove.icon} danger onSelect={verbs.remove.run}>
        {verbs.remove.label}
      </ContextMenuItem>
    </>
  )
}
