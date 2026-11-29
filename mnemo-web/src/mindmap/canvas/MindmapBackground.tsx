import { forwardRef } from "react"

import type { CanvasBackground } from "../model/scene"

export const MindmapBackground = forwardRef<HTMLDivElement, { background: CanvasBackground }>(
  function MindmapBackground({ background }, ref) {
    return (
      <div
        ref={ref}
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={background === "plain" ? undefined : PATTERNS[background]}
      />
    )
  },
)

const PATTERNS: Record<Exclude<CanvasBackground, "plain">, React.CSSProperties> = {
  dots: {
    backgroundImage: "radial-gradient(circle at 1px 1px, var(--line) 1px, transparent 0)",
  },
  grid: {
    backgroundImage:
      "linear-gradient(to right, var(--line-soft) 1px, transparent 1px), linear-gradient(to bottom, var(--line-soft) 1px, transparent 1px)",
  },
}
