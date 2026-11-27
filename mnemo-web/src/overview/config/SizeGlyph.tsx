import type { WidgetSizeDto } from "@/api/types"
import { cn } from "@/lib/utils"

/** The size picker draws every size on one 4 by 2 grid, so the widest and tallest read against each other. */
const GLYPH_COLUMNS = 4
const GLYPH_ROWS = 2

export function SizeGlyph({ size }: { size: WidgetSizeDto }) {
  return (
    <span aria-hidden className="grid grid-cols-[repeat(4,9px)] grid-rows-[repeat(2,9px)] gap-0.5">
      {Array.from({ length: GLYPH_COLUMNS * GLYPH_ROWS }, (_, index) => (
        <i
          key={index}
          className={cn(
            "rounded-[2px]",
            index % GLYPH_COLUMNS < size.columns && Math.floor(index / GLYPH_COLUMNS) < size.rows
              ? "bg-ink-2 group-aria-checked/size:bg-ink"
              : "bg-frame-active",
          )}
        />
      ))}
    </span>
  )
}
