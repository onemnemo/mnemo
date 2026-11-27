import type { WidgetPlacement } from "../layout/engine"
import { placementStyle } from "../layout/metrics"

/** The quiet accent outline of the cell the held tile will land in. */
export function DragSlot({ placement }: { placement: WidgetPlacement }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute rounded-xl shadow-[inset_0_0_0_1.5px_color-mix(in_oklab,var(--accent)_55%,transparent)] transition-[left,top,width,height] duration-[var(--duration-normal)] ease-out"
      style={placementStyle(placement)}
    />
  )
}
