import type { ReactNode } from "react"

import { navigate } from "@/app/router"
import { OpenInNewTabItem } from "@/components/shell/sidebar/OpenInNewTabItem"
import { ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu"
import { useT } from "@/i18n/useT"
import { readNoteSummary, useDeleteNote, useDuplicateNote, useUpdateNoteMetadata } from "@/notes/api"
import { metadataUpdateOf } from "@/notes/note-metadata"
import { useNoteTransfer } from "@/notes/transfer/store"
import { openNoteInPeek } from "@/peek/store"
import { useUndoDelete } from "@/trash/undo"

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
  const nt = (key: string, params?: Record<string, string | number>) => t("Notes", key, params)
  const undo = useUndoDelete()
  const updateNote = useUpdateNoteMetadata()
  const deleteNote = useDeleteNote()
  const duplicateNote = useDuplicateNote()
  const openTransfer = useNoteTransfer((state) => state.open)

  const toggleFavourite = async () => {
    const note = await readNoteSummary(id)
    if (note) await updateNote.mutateAsync(metadataUpdateOf(note, { isFavorite: !favourite }))
  }

  const duplicate = async () => {
    const copy = await duplicateNote.mutateAsync({ id, title: nt("DuplicateNoteTitleFormat", { 0: title }) })
    navigate("notes", copy.id)
  }

  return (
    <>
      {leading}
      <ContextMenuItem icon={favourite ? "common/star-filled" : "common/star"} onSelect={() => void toggleFavourite()}>
        {favourite ? nt("Unfavourite") : nt("Favourite")}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <OpenInNewTabItem route={routeOfItem("note", id).join("/")} />
      <ContextMenuItem icon="common/panel-right" onSelect={() => openNoteInPeek(id)}>
        {t("App", "PeekOpenInSidePeek")}
      </ContextMenuItem>
      <ContextMenuItem icon="common/copy" onSelect={() => void duplicate()}>
        {nt("Duplicate")}
      </ContextMenuItem>
      <ContextMenuItem
        icon="common/upload"
        onSelect={() => openTransfer({ direction: "export", scope: { label: title, noteIds: [id] } })}
      >
        {nt("Export")}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem icon="common/trash" danger onSelect={() => void deleteNote.mutateAsync(id).then(undo)}>
        {nt("DeleteNote")}
      </ContextMenuItem>
    </>
  )
}
