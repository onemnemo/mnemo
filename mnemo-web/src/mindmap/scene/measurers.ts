// Kept apart from measure.ts because that file must run without the DOM or KaTeX.

import { renderRuns } from "../canvas/render-runs"
import { fontEpoch } from "./fonts"
import { domMeasurers, type Measurers } from "./measure"

let cached: { epoch: number; measurers: Measurers } | null = null

export function sceneMeasurers(epoch = fontEpoch.current()): Measurers {
  if (cached?.epoch !== epoch) {
    cached = { epoch, measurers: domMeasurers(renderRuns) }
  }
  return cached.measurers
}
