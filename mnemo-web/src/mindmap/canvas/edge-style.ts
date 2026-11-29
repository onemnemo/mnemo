import type { SceneEdge } from '../model/scene'

// Labels stay DOM in every mode because canvas text rasterises differently.
export type EdgeMode = 'svg' | 'canvas' | 'off'

const HIERARCHY_COLOR = '#4a5162'
export const HIERARCHY_WIDTH = 1.25
export const LINK_COLOR = '#7b869c'
export const LINK_WIDTH = 1.5

// Shared instances let a renderer compare dashes by identity.
const DASHED: number[] = [6, 4]
const DOTTED: number[] = [1, 4]

const DASH_BY_STYLE: Record<string, number[] | null> = {
  solid: null,
  dashed: DASHED,
  dotted: DOTTED,
  // Double is two continuous strokes built as geometry. It has no dash.
  double: null,
}

export interface EdgeStrokeStyle {
  readonly color: string
  readonly width: number
  readonly dash: number[] | null
}

const HIERARCHY_STYLE: EdgeStrokeStyle = {
  color: HIERARCHY_COLOR,
  width: HIERARCHY_WIDTH,
  dash: null,
}

export function strokeStyleFor(edge: SceneEdge): EdgeStrokeStyle {
  const hierarchy = edge.kind === 'hierarchy'
  const color = edge.color ?? (hierarchy ? HIERARCHY_COLOR : LINK_COLOR)
  const width = edge.thickness ?? (hierarchy ? HIERARCHY_WIDTH : LINK_WIDTH)
  const dash = DASH_BY_STYLE[edge.lineStyle ?? 'solid'] ?? null

  // A branch colour must not fall back to the shared default grey.
  if (hierarchy && color === HIERARCHY_COLOR && width === HIERARCHY_WIDTH && dash === null) {
    return HIERARCHY_STYLE
  }

  return { color, width, dash }
}

/** The same dash as an SVG `stroke-dasharray`, undefined when the line is continuous. */
export function dashAttribute(dash: number[] | null): string | undefined {
  return dash ? dash.join(' ') : undefined
}
