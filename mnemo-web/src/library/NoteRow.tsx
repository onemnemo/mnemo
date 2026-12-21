import { useContext } from "react"

import { describeError } from "@/api/error-copy"
import { navigate } from "@/app/router"
import { ContextMenuItem } from "@/components/ui/context-menu"
import { useInlineEditor } from "@/components/ui/useInlineEditor"
import { useT } from "@/i18n/useT"
import { createChildNote, readNoteSummary, useUpdateNoteMetadata } from "@/notes/api"
import { metadataUpdateOf } from "@/notes/note-metadata"
import { openNoteInPeek } from "@/peek/store"
import { toast } from "@/stores/toast"
import { ChildToggle } from "@/library/tree/ChildToggle"
import { NoteMark } from "@/library/tree/NoteMark"
import { RenameInput } from "@/library/tree/RenameInput"
import { Row } from "@/library/tree/Row"
import type { TreeDragHandle } from "@/library/tree/geometry"
import { usePinWhileEditing } from "@/library/tree/renaming"
import type { RowPosition } from "@/library/tree/row-model"
import { keyOpensItem } from "@/library/tree/row-parts"
import type { TreeDrag } from "@/library/useLibraryDrag"

import { FavouriteIdsContext } from "./favourite-ids"
import { NoteMenuItems } from "./NoteMenuItems"
import type { ItemRowModel } from "./tree-model"

export function NoteRow({
  row,
  treeKey,
  position,
  selected,
  drag,
  onToggleNote,
}: {
  row: ItemRowModel
  treeKey: string
  position?: RowPosition
  selected: boolean
  drag: TreeDrag
  onToggleNote: (id: string) => void
}) {
  const t = useT()
  const nt = (key: string, params?: Record<string, string | number>) => t("Notes", key, params)
  const rename = useInlineEditor()
  const updateNote = useUpdateNoteMetadata()
  const { item } = row
  const favourite = useContext(FavouriteIdsContext).has(item.id)

  const title = item.title.trim() || nt("Untitled")
  usePinWhileEditing(treeKey, rename.editing)
  const child = Boolean(item.parentNoteId)
  const handle: TreeDragHandle | null = child
    ? null
    : { key: treeKey, kind: "note", itemKind: "note", id: item.id, label: title }

  const open = (alt: boolean) => (alt ? openNoteInPeek(item.id) : navigate("notes", item.id))

  const addChild = async () => {
    try {
      const id = await createChildNote(item.id)
      if (!row.expanded) onToggleNote(item.id)
      navigate("notes", id)
    } catch (error) {
      toast.warning(describeError(t, error) ?? t("Errors", "RequestFailed"))
    }
  }

  const commit = async (value: string) => {
    rename.close()
    const trimmed = value.trim()
    if (trimmed === item.title.trim()) return
    const note = await readNoteSummary(item.id)
    if (note) await updateNote.mutateAsync(metadataUpdateOf(note, { title: trimmed }))
  }

  return (
    <Row
      treeKey={treeKey}
      rowKind={child ? "child" : "note"}
      id={item.id}
      depth={row.depth}
      position={position}
      folderId={item.folderId}
      itemKind="note"
      selected={selected}
      expanded={row.childCount > 0 ? row.expanded : undefined}
      drag={drag}
      handle={handle}
      editing={rename.editing ? <RenameInput initial={item.title} onCommit={commit} onCancel={rename.close} /> : null}
      onActivate={(event) => open(event.altKey)}
      onKeyActivate={keyOpensItem(open)}
      onDoubleClick={rename.open}
      leading={
        <ChildToggle
          icon={<NoteMark icon={item.icon} empty={item.isEmpty} database={Boolean(item.pageDatabaseId)} />}
          expanded={row.expanded}
          toggleable={!rename.editing && row.childCount > 0}
          onToggle={() => onToggleNote(item.id)}
        />
      }
      label={title}
      add={{ label: t("Library", "AddPageInside"), run: () => void addChild() }}
      opensDialog={rename.opensEditor}
      menu={
        <NoteMenuItems
          id={item.id}
          title={title}
          favourite={favourite}
          leading={
            <ContextMenuItem icon="flyout/rename" onSelect={rename.openFromMenu}>
              {nt("Rename")}
            </ContextMenuItem>
          }
        />
      }
    />
  )
}
