import { Z_LAYERS } from "@/lib/z-layers"

import type { useEdgeReveal } from "./useEdgeReveal"

/** The 14px strip down the left edge, below the titlebar so drag and the window buttons stay clear. */
export function EdgeStrip({ stripProps }: { stripProps: ReturnType<typeof useEdgeReveal>["stripProps"] }) {
  return (
    <div
      aria-hidden
      data-testid="edge-strip"
      className="absolute bottom-0 left-0 w-3.5"
      style={{ top: "var(--topbar-h)", zIndex: Z_LAYERS.sidebarStrip }}
      {...stripProps}
    />
  )
}
