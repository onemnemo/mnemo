import { createContext, useContext, type ReactNode } from "react"

import { navigate } from "@/app/router"
import { tabs } from "@/app/tabs/store"
import { OpenInNewTabItem } from "@/components/shell/sidebar/OpenInNewTab"
import { AppIcon } from "@/components/icon/AppIcon"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSubMenu,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import { useInlineEditor } from "@/components/ui/useInlineEditor"
import { useDecksQuery } from "@/flashcards/api"
import { renderDeckContextMenu } from "@/flashcards/library/components/DeckRowContextMenu"
import { useDeckMenuEntries } from "@/flashcards/library/components/useDeckMenuEntries"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { mapMenuItems } from "@/mindmap/library/menu-items"
import { renderContextMenu } from "@/mindmap/library/components/LibraryMenu"
import { useLibraryActions } from "@/mindmap/library/useLibraryActions"
import { readNoteSummary, useDeleteNote, useDuplicateNote, useUpdateNoteMetadata } from "@/notes/api"
import { metadataUpdateOf } from "@/notes/note-metadata"
import { ChildToggle } from "@/library/tree/ChildToggle"
import { NoteMark } from "@/library/tree/NoteMark"
import { RenameInput } from "@/library/tree/RenameInput"
import { usePinWhileEditing } from "@/library/tree/renaming"
import type { RowPosition } from "@/library/tree/row-model"
import { useTabStop } from "@/library/tree/useTabStop"
import type { TreeDrag } from "@/library/useLibraryDrag"
import { useNoteTransfer } from "@/notes/transfer/store"
import { useMindmapTransfer } from "@/mindmap/transfer/store"
import { openNoteInPeek } from "@/peek/store"
import { useUndoDelete } from "@/trash/undo"

import type { LibraryDragHandle } from "./plan"
import { routeOfItem } from "./selection"
import type { FolderRowModel, ItemRowModel } from "./tree-model"
import type { LibraryFolder, LibraryItem, LibraryKind } from "./types"

const INDENT = 14

/** The ids of favourite pages, so a page row can offer the right star verb without its own query. */
export const FavouriteIdsContext = createContext<ReadonlySet<string>>(new Set())

/**
 * One 30px tree row: a leading mark, a label, and what trails it. States in order of precedence are
 * dragging (faded), current (active chip), hover (hover chip), rest.
 */
function Row({
  treeKey,
  rowKind,
  id,
  depth,
  position,
  folderId,
  itemKind,
  selected,
  expanded,
  drag,
  handle,
  editing,
  onActivate,
  onKeyActivate,
  onDoubleClick,
  leading,
  label,
  title,
  trailing,
  menu,
  opensDialog,
}: {
  treeKey: string
  rowKind: "folder" | "note" | "child"
  id: string
  depth: number
  position?: RowPosition
  folderId: string | null
  itemKind?: LibraryKind
  selected?: boolean
  expanded?: boolean
  drag: TreeDrag
  handle: LibraryDragHandle | null
  editing: ReactNode | null
  onActivate: (event: React.MouseEvent) => void
  onKeyActivate: (event: React.KeyboardEvent) => void
  onDoubleClick?: () => void
  leading: ReactNode
  label: string
  title?: string
  trailing?: ReactNode
  menu: ReactNode
  opensDialog?: () => boolean
}) {
  const tabIndex = useTabStop(treeKey)
  // The page a row opens, for the gestures that open it in a tab of its own.
  const route = rowKind !== "folder" && itemKind ? routeOfItem(itemKind, id).join("/") : null

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          role="treeitem"
          aria-selected={selected}
          aria-level={depth + 1}
          aria-posinset={position?.pos}
          aria-setsize={position?.size}
          aria-expanded={expanded}
          tabIndex={tabIndex}
          data-tree-key={treeKey}
          data-row-key={treeKey}
          data-row-item-kind={itemKind}
          data-row-kind={rowKind}
          data-row-id={id}
          data-row-depth={depth}
          data-row-folder={folderId ?? ""}
          onPointerDown={(event) => handle && !editing && drag.press(event, handle)}
          onClick={(event) => {
            if (editing || (handle && drag.suppressClick(treeKey))) return
            onActivate(event)
          }}
          onMouseDown={(event) => route && event.button === 1 && event.preventDefault()}
          onAuxClick={(event) => {
            if (!route || event.button !== 1) return
            event.preventDefault()
            tabs.openInBackground(route)
          }}
          onDoubleClick={onDoubleClick}
          onKeyDown={(event) => {
            if (editing) return
            onKeyActivate(event)
          }}
          style={{
            paddingLeft: 8 + depth * INDENT,
            opacity: handle && drag.sourceKey === treeKey ? 0.35 : undefined,
            transitionDuration: "var(--duration-instant)",
          }}
          className={cn(
            "group relative flex h-[30px] w-full cursor-pointer items-center gap-[9px] rounded-md pr-1.5 text-[14px] font-medium outline-none transition-colors",
            "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
            selected ? "bg-frame-active text-ink" : "text-ink-2 hover:bg-frame-hover",
          )}
        >
          {leading}
          {editing ?? (
            <span className="min-w-0 flex-1 truncate" title={title ?? label}>
              {label}
            </span>
          )}
          {trailing}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent opensDialog={opensDialog}>{menu}</ContextMenuContent>
    </ContextMenu>
  )
}

