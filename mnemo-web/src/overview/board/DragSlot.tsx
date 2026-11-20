import type { WidgetPlacement } from "../layout/engine"
import { GAP, ROW_HEIGHT } from "../layout/metrics"

/** The quiet accent outline of the cell the held tile will land in. */
export function DragSlot({ placement }: { placement: WidgetPlacement }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute rounded-xl shadow-[inset_0_0_0_1.5px_color-mix(in_oklab,var(--accent)_55%,transparent)] transition-[left,top,width,height] ease-out"
      style={{
        left: `calc(var(--overview-cell) * ${placement.column} + ${placement.column * GAP}px)`,
        width: `calc(var(--overview-cell) * ${placement.columnSpan} + ${(placement.columnSpan - 1) * GAP}px)`,
        top: placement.row * (ROW_HEIGHT + GAP),
        height: placement.rowSpan * ROW_HEIGHT + (placement.rowSpan - 1) * GAP,
        transitionDuration: "var(--duration-normal)",
      }}
    />
  )
}
