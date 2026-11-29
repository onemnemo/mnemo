import type { WidgetSizeDto } from "@/api/types"

// Uses U+00D7 and never an ASCII x.
export function sizeLabel(size: WidgetSizeDto): string {
  return `${size.columns}×${size.rows}`
}