const MARK = "grid size-4 shrink-0 place-items-center text-ink-3"

function keyOpens(open: () => void) {
  return (event: React.KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return
    event.preventDefault()
    open()
  }
}

/** What a folder row can do for each kind it shows. Every verb takes the kind, so a filtered tree offers one. */
export interface FolderActions {
  kinds: readonly LibraryKind[]
  create: (kind: LibraryKind, folderId: string) => void
  importInto: (kind: LibraryKind, folder: LibraryFolder) => void
  exportFrom: (kind: LibraryKind, folder: LibraryFolder) => void
  hasItems: (kind: LibraryKind, folderId: string) => boolean
}

const CREATE_ICON: Record<LibraryKind, string> = { note: "notes/compose", deck: "square-stack", map: "network" }
const CREATE_KEY: Record<LibraryKind, string> = { note: "NewPage", deck: "NewDeck", map: "NewMap" }
const KIND_KEY: Record<LibraryKind, string> = { note: "KindPages", deck: "KindDecks", map: "KindMaps" }

export function FolderRow({
  row,
  position,
  drag,
  actions,
  onToggle,
  onDelete,
  onRename,
  onNewFolder,
}: {
  row: FolderRowModel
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
  const treeKey = `folder:${folder.id}`
  usePinWhileEditing(treeKey, rename.editing)
  const handle: LibraryDragHandle = { key: treeKey, kind: "folder", id: folder.id, label: folder.name }
  const { kinds } = actions
  // The hover plus makes the first kind on offer: a page on Home, the one kind in a filtered tree.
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
        <span
          aria-hidden
          className={cn(MARK, "transition-transform ease-[var(--ease-out)]", row.expanded && "rotate-90")}
          style={{ transitionDuration: "var(--duration-turn)" }}
        >
          <AppIcon name="common/chevron-right" size={15} />
        </span>
      }
      label={folder.name}
      trailing={
        <span className="grid shrink-0 grid-cols-1 items-center justify-items-end">
          <em className="col-start-1 row-start-1 min-w-5 pr-1 text-right text-[12.5px] font-normal not-italic tabular-nums text-ink-3 group-hover:invisible">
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

export function ItemRow({
  row,
  position,
  selected,
  drag,
  onToggleNote,
}: {
  row: ItemRowModel
  position?: RowPosition
  selected: boolean
  drag: TreeDrag
  onToggleNote: (id: string) => void
}) {
  const { item } = row
  if (item.kind === "note") {
    return <NoteRow row={row} position={position} selected={selected} drag={drag} onToggleNote={onToggleNote} />
  }
  return <KindRow row={row} position={position} selected={selected} drag={drag} />
}

function NoteRow({
  row,
  position,
  selected,
  drag,
  onToggleNote,
}: {
  row: ItemRowModel
  position?: RowPosition
  selected: boolean
  drag: TreeDrag
  onToggleNote: (id: string) => void
}) {
  const t = useT()
  const nt = (key: string, params?: Record<string, string | number>) => t("Notes", key, params)
  const undo = useUndoDelete()
  const rename = useInlineEditor()
  const updateNote = useUpdateNoteMetadata()
  const deleteNote = useDeleteNote()
  const duplicateNote = useDuplicateNote()
  const openTransfer = useNoteTransfer((state) => state.open)
  const { item } = row
  const favourite = useContext(FavouriteIdsContext).has(item.id)

  const title = item.title.trim() || nt("Untitled")
  const treeKey = `note:${item.id}`
  usePinWhileEditing(treeKey, rename.editing)
  // A child page is only navigated to, never dragged.
  const child = Boolean(item.parentNoteId)
  const handle: LibraryDragHandle | null = child
    ? null
    : { key: treeKey, kind: "note", itemKind: "note", id: item.id, label: title }

  const open = (alt: boolean) => (alt ? openNoteInPeek(item.id) : navigate("notes", item.id))

  const commit = async (value: string) => {
    rename.close()
    const trimmed = value.trim()
    if (trimmed === item.title.trim()) return
    const note = await readNoteSummary(item.id)
    if (note) await updateNote.mutateAsync(metadataUpdateOf(note, { title: trimmed }))
  }

  const toggleFavourite = async () => {
    const note = await readNoteSummary(item.id)
    if (note) await updateNote.mutateAsync(metadataUpdateOf(note, { isFavorite: !favourite }))
  }

  const duplicate = async () => {
    const copy = await duplicateNote.mutateAsync({ id: item.id, title: nt("DuplicateNoteTitleFormat", { 0: title }) })
    if (copy && typeof copy === "object" && "id" in copy) navigate("notes", String(copy.id))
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
      handle={handle ?? null}
      editing={rename.editing ? <RenameInput initial={item.title} onCommit={commit} onCancel={rename.close} /> : null}
      onActivate={(event) => open(event.altKey)}
      onKeyActivate={(event) => {
        if (event.key !== "Enter") return
        event.preventDefault()
        open(event.altKey)
      }}
      onDoubleClick={rename.open}
      leading={
        <ChildToggle
          icon={<NoteMark icon={item.icon} />}
          expanded={row.expanded}
          toggleable={!rename.editing && row.childCount > 0}
          onToggle={() => onToggleNote(item.id)}
        />
      }
      label={title}
      opensDialog={rename.opensEditor}
      menu={
        <>
          <ContextMenuItem icon="flyout/rename" onSelect={rename.openFromMenu}>
            {nt("Rename")}
          </ContextMenuItem>
          <ContextMenuItem icon={favourite ? "common/star-filled" : "common/star"} onSelect={() => void toggleFavourite()}>
            {favourite ? nt("Unfavourite") : nt("Favourite")}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <OpenInNewTabItem route={`notes/${item.id}`} />
          <ContextMenuItem icon="common/panel-right" onSelect={() => openNoteInPeek(item.id)}>
            {t("App", "PeekOpenInSidePeek")}
          </ContextMenuItem>
          <ContextMenuItem icon="common/copy" onSelect={() => void duplicate()}>
            {nt("Duplicate")}
          </ContextMenuItem>
          <ContextMenuItem
            icon="common/upload"
            onSelect={() => openTransfer({ direction: "export", scope: { label: title, noteIds: [item.id] } })}
          >
            {nt("Export")}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem
            icon="common/trash"
            danger
            onSelect={() => void deleteNote.mutateAsync(item.id).then(undo)}
          >
            {nt("DeleteNote")}
          </ContextMenuItem>
        </>
      }
    />
  )
}

const KIND_ICON = { deck: "square-stack", map: "network" } as const

function KindRow({
  row,
  position,
  selected,
  drag,
}: {
  row: ItemRowModel
  position?: RowPosition
  selected: boolean
  drag: TreeDrag
}) {
  const { item } = row
  const kind = item.kind as "deck" | "map"
  const treeKey = `${kind}:${item.id}`
  const handle: LibraryDragHandle = { key: treeKey, kind: "note", itemKind: kind, id: item.id, label: item.title }
  const open = () => {
    const [route, id] = routeOfItem(kind, item.id)
    navigate(route, id)
  }

  return (
    <Row
      treeKey={treeKey}
      rowKind="note"
      id={item.id}
      depth={row.depth}
      position={position}
      folderId={item.folderId}
      itemKind={kind}
      selected={selected}
      drag={drag}
      handle={handle}
      editing={null}
      onActivate={open}
      onKeyActivate={(event) => {
        if (event.key !== "Enter") return
        event.preventDefault()
        open()
      }}
      leading={
        <span aria-hidden className={MARK}>
          <AppIcon name={KIND_ICON[kind]} size={16} />
        </span>
      }
      label={item.title}
      menu={kind === "deck" ? <DeckMenu item={item} /> : <MapMenu item={item} />}
    />
  )
}

/** Mounted only while the menu is open, so a closed row costs no deck query. */
function DeckMenu({ item }: { item: LibraryItem }) {
  const decks = useDecksQuery()
  const deck = decks.data?.find((candidate) => candidate.id === item.id)
  return deck ? (
    <>
      <OpenInNewTabItem route={`flashcard-deck/${item.id}`} />
      <DeckMenuEntries deck={deck} />
    </>
  ) : null
}

function DeckMenuEntries({ deck }: { deck: NonNullable<ReturnType<typeof useDecksQuery>["data"]>[number] }) {
  const entries = useDeckMenuEntries(deck, deck.dueCounts.total === 0)
  return <>{renderDeckContextMenu(entries)}</>
}

function MapMenu({ item }: { item: LibraryItem }) {
  const t = useT()
  const actions = useLibraryActions()
  const openTransfer = useMindmapTransfer((state) => state.open)
  const title = item.title || t("Mindmap", "UntitledMap")
  const entries = mapMenuItems({
    t,
    on: {
      rename: () => void actions.renameMap(item.id, item.title),
      duplicate: () => void actions.duplicateMap(item.id),
      export: () => openTransfer({ direction: "export", scope: { label: title, mapIds: [item.id] } }),
      remove: () => void actions.deleteMap(item.id),
    },
  })
  return (
    <>
      <OpenInNewTabItem route={`mindmap/${item.id}`} />
      {renderContextMenu(entries)}
    </>
  )
}
