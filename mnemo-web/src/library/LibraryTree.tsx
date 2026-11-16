import { Fragment, useEffect, useMemo, useRef } from "react"
import type { ReactNode, RefObject } from "react"

import { useHashRoute } from "@/app/router"
import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useT } from "@/i18n/useT"
import { TreeDragLayer } from "@/library/tree/TreeDragLayer"
import { TreeNav } from "@/library/tree/TreeNav"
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
import { FavouriteIdsContext, FolderRow, ItemRow } from "./LibraryRows"
import { planLibraryMove, type LibraryDragHandle } from "./plan"
import { selectionFromHash } from "./selection"
import {
  buildLibraryTree,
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
  const selectedKey = selection ? `${selection.kind}:${selection.id}` : null

  const surfaceRef = useRef<HTMLDivElement>(null)
  const folderActions = useFolderActions({ filter, folders, items })

  // Bring the open item into view once, when it is first drawn, as the notes sidebar did. Later
  // renders leave the scroll alone so a person scrolling the list is not fought.
  const revealed = useRef<string | null>(null)
  useEffect(() => {
    if (!selectedKey || revealed.current === selectedKey || !keys.includes(selectedKey)) return
    const row = Array.from(scrollRef.current?.querySelectorAll<HTMLElement>("[data-tree-key]") ?? []).find(
      (element) => element.dataset.treeKey === selectedKey,
    )
    if (!row) return
    revealed.current = selectedKey
    row.scrollIntoView?.({ block: "nearest" })
  }, [selectedKey, keys])

  const drag = useLibraryDrag({
    surfaceRef,
    scrollRef,
    folders,
    // Planned from the data in hand: while a move settles there is nothing to plan against.
    plan: (handle: LibraryDragHandle, target) => {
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

  const level = (start: number, end: number): ReactNode[] => {
    const out: ReactNode[] = []
    let i = start
    while (i < end) {
      const row = rows[i]
      let next = i + 1
      while (next < end && rows[next].depth > row.depth) next++
      out.push(
        <Fragment key={treeKeyOf(row)}>
          {row.kind === "folder" ? (
            <FolderRow
              row={row}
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
          ) : (
            <ItemRow
              row={row}
              selected={selectedKey === `${row.item.kind}:${row.id}`}
              drag={drag}
              onToggleNote={toggleNote}
            />
          )}
          {next > i + 1 ? (
            <div role="group" className="flex flex-col gap-px">
              {level(i + 1, next)}
            </div>
          ) : null}
        </Fragment>,
      )
      i = next
    }
    return out
  }

  return (
    <FavouriteIdsContext.Provider value={favouriteIds}>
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
                fallbackKey={selectedKey && keys.includes(selectedKey) ? selectedKey : (keys[0] ?? null)}
                onToggle={toggleRow}
              >
                <div ref={surfaceRef} className="flex flex-col gap-px">
                  {level(0, rows.length)}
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
    </FavouriteIdsContext.Provider>
  )
}

export type { TreeRow }
