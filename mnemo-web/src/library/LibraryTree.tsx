import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { ReactNode, RefObject } from "react"

import { useHashRoute } from "@/app/router"
import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useT } from "@/i18n/useT"
import { TreeDragLayer } from "@/library/tree/TreeDragLayer"
import { TreeNav } from "@/library/tree/TreeNav"
import { FileDragLayer } from "@/library/tree/FileDragLayer"
import { subtreeBox, type TreeDragHandle, type TreeDropTarget } from "@/library/tree/geometry"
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
  type LibraryMovePlan,
} from "./api"
import { useNotesQuery } from "@/notes/api"
import { useLibraryExpansion } from "./expansion"
import { useFolderActions } from "./folder-actions"
import { useDropZone } from "./drop-zone"
import { FolderRow } from "./FolderRow"
import { KindRow } from "./KindRow"
import { NoteRow } from "./NoteRow"
import { FavouriteIdsContext } from "./favourite-ids"
import { TreePicksContext, type TreePicks } from "./picks"
import { planLibraryMoves } from "./plan"
import { useRemoveFolder, useRemoveItems } from "./removal"
import { selectionFromHash } from "./selection"
import {
  buildLibraryTree,
  itemTreeKey,
  noteHierarchyOf,
  treeKeyOf,
  withoutRows,
  type TreeRow,
} from "./tree-model"
import type { LibraryFilter } from "./types"
import { useLibraryDrag, type TreeDrag } from "./useLibraryDrag"
import { usePicks } from "./usePicks"
import { useTreeFileDrop } from "./useTreeFileDrop"

// Match the padding and indent in Row.
const LINE_INSET = 8
const ROW_INDENT = 14

type DropPlan = { move: LibraryMovePlan } | { trash: readonly TreeDragHandle[] }

function handleOf(row: TreeRow, untitled: string): TreeDragHandle {
  const key = treeKeyOf(row)
  return row.kind === "folder"
    ? { key, kind: "folder", id: row.id, label: row.folder.name }
    : { key, kind: "note", itemKind: row.item.kind, id: row.id, label: row.item.title.trim() || untitled }
}

