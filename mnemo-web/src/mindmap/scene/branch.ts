
import { cssColor, paletteSlotOf } from "./tokens"
import type { SceneElement } from "../model/scene"

export interface Accented {
  readonly stroke?: string
  readonly branchColor?: string
}

export interface Marked extends Accented {
  readonly fill?: string
}

const PAPER: ReadonlySet<string | undefined> = new Set(
  ["surface", "surfaceAlt", "stroke"].map((token) => cssColor(token)),
)

const MUTED = "var(--ink-3)"

// The branch hue is not read first because a node's own stroke must win over it.
export function accentOf(element: Accented): string | undefined {
  return element.stroke ?? element.branchColor
}

// A chosen fill is used instead of the stroke because branch hues are set on the stroke.
export function markColor(element: Marked): string {
  for (const color of [element.fill, accentOf(element)]) {
    if (color !== undefined && !PAPER.has(color)) {
      return color
    }
  }

  return MUTED
}

export function branchSwatchOf(element: SceneElement): number | null {
  return paletteSlotOf(accentOf(element))
}
