import { cloneElement, isValidElement, type ReactElement } from "react"

import type { TooltipSide } from "./placement"

// Use this when the hint needs a shortcut or a side other than above.

export interface TooltipProps {
  label: string
  chord?: string | null
  detail?: string
  side?: TooltipSide
  children: ReactElement
}

export function Tooltip({ label, chord, detail, side, children }: TooltipProps) {
  if (!label || !isValidElement<Record<string, unknown>>(children)) return children

  const props = children.props
  const patch: Record<string, unknown> = {
    "data-tooltip": label,
    // Otherwise the OS draws its own over ours a moment later.
    title: undefined,
  }
  // Removing title also removes the accessible name so the title is copied to aria-label.
  if (typeof props.title === "string" && props["aria-label"] == null) {
    patch["aria-label"] = props.title
  }
  if (chord) patch["data-tooltip-chord"] = chord
  if (detail) patch["data-tooltip-detail"] = detail
  if (side) patch["data-tooltip-side"] = side

  return cloneElement(children, patch)
}
