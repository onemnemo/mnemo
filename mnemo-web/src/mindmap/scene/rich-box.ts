// Measuring and drawing share this class and style so the text wraps at the same points.

import type { Font } from "./measure"

export const RICH_BOX_CLASS = "mm-label mm-rich inline-marks"

export interface RichBoxMetrics {
  readonly font: Font
  readonly lineHeight: number
}

export function richBoxStyle({ font, lineHeight }: RichBoxMetrics): Record<string, string> {
  return {
    boxSizing: "content-box",
    maxWidth: `${font.maxWidth}px`,
    whiteSpace: "pre-wrap",
    // A word wider than the ceiling breaks inside itself so it stays in its box.
    overflowWrap: "anywhere",
    fontSize: `${font.size}px`,
    fontWeight: String(font.weight),
    lineHeight: `${lineHeight}px`,
    letterSpacing: font.letterSpacing,
  }
}
