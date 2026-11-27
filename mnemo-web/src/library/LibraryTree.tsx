import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { ReactNode, RefObject } from "react"

import { useHashRoute } from "@/app/router"
import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useT } from "@/i18n/useT"
import { TreeDragLayer } from "@/library/tree/TreeDragLayer"
import { TreeNav } from "@/library/tree/TreeNav"
import type { TreeDragHandle } from "@/library/tree/geometry"
import { RenamingContext } from "@/library/tree/renaming"
import { modelMeasuredRows, rowPositions } from "@/library/tree/row-model"
import { ROW_STRIDE, useRowWindow } from "@/library/tree/useRowWindow"
import type { NavItem } from "@/library/tree/tree-keys"
import { toast } from "@/stores/toast"

import {
  useApplyLibraryMove,
  useCreateLibraryFolder,
  useLibraryData,
  useRenameLibraryFolder,
} from "./api"
import { useNotesQuery } from "@/notes/api"
import { useLibraryExpansion } from "./expansion"
import { useFolderActions } from "./folder-actions"
import { useRemoveFolder } from "./folder-removal"
import { FolderRow } from "./FolderRow"
import { KindRow } from "./KindRow"
import { NoteRow } from "./NoteRow"
import { FavouriteIdsContext } from "./favourite-ids"
import { planLibraryMove } from "./plan"
import { selectionFromHash } from "./selection"
import {
  buildLibraryTree,
  itemTreeKey,
  noteHierarchyOf,
  treeKeyOf,
  type TreeRow,
} from "./tree-model"
import type { LibraryFilter } from "./types"
import { useLibraryDrag } from "./useLibraryDrag"

/**
 * The shared tree: pages, decks and maps in one set of folders, filtered by kind. It reads and
 * writes through the library routes for folders and through each module's own routes for items,
 * and draws every row from one pure model.
 */
