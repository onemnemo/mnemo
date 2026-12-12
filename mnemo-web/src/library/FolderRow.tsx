import { AppIcon } from "@/components/icon/AppIcon"
import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSubMenu,
} from "@/components/ui/context-menu"
import { useInlineEditor } from "@/components/ui/useInlineEditor"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { RenameInput } from "@/library/tree/RenameInput"
import { Row } from "@/library/tree/Row"
import type { TreeDragHandle } from "@/library/tree/geometry"
import { usePinWhileEditing } from "@/library/tree/renaming"
import type { RowPosition } from "@/library/tree/row-model"
import { MARK, keyOpens } from "@/library/tree/row-parts"
import type { TreeDrag } from "@/library/useLibraryDrag"

import type { FolderActions } from "./folder-actions"
import type { FolderRowModel } from "./tree-model"
import type { LibraryKind } from "./types"

const CREATE_ICON: Record<LibraryKind, string> = { note: "notes/compose", deck: "square-stack", map: "network" }
const CREATE_KEY: Record<LibraryKind, string> = { note: "NewPage", deck: "NewDeck", map: "NewMap" }
const KIND_KEY: Record<LibraryKind, string> = { note: "KindPages", deck: "KindDecks", map: "KindMaps" }

export function FolderRow({
  row,
  treeKey,
  position,
  drag,
  actions,
  onToggle,
  onDelete,
  onRename,
  onNewFolder,
}: {
  row: FolderRowModel
  treeKey: string
  position?: RowPosition
  drag: TreeDrag
  actions: FolderActions
  onToggle: (id: string) => void
  onDelete: (row: FolderRowModel) => void
  onRename: (folderId: string, name: string) => Promise<void>
  onNewFolder: (parentId: string) => void
}) {
  const t = useT()
  const lt = (key: string) => t("Library", key)
  const rename = useInlineEditor()
  const { folder } = row
  usePinWhileEditing(treeKey, rename.editing)
  const handle: TreeDragHandle = { key: treeKey, kind: "folder", id: folder.id, label: folder.name }
  const { kinds } = actions
  const primary = kinds[0] ?? "note"
  const several = kinds.length > 1

  const commit = async (name: string) => {
    rename.close()
    const trimmed = name.trim()
    if (trimmed && trimmed !== folder.name) await onRename(folder.id, trimmed)
  }

  return (
    <Row
      treeKey={treeKey}
      rowKind="folder"
      id={folder.id}
      depth={row.depth}
      position={position}
      folderId={folder.id}
      expanded={row.expanded}
      drag={drag}
      handle={handle}
      editing={rename.editing ? <RenameInput initial={folder.name} onCommit={commit} onCancel={rename.close} /> : null}
      onActivate={() => onToggle(folder.id)}
      onKeyActivate={keyOpens(() => onToggle(folder.id))}
      onDoubleClick={rename.open}
      leading={
        <span aria-hidden className={MARK}>
          <AppIcon name={row.expanded ? "folder-open" : "folder"} size={16} className="group-hover:hidden group-focus-visible:hidden" />
          <AppIcon
            name="common/chevron-right"
            size={15}
            className={cn("hidden group-hover:inline-flex group-focus-visible:inline-flex", row.expanded && "rotate-90")}
          />
        </span>
      }
      label={folder.name}
      trailing={
        <span className="grid shrink-0 grid-cols-1 items-center justify-items-end">
          <em className="col-start-1 row-start-1 min-w-5 pr-1 text-right text-[12px] font-normal not-italic tabular-nums text-ink-3 group-hover:invisible">
            {row.count}
          </em>
          <span
            role="button"
            aria-label={lt(CREATE_KEY[primary])}
            title={lt(CREATE_KEY[primary])}
            onClick={(event) => {
              event.stopPropagation()
              actions.create(primary, folder.id)
            }}
            onPointerDown={(event) => event.stopPropagation()}
            className="invisible col-start-1 row-start-1 grid size-5 place-items-center rounded text-ink-3 hover:bg-frame-active hover:text-ink group-hover:visible"
          >
            <AppIcon name={CREATE_ICON[primary]} size={14} />
          </span>
        </span>
      }
      opensDialog={rename.opensEditor}
      menu={
        <>
          {kinds.map((kind) => (
            <ContextMenuItem key={kind} icon={CREATE_ICON[kind]} onSelect={() => actions.create(kind, folder.id)}>
              {lt(CREATE_KEY[kind])}
            </ContextMenuItem>
          ))}
          <ContextMenuItem icon="common/folder" onSelect={() => onNewFolder(folder.id)}>
            {lt("NewFolderInside")}
          </ContextMenuItem>
          <ContextMenuSeparator />
          {several ? (
            <>
              <ContextMenuSubMenu icon="common/download" label={lt("ImportHere")}>
                {kinds.map((kind) => (
                  <ContextMenuItem key={kind} onSelect={() => actions.importInto(kind, folder)}>
                    {lt(KIND_KEY[kind])}
                  </ContextMenuItem>
                ))}
              </ContextMenuSubMenu>
              <ContextMenuSubMenu icon="common/upload" label={lt("Export")}>
                {kinds.map((kind) => (
                  <ContextMenuItem
                    key={kind}
                    disabled={!actions.hasItems(kind, folder.id)}
                    onSelect={() => actions.exportFrom(kind, folder)}
                  >
                    {lt(KIND_KEY[kind])}
                  </ContextMenuItem>
                ))}
              </ContextMenuSubMenu>
            </>
          ) : (
            <>
              <ContextMenuItem icon="common/download" onSelect={() => actions.importInto(primary, folder)}>
                {lt("ImportHere")}
              </ContextMenuItem>
              <ContextMenuItem
                icon="common/upload"
                disabled={!actions.hasItems(primary, folder.id)}
                onSelect={() => actions.exportFrom(primary, folder)}
              >
                {lt("Export")}
              </ContextMenuItem>
            </>
          )}
          <ContextMenuItem icon="flyout/rename" onSelect={rename.openFromMenu}>
            {lt("Rename")}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem icon="common/trash" danger onSelect={() => onDelete(row)}>
            {lt("DeleteFolder")}
          </ContextMenuItem>
        </>
      }
    />
  )
}
