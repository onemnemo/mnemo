// The inactive layer is unmounted rather than hidden because merely existing costs a frame.

import { LABEL_ZOOM_THRESHOLD } from './lod'
import type { EdgeMode } from './edge-style'

export type EdgeStrategy = EdgeMode | 'hybrid'

export const HYBRID_ENTER_OVERVIEW_ZOOM = LABEL_ZOOM_THRESHOLD

// Left at a higher zoom than it is entered at so a camera on the threshold does not flicker.
export const HYBRID_LEAVE_OVERVIEW_ZOOM = 0.17

export interface EdgeStrategySelector {
  update(zoom: number): EdgeMode | null
  current(): EdgeMode
}

// WebKit blurs nodes over an accelerated canvas as the camera zooms.
export function strategyForEngine(engine: string | undefined): EdgeStrategy {
  return engine === 'webkit' ? 'svg' : 'hybrid'
}

export function initialMode(strategy: EdgeStrategy, zoom: number): EdgeMode {
  return strategy === 'hybrid' ? initialHybridMode(zoom) : strategy
}

export function initialHybridMode(zoom: number): EdgeMode {
  return zoom < HYBRID_ENTER_OVERVIEW_ZOOM ? 'svg' : 'canvas'
}

export function createEdgeStrategySelector(
  strategy: EdgeStrategy,
  initialZoom: number,
): EdgeStrategySelector {
  if (strategy !== 'hybrid') {
    return { update: () => null, current: () => strategy }
  }

  let mode = initialHybridMode(initialZoom)

  return {
    update(zoom) {
      const next: EdgeMode =
        mode === 'canvas'
          ? zoom < HYBRID_ENTER_OVERVIEW_ZOOM
            ? 'svg'
            : 'canvas'
          : zoom >= HYBRID_LEAVE_OVERVIEW_ZOOM
            ? 'canvas'
            : 'svg'
      if (next === mode) return null
      mode = next
      return next
    },
    current: () => mode,
  }
}