export function LibraryTree({
  filter,
  scrollRef,
}: {
  filter: LibraryFilter
  /** The scrolling element the tree sits in. */
  scrollRef: RefObject<HTMLElement | null>
}) {
  const t = useT()
  const lt = (key: string, params?: Record<string, string | number>) => t("Library", key, params)

  const data = useLibraryData()
  const { folders, items } = data
  const createFolder = useCreateLibraryFolder()
  const renameFolder = useRenameLibraryFolder()
  const applyMove = useApplyLibraryMove()

  const notesList = useNotesQuery().data
  const favouriteIds = useMemo(() => new Set((notesList ?? []).filter((n) => n.isFavorite).map((n) => n.id)), [notesList])

  const selection = selectionFromHash(useHashRoute())
  const hierarchy = useMemo(() => noteHierarchyOf(items, folders), [items, folders])
  const { collapsed, expandedNotes, toggleFolder, toggleNote } = useLibraryExpansion({
    selection,
    folders,
    items,
    hierarchy,
    loaded: !data.loading && !data.failed,
  })

  const rows = useMemo(
    () => buildLibraryTree({ folders, items, filter, collapsed, expandedNotes }),
    [folders, items, filter, collapsed, expandedNotes],
  )
  const keys = useMemo(() => rows.map(treeKeyOf), [rows])
  const navItems = useMemo<NavItem[]>(
    () =>
      rows.map((row, index) => ({
        key: keys[index],
        depth: row.depth,
        expanded: row.kind === "folder" || row.childCount > 0 ? row.expanded : undefined,
      })),
    [rows, keys],
  )
  const indexOfKey = useMemo(() => new Map(keys.map((key, index) => [key, index])), [keys])
  const selectedKey = selection ? itemTreeKey(selection.kind, selection.id) : null

  const surfaceRef = useRef<HTMLDivElement>(null)
  const folderActions = useFolderActions({ filter, folders, items })

  // Only the rows near the viewport are drawn, so a library of any size costs the same to mount.
  const windowed = useRowWindow({ count: rows.length, scrollRef, listRef: surfaceRef })
  const { scrollToIndex } = windowed
  // The row being renamed stays drawn, because a field that unmounts mid edit would lose the draft.
  const [renamingKey, setRenamingKey] = useState<string | null>(null)
  const renamingIndex = renamingKey === null ? undefined : indexOfKey.get(renamingKey)
  const { start, end } = windowed
  // Outside the slice the renamed row is drawn on its own with a spacer between, so the slice stays small and the row keeps its place.
  const pinnedIndex = renamingIndex !== undefined && (renamingIndex < start || renamingIndex >= end) ? renamingIndex : undefined
  const before = pinnedIndex !== undefined && pinnedIndex < start
  const after = pinnedIndex !== undefined && pinnedIndex >= end
  const positions = useMemo(() => rowPositions(rows.map((row) => row.depth)), [rows])
  const rowElement = (key: string) =>
    Array.from(surfaceRef.current?.querySelectorAll<HTMLElement>("[data-tree-key]") ?? []).find(
      (element) => element.dataset.treeKey === key,
    )

  // Brings the open item into view once, when it is first drawn. Later renders leave the scroll
  // alone so a person scrolling the list is not fought.
  const revealed = useRef<string | null>(null)
  useEffect(() => {
    const index = selectedKey ? indexOfKey.get(selectedKey) : undefined
    if (!selectedKey || index === undefined || revealed.current === selectedKey) return
    const element = rowElement(selectedKey)
    if (!element) {
      scrollToIndex(index)
      return
    }
    revealed.current = selectedKey
    element.scrollIntoView?.({ block: "nearest" })
  }, [selectedKey, indexOfKey, start, end, pinnedIndex, scrollToIndex])

  // A key press that moves to a row outside the drawn slice scrolls there and focuses it once drawn.
  const pendingFocus = useRef<string | null>(null)
  const focusRow = (key: string) => {
    const element = rowElement(key)
    if (element) return element.focus()
    const index = indexOfKey.get(key)
    if (index === undefined) return
    pendingFocus.current = key
    scrollToIndex(index)
  }
  useLayoutEffect(() => {
    const key = pendingFocus.current
    if (!key) return
    const element = rowElement(key)
    if (!element) return
    pendingFocus.current = null
    element.focus()
  }, [start, end, pinnedIndex])

  const fullRows = useCallback(
    (surface: Parameters<typeof modelMeasuredRows>[1], sample: Parameters<typeof modelMeasuredRows>[2]) =>
      modelMeasuredRows(rows, surface, sample, ROW_STRIDE),
    [rows],
  )

  const drag = useLibraryDrag({
    surfaceRef,
    scrollRef,
    folders,
    fullRows,
    // Planned from the data in hand: while a move settles there is nothing to plan against.
    plan: (handle: TreeDragHandle, target) => {
      if (applyMove.isPending) return null
      const planned = planLibraryMove(handle, target, { folders, items })
      return planned.folderWrites.length === 0 && planned.itemMoves.length === 0 ? null : planned
    },
    onDrop: (planned) =>
      applyMove.mutate(planned, {
        onError: () => toast.warning(lt("MoveErrorTitle"), { description: lt("MoveErrorMessage") }),
      }),
  })

  const addFolder = (parentId: string | null) =>
    void createFolder.mutateAsync({ name: lt("NewFolder"), parentId })

  const removeFolder = useRemoveFolder({ filter, folders, items })

  const toggleRow = (kind: string, id: string) => (kind === "folder" ? toggleFolder(id) : toggleNote(id))

  // One flat list, so the renamed row keeps its place in the tree as it moves in or out of the slice.
  const drawnChildren: ReactNode[] = []
  const pushGap = (rowsInGap: number) =>
    rowsInGap > 0 && drawnChildren.push(<div aria-hidden key="gap" style={{ height: rowsInGap * ROW_STRIDE - 1 }} />)

  const renderRow = (row: TreeRow, index: number) => {
    const position = positions[index]
    const treeKey = keys[index]
    return row.kind === "folder" ? (
      <FolderRow
        key={treeKey}
        treeKey={treeKey}
        row={row}
        position={position}
        drag={drag}
        actions={folderActions}
        onToggle={toggleFolder}
        onDelete={(target) => void removeFolder(target.folder)}
        onRename={(id, name) => {
          const folder = folders.find((candidate) => candidate.id === id)
          return folder ? renameFolder.mutateAsync({ folder, name }) : Promise.resolve()
        }}
        onNewFolder={addFolder}
      />
    ) : row.item.kind === "note" ? (
      <NoteRow
        key={treeKey}
        treeKey={treeKey}
        row={row}
        position={position}
        selected={selectedKey === treeKey}
        drag={drag}
        onToggleNote={toggleNote}
      />
    ) : (
      <KindRow
        key={treeKey}
        treeKey={treeKey}
        row={row}
        position={position}
        selected={selectedKey === treeKey}
        drag={drag}
      />
    )
  }

  if (before) {
    drawnChildren.push(renderRow(rows[pinnedIndex], pinnedIndex))
    pushGap(start - pinnedIndex - 1)
  }
  for (let index = start; index < end; index++) drawnChildren.push(renderRow(rows[index], index))
  if (after) {
    pushGap(pinnedIndex - end)
    drawnChildren.push(renderRow(rows[pinnedIndex], pinnedIndex))
  }

  return (
    <FavouriteIdsContext.Provider value={favouriteIds}>
      <RenamingContext.Provider value={setRenamingKey}>
      <div>
        {data.failed ? (
          // A read that did not answer looks exactly like an empty library, and telling someone
          // their content is gone when it is not is the worst thing this tree can do.
          <div data-testid="tree-load-failed" className="flex flex-col items-center gap-2 px-2 py-6 text-center">
            <AppIcon name="common/triangle-alert" size={18} className="text-ink-3" />
            <p className="text-[13px] font-medium text-ink-2">{lt("LoadFailedTitle")}</p>
            <p className="text-[12.5px] text-ink-3">{lt("LoadFailedDescription")}</p>
            <Button size="sm" variant="outline" className="mt-1" onClick={data.retry}>
              {t("Common", "Retry")}
            </Button>
          </div>
        ) : data.loading ? (
          <div className="flex flex-col gap-1 px-1 pt-2">
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} className="h-[22px] w-full" />
            ))}
          </div>
        ) : (
          <>
            {rows.length === 0 ? (
              <p className="px-2 py-6 text-center text-[12.5px] text-ink-3">{lt("Empty")}</p>
            ) : (
              <TreeNav
                label={lt("TreeLabel")}
                keys={keys}
                items={navItems}
                fallbackKey={selectedKey && indexOfKey.has(selectedKey) ? selectedKey : (keys[0] ?? null)}
                onToggle={toggleRow}
                onFocusRow={focusRow}
                isDrawn={(key) => {
                  const index = indexOfKey.get(key)
                  return index !== undefined && ((index >= start && index < end) || index === pinnedIndex)
                }}
              >
                <div
                  ref={surfaceRef}
                  className="flex flex-col gap-px"
                  style={{ paddingTop: (before ? pinnedIndex : start) * ROW_STRIDE, paddingBottom: (rows.length - (after ? pinnedIndex + 1 : end)) * ROW_STRIDE }}
                >
                  {drawnChildren}
                </div>
              </TreeNav>
            )}
            <button
              type="button"
              onClick={() => addFolder(null)}
              className="mt-px flex h-[30px] w-full items-center gap-[9px] rounded-md pl-2 pr-1.5 text-left text-[14px] font-medium text-ink-3 outline-none transition-colors duration-[var(--duration-instant)] hover:bg-frame-hover hover:text-ink-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
            >
              <span aria-hidden className="grid size-4 shrink-0 place-items-center">
                <AppIcon name="common/plus" size={16} />
              </span>
              {lt("NewFolder")}
            </button>
          </>
        )}
        <TreeDragLayer {...drag} />
      </div>
      </RenamingContext.Provider>
    </FavouriteIdsContext.Provider>
  )
}
