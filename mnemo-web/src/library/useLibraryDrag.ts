import { useCallback, useRef } from "react"
import type { PointerEvent as ReactPointerEvent, RefObject } from "react"

import { usePointerDrag, DRAG_START_THRESHOLD, COMMIT_DISTANCE } from "@/lib/dnd/usePointerDrag"
import type { Point } from "@/lib/dnd/usePointerDrag"
import { resolveTreeDrop, type Box, type MeasuredRow, type TreeDragHandle, type TreeDropTarget } from "./tree/geometry"

import { overZone } from "./drop-zone"
import type { LibraryFolder, LibraryKind } from "./types"

export interface TreeDrag {
  sourceKey: string | null
  handle: TreeDragHandle | null
  target: TreeDropTarget | null
  ghostRef: RefObject<HTMLDivElement | null>
  placeGhost: () => void
  press: (event: ReactPointerEvent, handle: TreeDragHandle) => void
  suppressClick: (key: string) => boolean
}

// The chip sits below and to the right so the row under the cursor stays readable.
export const CHIP_OFFSET = { x: -12, y: -8 }

// Read on each move so a scroll under a held pointer measures the right box.
function measureRows(surface: HTMLElement): MeasuredRow[] {
  return Array.from(surface.querySelectorAll<HTMLElement>("[data-tree-key]"), (element) => {
    const rect = element.getBoundingClientRect()
    const kind = element.dataset.rowKind
    return {
      key: element.dataset.treeKey ?? "",
      kind: kind === "folder" || kind === "child" ? kind : "note",
      id: element.dataset.rowId ?? "",
      depth: Number(element.dataset.rowDepth ?? 0),
      folderId: element.dataset.rowFolder || null,
      itemKind: (element.dataset.rowItemKind as LibraryKind | undefined) || undefined,
      box: { top: rect.top, left: rect.left, width: rect.width, height: rect.height },
    } satisfies MeasuredRow
  })
}

function sameBox(a: Box | undefined, b: Box | undefined): boolean {
  if (!a || !b) return a === b
  return a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height
}

function sameTarget(a: TreeDropTarget | null, b: TreeDropTarget | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.mode === b.mode &&
    a.parentId === b.parentId &&
    a.refId === b.refId &&
    sameBox(a.line, b.line) &&
    sameBox(a.highlight, b.highlight)
  )
}

export function useLibraryDrag<TPlan>({
  surfaceRef,
  scrollRef,
  folders,
  plan,
  onDrop,
  retarget,
  fullRows,
  trash = false,
}: {
  surfaceRef: RefObject<HTMLElement | null>
  scrollRef: RefObject<HTMLElement | null>
  folders: readonly LibraryFolder[]
  plan: (handle: TreeDragHandle, target: TreeDropTarget) => TPlan | null
  onDrop: (planned: TPlan) => void
  fullRows?: (surface: Box, sample: Box) => readonly MeasuredRow[]
  // Set where the foot of the sidebar can show the Trash zone.
  trash?: boolean
  retarget?: (target: TreeDropTarget, context: { rows: readonly MeasuredRow[]; surface: Box; source: TreeDragHandle }) => TreeDropTarget | null
}): TreeDrag {
  const overTrash = useRef(false)

  // Read fresh on every move because a refetch can replace the folders mid drag.
  const resolve = useCallback(
    (pointer: Point, source: TreeDragHandle): TreeDropTarget | null => {
      overTrash.current = trash && overZone("trash", pointer)
      if (overTrash.current) return { mode: "trash", parentId: null }
      const surface = surfaceRef.current
      if (!surface) return null
      const rect = surface.getBoundingClientRect()
      const rows = measureRows(surface)
      const box = { top: rect.top, left: rect.left, width: rect.width, height: rect.height }
      const target = resolveTreeDrop({
        pointer,
        rows,
        surface: box,
        source,
        folders,
        fullRows: fullRows && rows[0] ? () => fullRows(box, rows[0].box) : undefined,
      })
      return target && retarget ? retarget(target, { rows, surface: box, source }) : target
    },
    [surfaceRef, folders, retarget, fullRows, trash],
  )

  return usePointerDrag<TreeDragHandle, TreeDropTarget, TPlan>({
    getKey: (handle) => handle.key,
    ignorePressWithin: "button, input",
    ghost: { offset: CHIP_OFFSET },
    startThreshold: DRAG_START_THRESHOLD,
    commitDistance: COMMIT_DISTANCE,
    autoScroll: { container: () => (overTrash.current ? null : scrollRef.current) },
    sameTarget,
    resolve,
    plan,
    onDrop,
  })
}
