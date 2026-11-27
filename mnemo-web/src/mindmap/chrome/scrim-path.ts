export interface PaneBox {
  x: number
  y: number
  width: number
  height: number
}

const RADIUS = 10

/** The dimming fill shared by every scrim over the canvas. */
export const SCRIM_FILL = "color-mix(in srgb, var(--canvas) 60%, transparent)"

/** A far-off rectangle standing for the whole pane, so the path needs no size of its own; the SVG clips it. */
const EVERYWHERE = "M-100000 -100000 H100000 V100000 H-100000 Z"

function roundRect({ x, y, width, height }: PaneBox, pad: number): string {
  const left = x - pad
  const top = y - pad
  const w = width + pad * 2
  const h = height + pad * 2
  const r = Math.min(RADIUS, w / 2, h / 2)
  return [
    `M${left + r} ${top}`,
    `H${left + w - r}`,
    `A${r} ${r} 0 0 1 ${left + w} ${top + r}`,
    `V${top + h - r}`,
    `A${r} ${r} 0 0 1 ${left + w - r} ${top + h}`,
    `H${left + r}`,
    `A${r} ${r} 0 0 1 ${left} ${top + h - r}`,
    `V${top + r}`,
    `A${r} ${r} 0 0 1 ${left + r} ${top}`,
    "Z",
  ].join(" ")
}

/** An even-odd path covering the whole pane with a rounded hole around each box, padded by `pad`. */
export function scrimPath(cutouts: readonly PaneBox[], pad: number): string {
  return [EVERYWHERE, ...cutouts.map((box) => roundRect(box, pad))].join(" ")
}
