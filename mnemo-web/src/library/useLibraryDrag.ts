import { useCallback } from "react"
import type { PointerEvent as ReactPointerEvent, RefObject } from "react"

import { usePointerDrag, DRAG_START_THRESHOLD, COMMIT_DISTANCE } from "@/lib/dnd/usePointerDrag"
import type { Point } from "@/lib/dnd/usePointerDrag"
import { resolveTreeDrop, type Box, type MeasuredRow, type TreeDropTarget } from "./tree/geometry"

import type { LibraryDragHandle } from "./plan"
import type { LibraryFolder, LibraryKind } from "./types"

export interface TreeDrag {
  sourceKey: string | null
  handle: LibraryDragHandle | null
  target: TreeDropTarget | null
  ghostRef: RefObject<HTMLDivElement | null>
  placeGhost: () => void
  press: (event: ReactPointerEvent, handle: LibraryDragHandle) => void
  suppressClick: (key: string) => boolean
}

const GHOST_OFFSET_X = 20
const GHOST_OFFSET_Y = 14
const GHOST_TILT_DEG = -1.5

/** Row rectangles, read fresh on each move so a scroll under a held pointer stays honest. */
function measureRows(surface: HTMLElement): MeasuredRow[] {
  return Array.from(surface.querySelectorAll<HTMLElement>("[data-row-key]"), (element) => {
    const rect = element.getBoundingClientRect()
    const kind = element.dataset.rowKind
    return {
      key: element.dataset.rowKey ?? "",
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

/** The drag surface of the shared tree: what to measure and where a drop may land. */
export function useLibraryDrag<TPlan>({
  surfaceRef,
  scrollRef,
  folders,
  plan,
  onDrop,
  retarget,
  fullRows,
}: {
  surfaceRef: RefObject<HTMLElement | null>
  scrollRef: RefObject<HTMLElement | null>
  folders: readonly LibraryFolder[]
  plan: (handle: LibraryDragHandle, target: TreeDropTarget) => TPlan | null
  onDrop: (planned: TPlan) => void
  /** Every row of a list that draws only some, given the surface and one drawn row's box. */
  fullRows?: (surface: Box, sample: Box) => readonly MeasuredRow[]
  /** Reshapes the geometric target before it is drawn or planned. */
  retarget?: (target: TreeDropTarget, context: { rows: readonly MeasuredRow[]; surface: Box; source: LibraryDragHandle }) => TreeDropTarget | null
}): TreeDrag {
  // Read fresh on every move: a refetch can replace the folders mid drag.
  const resolve = useCallback(
    (pointer: Point, source: LibraryDragHandle): TreeDropTarget | null => {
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
    [surfaceRef, folders, retarget, fullRows],
  )

  const drag = usePointerDrag<LibraryDragHandle, TreeDropTarget, TPlan>({
    getKey: (handle) => handle.key,
    ignorePressWithin: "button, input",
    ghost: { offset: { x: GHOST_OFFSET_X, y: GHOST_OFFSET_Y }, tiltDeg: GHOST_TILT_DEG },
    startThreshold: DRAG_START_THRESHOLD,
    commitDistance: COMMIT_DISTANCE,
    autoScroll: { container: () => scrollRef.current },
    sameTarget,
    resolve,
    plan,
    onDrop,
  })

  return {
    sourceKey: drag.sourceKey,
    handle: drag.handle,
    target: drag.target,
    ghostRef: drag.ghostRef,
    placeGhost: drag.placeGhost,
    press: drag.press,
    suppressClick: drag.suppressClick,
  }
}