export function LibraryTree({
  filter,
  scrollRef,
  fileAreaRef,
}: {
  filter: LibraryFilter
  scrollRef: RefObject<HTMLElement | null>
  // Files dropped anywhere in this element are imported.
  fileAreaRef?: RefObject<HTMLElement | null>
}) {
  const t = useT()
  const lt = (key: string, params?: Record<string, string | number>) => t("Library", key, params)

  const data = useLibraryData()
  const { folders, items } = data
  const { items: shownItems, standIn } = useMemo(() => withoutRows(items), [items])
  const createFolder = useCreateLibraryFolder()
  const renameFolder = useRenameLibraryFolder()
  const applyMove = useApplyLibraryMove()

  const notesList = useNotesQuery().data
  const favouriteIds = useMemo(() => new Set((notesList ?? []).filter((n) => n.isFavorite).map((n) => n.id)), [notesList])

  const opened = selectionFromHash(useHashRoute())
  const host = opened?.kind === "note" ? standIn.get(opened.id) : undefined
  const selection = opened && host ? { ...opened, id: host } : opened
  const hierarchy = useMemo(() => noteHierarchyOf(shownItems, folders), [shownItems, folders])
  const { collapsed, expandedNotes, toggleFolder, toggleNote } = useLibraryExpansion({
    selection,
    folders,
    items: shownItems,
    hierarchy,
    loaded: !data.loading && !data.failed,
  })

  const rows = useMemo(
    () => buildLibraryTree({ folders, items: shownItems, filter, collapsed, expandedNotes }),
    [folders, shownItems, filter, collapsed, expandedNotes],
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

  const windowed = useRowWindow({ count: rows.length, scrollRef, listRef: surfaceRef })
  const { scrollToIndex } = windowed
  // A renamed row stays drawn because an unmounted field would lose the draft.
  const [renamingKey, setRenamingKey] = useState<string | null>(null)
  const renamingIndex = renamingKey === null ? undefined : indexOfKey.get(renamingKey)
  const { start, end } = windowed
  const pinnedIndex = renamingIndex !== undefined && (renamingIndex < start || renamingIndex >= end) ? renamingIndex : undefined
  const before = pinnedIndex !== undefined && pinnedIndex < start
  const after = pinnedIndex !== undefined && pinnedIndex >= end
  const positions = useMemo(() => rowPositions(rows.map((row) => row.depth)), [rows])
  const rowElement = (key: string) =>
    Array.from(surfaceRef.current?.querySelectorAll<HTMLElement>("[data-tree-key]") ?? []).find(
      (element) => element.dataset.treeKey === key,
    )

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

  const picks = usePicks({ rows, keys, openKey: selectedKey })
  const pickedHandles = picks.outermost.map((row) => handleOf(row, t("Notes", "Untitled")))
  const removeItems = useRemoveItems({ filter, folders, items })
  const removing = useRef(false)
  // A second Delete during the first would show an Undo that restores nothing.
  const removePicked = async () => {
    if (removing.current) return
    removing.current = true
    try {
      if (await removeItems(pickedHandles)) picks.clear()
    } finally {
      removing.current = false
    }
  }

  // The line starts where a row at that depth starts.
  const indentLine = useCallback(
    (target: TreeDropTarget): TreeDropTarget => {
      if (!target.line) return target
      const inset = LINE_INSET + (rows.find((row) => row.id === target.refId)?.depth ?? 0) * ROW_INDENT
      return { ...target, line: { ...target.line, left: target.line.left + inset, width: target.line.width - inset } }
    },
    [rows],
  )

  const baseDrag = useLibraryDrag<DropPlan>({
    trash: true,
    retarget: indentLine,
    surfaceRef,
    scrollRef,
    folders,
    fullRows,
    // While a move settles there is nothing to plan against.
    plan: (handle: TreeDragHandle, target) => {
      const handles = handle.group ?? [handle]
      if (target.mode === "trash") return { trash: handles }
      if (applyMove.isPending) return null
      const move = planLibraryMoves(handles, target, { folders, items })
      return move.folderWrites.length === 0 && move.itemMoves.length === 0 ? null : { move }
    },
    onDrop: (planned) => {
      picks.clear()
      if ("trash" in planned) return void removeItems(planned.trash)
      applyMove.mutate(planned.move, {
        onError: () => toast.warning(lt("MoveErrorTitle"), { description: lt("MoveErrorMessage") }),
      })
    },
  })
  const drag: TreeDrag = {
    ...baseDrag,
    press: (event, handle) => {
      const grouped = picks.covered.has(handle.key) && pickedHandles.length > 1
      baseDrag.press(event, grouped ? { ...handle, group: pickedHandles } : handle)
    },
  }

  const fileDrop = useTreeFileDrop({
    areaRef: fileAreaRef,
    folders,
    filter,
    folderBox: (folderId) => {
      const surface = surfaceRef.current?.getBoundingClientRect()
      const row = surfaceRef.current?.querySelector("[data-tree-key]")?.getBoundingClientRect()
      const index = rows.findIndex((candidate) => candidate.kind === "folder" && candidate.id === folderId)
      return surface && row && index >= 0 ? subtreeBox(fullRows(surface, row), index) : null
    },
  })

  const zone = drag.handle !== null ? "trash" : fileDrop.files ? "import" : null
  const overZone = zone === "trash" ? drag.target?.mode === "trash" : fileDrop.files?.folderId === null
  useEffect(() => {
    useDropZone.getState().show(zone, overZone)
  }, [zone, overZone])
  useEffect(() => () => useDropZone.getState().show(null), [])

  const treePicks: TreePicks = {
    covered: picks.covered,
    count: pickedHandles.length,
    click: picks.click,
    toggle: picks.toggle,
    clear: picks.clear,
    remove: () => void removePicked(),
  }

  const addFolder = (parentId: string | null) =>
    void createFolder.mutateAsync({ name: lt("NewFolder"), parentId })

  const removeFolder = useRemoveFolder({ filter, folders, items })

  const toggleRow = (kind: string, id: string) => (kind === "folder" ? toggleFolder(id) : toggleNote(id))

  // One flat list keeps the renamed row in place as it moves in or out of the slice.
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
      <TreePicksContext.Provider value={treePicks}>
      <RenamingContext.Provider value={setRenamingKey}>
      <div>
        {data.failed ? (
          // A failed read looks like an empty library so the error is shown instead.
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
                onExtend={picks.extendByKey}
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
        <FileDragLayer {...fileDrop} clipRef={scrollRef} />
      </div>
      </RenamingContext.Provider>
      </TreePicksContext.Provider>
    </FavouriteIdsContext.Provider>
  )
}
