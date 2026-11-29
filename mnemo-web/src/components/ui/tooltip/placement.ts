export type TooltipSide = "top" | "bottom" | "left" | "right"

export interface Size {
  readonly width: number
  readonly height: number
}

export interface Rect extends Size {
  readonly x: number
  readonly y: number
}

export interface PlaceOptions {
  readonly offset: number
  readonly padding: number
}

export interface Placement {
  readonly x: number
  readonly y: number
  readonly side: TooltipSide
}

const OPPOSITE: Readonly<Record<TooltipSide, TooltipSide>> = {
  top: "bottom",
  bottom: "top",
  left: "right",
  right: "left",
}

function isVertical(side: TooltipSide): boolean {
  return side === "top" || side === "bottom"
}

function mainAxis(anchor: Rect, tip: Size, side: TooltipSide, offset: number): number {
  switch (side) {
    case "top":
      return anchor.y - tip.height - offset
    case "bottom":
      return anchor.y + anchor.height + offset
    case "left":
      return anchor.x - tip.width - offset
    case "right":
      return anchor.x + anchor.width + offset
  }
}

function fits(anchor: Rect, tip: Size, viewport: Size, side: TooltipSide, options: PlaceOptions): boolean {
  const start = mainAxis(anchor, tip, side, options.offset)
  const extent = isVertical(side) ? tip.height : tip.width
  const limit = isVertical(side) ? viewport.height : viewport.width
  return start >= options.padding && start + extent <= limit - options.padding
}

function clamp(value: number, min: number, max: number): number {
  // Max applies first so a viewport too small for the tooltip uses the low edge.
  return Math.max(min, Math.min(value, max))
}

// Staying on screen takes priority over the requested side and both take priority over clearing the anchor.
export function placeTooltip(
  anchor: Rect,
  tip: Size,
  viewport: Size,
  side: TooltipSide,
  options: PlaceOptions,
): Placement {
  const flipped = OPPOSITE[side]
  const chosen = fits(anchor, tip, viewport, side, options) || !fits(anchor, tip, viewport, flipped, options)
    ? side
    : flipped

  const main = mainAxis(anchor, tip, chosen, options.offset)
  const { padding } = options

  if (isVertical(chosen)) {
    const centred = anchor.x + anchor.width / 2 - tip.width / 2
    return {
      x: clamp(centred, padding, viewport.width - tip.width - padding),
      y: clamp(main, padding, viewport.height - tip.height - padding),
      side: chosen,
    }
  }

  const centred = anchor.y + anchor.height / 2 - tip.height / 2
  return {
    x: clamp(main, padding, viewport.width - tip.width - padding),
    y: clamp(centred, padding, viewport.height - tip.height - padding),
    side: chosen,
  }
}
