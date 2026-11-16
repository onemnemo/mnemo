import type { TreeDropTarget, Box, MeasuredRow } from "@/library/tree/geometry"
import { subtreeBox } from "@/library/tree/geometry"
import type { LibraryDragHandle } from "@/library/plan"

/** A deck dropped between two rows files last in that folder, so the page lights the folder instead of a line. */
export function deckDropTarget(
  target: TreeDropTarget,
  { rows, surface, source }: { rows: readonly MeasuredRow[]; surface: Box; source: LibraryDragHandle },
): TreeDropTarget | null {
  if (source.kind === "folder" || (target.mode !== "above" && target.mode !== "below")) return target
  if (target.parentId === null) return { mode: "root", parentId: null, highlight: surface }
  const index = rows.findIndex((row) => row.kind === "folder" && row.id === target.parentId)
  if (index < 0) return null
  return { mode: "into", parentId: target.parentId, highlight: subtreeBox(rows, index) }
}
