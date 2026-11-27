import type { TreeRow } from "@/library/tree-model"
import { treeKeyOf } from "@/library/tree-model"
import type { Box, MeasuredRow } from "./geometry"

export interface RowPosition {
  pos: number
  size: number
}

/** Each row's place among its siblings, from the depths of the whole list. */
export function rowPositions(depths: readonly number[]): RowPosition[] {
  const groups: number[][] = []
  const placed = depths.map((depth) => {
    groups.length = Math.min(groups.length, depth + 1)
    while (groups.length <= depth) groups.push([])
    return { group: groups[depth], pos: groups[depth].push(0) }
  })
  return placed.map(({ group, pos }) => ({ pos, size: group.length }))
}

/** Every row as the drop geometry measures it, laid out on the fixed stride from the list's top. */
export function modelMeasuredRows(rows: readonly TreeRow[], surface: Box, sample: Box, stride: number): MeasuredRow[] {
  return rows.map((row, index) => ({
    key: treeKeyOf(row),
    kind: row.kind === "folder" ? "folder" : row.item.parentNoteId ? "child" : "note",
    id: row.id,
    depth: row.depth,
    folderId: row.kind === "folder" ? row.id : row.item.folderId,
    itemKind: row.kind === "folder" ? undefined : row.item.kind,
    box: { top: surface.top + index * stride, left: sample.left, width: sample.width, height: stride - 1 },
  }))
}
