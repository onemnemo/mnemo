// Shared by React and the drag so the two cannot disagree.

import { centreStrokeFor } from "./edge-drawing"
import { anchorsFor, edgeShape, strokeToPathData, type ElementBox } from "./edge-paths"
import type { Point, Scene, SceneEdge } from "../model/scene"

export interface HighlightGeometry {
  readonly path: string
  readonly start: Point
  readonly end: Point
}

export type BoxLookup = (id: string) => ElementBox | undefined

export function highlightGeometry(edge: SceneEdge, boxOf: BoxLookup): HighlightGeometry | null {
  const from = boxOf(edge.fromId)
  const to = boxOf(edge.toId)
  if (!from || !to) {
    return null
  }

  const anchors = anchorsFor(from, to)
  // A ribbon or a fully covered line falls back to its untrimmed centre.
  const drawn = centreStrokeFor(edge, anchors)
  const traced = drawn && drawn.kind !== "ribbon" ? drawn : edgeShape(edge.routing ?? "curve", anchors).stroke
  return {
    path: strokeToPathData(traced),
    start: { x: anchors.sx, y: anchors.sy },
    end: { x: anchors.tx, y: anchors.ty },
  }
}

// Takes boxOf since a dragged element's live position is not yet in the scene.
export function createSelectionRepainter(
  scene: Scene,
  boxOf: BoxLookup,
): (root: SVGGElement | null) => void {
  const byId = new Map(scene.edges.map((edge) => [edge.id, edge]))

  return (root) => {
    if (!root) {
      return
    }
    for (const group of root.querySelectorAll<SVGGElement>("[data-mm-selected-edge]")) {
      const edge = byId.get(group.dataset.mmSelectedEdge ?? "")
      const drawn = edge ? highlightGeometry(edge, boxOf) : null
      if (!drawn) {
        continue
      }
      group.querySelector("path")?.setAttribute("d", drawn.path)
      const [start, end] = group.querySelectorAll("circle")
      start?.setAttribute("cx", String(drawn.start.x))
      start?.setAttribute("cy", String(drawn.start.y))
      end?.setAttribute("cx", String(drawn.end.x))
      end?.setAttribute("cy", String(drawn.end.y))
    }
  }
}
