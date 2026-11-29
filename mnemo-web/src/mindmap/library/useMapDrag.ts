import { useCallback } from "react"

import { useT } from "@/i18n/useT"
import { COMMIT_DISTANCE, DRAG_START_THRESHOLD, usePointerDrag, type Point } from "@/lib/dnd/usePointerDrag"
import { useApplyLibraryMove, useLibraryData, type LibraryMovePlan } from "@/library/api"
import { planLibraryMove } from "@/library/plan"
import type { Box, TreeDragHandle, TreeDropTarget } from "@/library/tree/geometry"
import type { TreeDrag } from "@/library/useLibraryDrag"
import { toast } from "@/stores/toast"

export const DROP_ATTRIBUTE = "data-drop-folder"
export const NO_DRAG_ATTRIBUTE = "data-no-drag"

export function mapHandle(id: string, label: string): TreeDragHandle {
  return { key: `map:${id}`, kind: "note", itemKind: "map", id, label }
}

export function folderHandle(id: string, label: string): TreeDragHandle {
  return { key: `folder:${id}`, kind: "folder", id, label }
}

function boxOf(element: Element): Box {
  const rect = element.getBoundingClientRect()
  return { top: rect.top, left: rect.left, width: rect.width, height: rect.height }
}

function sameTarget(a: TreeDropTarget | null, b: TreeDropTarget | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  const x = a.highlight
  const y = b.highlight
  return (
    a.mode === b.mode &&
    a.parentId === b.parentId &&
    x?.top === y?.top &&
    x?.left === y?.left &&
    x?.width === y?.width &&
    x?.height === y?.height
  )
}

function resolve(pointer: Point): TreeDropTarget | null {
  for (const hit of document.elementsFromPoint(pointer.x, pointer.y)) {
    const element = hit.closest(`[${DROP_ATTRIBUTE}]`)
    if (!element) continue
    const box = boxOf(element)
    const folderId = element.getAttribute(DROP_ATTRIBUTE) || null
    return folderId === null
      ? { mode: "root", parentId: null, highlight: box }
      : { mode: "into", parentId: folderId, highlight: box }
  }
  return null
}

export function useMapDrag(): TreeDrag {
  const t = useT()
  const { folders, items } = useLibraryData()
  const move = useApplyLibraryMove()

  const plan = useCallback(
    (handle: TreeDragHandle, target: TreeDropTarget): LibraryMovePlan | null => {
      if (move.isPending) return null
      if (handle.kind === "folder") {
        const dragged = folders.find((candidate) => candidate.id === handle.id)
        if (dragged && dragged.parentId === target.parentId) return null
      }
      const planned = planLibraryMove(handle, target, { folders, items })
      return planned.folderWrites.length === 0 && planned.itemMoves.length === 0 ? null : planned
    },
    [move.isPending, folders, items],
  )

  const drag = usePointerDrag<TreeDragHandle, TreeDropTarget, LibraryMovePlan>({
    getKey: (handle) => handle.key,
    ignorePressWithin: `[${NO_DRAG_ATTRIBUTE}]`,
    ghost: { offset: { x: 20, y: 14 }, tiltDeg: -1.5 },
    startThreshold: DRAG_START_THRESHOLD,
    commitDistance: COMMIT_DISTANCE,
    sameTarget,
    resolve,
    plan,
    onDrop: (planned) =>
      move.mutate(planned, {
        onError: () => toast.warning(t("Library", "MoveErrorTitle"), { description: t("Library", "MoveErrorMessage") }),
      }),
  })

  return drag
}
