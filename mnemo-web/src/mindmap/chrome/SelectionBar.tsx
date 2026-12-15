import type { ReactNode } from "react"

import type { CanvasRuntime } from "../canvas/runtime"
import { LINK_COLOR } from "../canvas/edge-style"
import type { SceneIndex } from "../canvas/scene-index"
import type { Selection } from "../interaction/selection"
import type { EdgeStyle, ElementStyle } from "../model/document"
import type { Point, Scene, SceneEdge } from "../model/scene"
import type { NodeKind } from "../scene/content"
import { AlignBar, type AlignControl } from "./AlignBar"
import { boxesAnchor, edgeAnchor } from "./anchor"
import { EdgeBar } from "./EdgeBar"
import { LineBar, type LinePatch } from "./LineBar"
import type { ColorControl } from "./color-control"
import { NodeBar, type NodeActions } from "./NodeBar"
import { SyncConflictStrip, type SyncConflictChoice } from "./SyncConflictStrip"
import { useBarAnchor, type Held } from "./useBarAnchor"

export interface SelectionBarProps {
  scene: Scene
  selection: Selection
  runtime: Held<CanvasRuntime>
  pane: Held<HTMLElement>
  onEdgeStyle: (patch: EdgeStyle, deep: boolean) => void
  onNodeStyle: (patch: ElementStyle) => void
  onLineStyle: (patch: LinePatch) => void
  onEdgeLabel: (edgeId: string) => void
  edgeInherits: (edgeId: string) => boolean
  color: ColorControl | null
  align: AlignControl | null
  onKind: ((kind: NodeKind) => void) | null
  actions: NodeActions
  /** Settles the two versions sync kept of one element's text. */
  onSyncConflict: (id: string, choice: SyncConflictChoice) => void
}

export function MindmapSelectionBar({
  scene,
  selection,
  runtime,
  pane,
  onEdgeStyle,
  onNodeStyle,
  onLineStyle,
  onEdgeLabel,
  edgeInherits,
  color,
  align,
  onKind,
  actions,
  onSyncConflict,
}: SelectionBarProps) {
  if (selection.edges.size > 0 && selection.elements.size > 0) {
    return null
  }

  if (selection.primary?.kind === "edge") {
    const edge = scene.edges.find((candidate) => candidate.id === selection.primary?.id)
    if (!edge) {
      return null
    }
    const inherited = [...selection.edges].every(edgeInherits)
    const branch =
      edge.kind === "hierarchy"
        ? scene.elements.find((element) => element.id === edge.toId)?.branchColor
        : LINK_COLOR
    return (
      <Anchored runtime={runtime} pane={pane} locate={locateEdge(edge)}>
        <EdgeBar
          edge={edge}
          count={selection.edges.size}
          onStyle={onEdgeStyle}
          onLabel={() => onEdgeLabel(edge.id)}
          inherit={{ inherited, color: inherited ? edge.color : branch }}
          selectionKey={[...selection.edges].sort().join(" ")}
        />
      </Anchored>
    )
  }

  const ids = [...selection.elements]
  const elements = ids.map((id) => scene.elements.find((candidate) => candidate.id === id))
  const primary = elements.find((element) => element?.id === selection.primary?.id)
  if (!primary) {
    return null
  }

  // One element whose text two devices changed at once gets the two versions on top of its bar.
  const strip =
    ids.length === 1 && primary.syncConflict !== undefined ? (
      <SyncConflictStrip other={primary.syncConflict} onChoose={(choice) => onSyncConflict(primary.id, choice)} />
    ) : null

  if (elements.every((element) => element?.line)) {
    return (
      <Anchored runtime={runtime} pane={pane} locate={locateElements(ids)}>
        {strip}
        <LineBar element={primary} count={ids.length} onStyle={onLineStyle} color={color} />
      </Anchored>
    )
  }

  if (align) {
    return (
      <Anchored runtime={runtime} pane={pane} locate={locateElements(ids)}>
        <AlignBar align={align} />
      </Anchored>
    )
  }

  if (elements.some((element) => element?.kind !== "node")) {
    return strip ? (
      <Anchored runtime={runtime} pane={pane} locate={locateElements(ids)}>
        {strip}
      </Anchored>
    ) : null
  }

  return (
    <Anchored runtime={runtime} pane={pane} locate={locateElements(ids)}>
      {strip}
      <NodeBar
        element={primary}
        count={ids.length}
        onStyle={onNodeStyle}
        color={color}
        onKind={onKind}
        actions={actions}
        selectionKey={[...ids].sort().join(" ")}
      />
    </Anchored>
  )
}

function Anchored({
  runtime,
  pane,
  locate,
  children,
}: {
  runtime: Held<CanvasRuntime>
  pane: Held<HTMLElement>
  locate: (index: SceneIndex) => Point | null
  children: ReactNode
}) {
  const bar = useBarAnchor(runtime, pane, locate)
  return (
    <div
      ref={bar}
      className="pointer-events-none absolute z-40 flex origin-bottom -translate-x-1/2 -translate-y-full flex-col items-center"
      style={{ left: 0, top: 0, visibility: "hidden" }}
    >
      {children}
    </div>
  )
}

function locateEdge(edge: SceneEdge): (index: SceneIndex) => Point | null {
  return (index) => {
    const from = index.boxOf(edge.fromId)
    const to = index.boxOf(edge.toId)
    return from && to ? edgeAnchor(edge.routing ?? "curve", from, to) : null
  }
}

function locateElements(ids: readonly string[]): (index: SceneIndex) => Point | null {
  return (index) => {
    const boxes = []
    for (const id of ids) {
      const box = index.drawnBoxOf(id)
      if (box) {
        boxes.push(box)
      }
    }
    return boxesAnchor(boxes)
  }
}
