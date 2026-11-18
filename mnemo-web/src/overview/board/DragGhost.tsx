import type { WidgetInstanceDto } from "@/api/types"

import type { WidgetPlacement } from "../layout/engine"
import { GAP, ROW_HEIGHT } from "../layout/metrics"
import { TileContent } from "../tile/TileContent"

/**
 * The cell a dragged tile would land in, drawn as a faded copy of that tile inside an accent ring.
 *
 * There is only ever one of these, and only while something is in the air. A grid pre-filled with
 * dashed placeholders is graph paper: it makes an empty board look broken rather than empty, and
 * it makes a busy one unreadable. The tile itself is the thing that follows the pointer; this is
 * only the answer to "where does it go".
 *
 * Positioned off the same `--overview-cell` expression the tiles use, so the ghost cannot land a
 * fraction of a pixel away from the tile it stands in for.
 */
export function DragGhost({
  placement,
  instance,
  renderColumns,
}: {
  placement: WidgetPlacement
  instance: WidgetInstanceDto
  renderColumns: number
}) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute overflow-hidden rounded-xl transition-[left,top,width,height] ease-out"
      style={{
        left: `calc(var(--overview-cell) * ${placement.column} + ${placement.column * GAP}px)`,
        width: `calc(var(--overview-cell) * ${placement.columnSpan} + ${(placement.columnSpan - 1) * GAP}px)`,
        top: placement.row * (ROW_HEIGHT + GAP),
        height: placement.rowSpan * ROW_HEIGHT + (placement.rowSpan - 1) * GAP,
        transitionDuration: "var(--duration-fast)",
      }}
    >
      <div className="h-full w-full bg-frame opacity-35" inert>
        <TileContent instance={instance} renderColumns={renderColumns} />
      </div>
      <span className="absolute inset-0 rounded-xl shadow-[inset_0_0_0_2px_var(--accent)]" />
    </div>
  )
}
