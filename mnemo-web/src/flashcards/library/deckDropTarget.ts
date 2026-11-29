import type { TreeDropTarget, Box, MeasuredRow, TreeDragHandle } from "@/library/tree/geometry"
import { subtreeBox } from "@/library/tree/geometry"

// A deck dropped between rows files last in its folder. The folder is highlighted.
export function deckDropTarget(
  target: TreeDropTarget,
  { rows, surface, source }: { rows: readonly MeasuredRow[]; surface: Box; source: TreeDragHandle },
): TreeDropTarget | null {
  if (source.kind === "folder" || (target.mode !== "above" && target.mode !== "below")) return target
  if (target.parentId === null) return { mode: "root", parentId: null, highlight: surface }
  const index = rows.findIndex((row) => row.kind === "folder" && row.id === target.parentId)
  if (index < 0) return null
  return { mode: "into", parentId: target.parentId, highlight: subtreeBox(rows, index) }
}
