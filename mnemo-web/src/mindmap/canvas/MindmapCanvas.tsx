import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react"

import { cn } from "@/lib/utils"

import "./mindmap-image.css"
import "./mindmap-lod.css"
import "./mindmap-motion.css"
import "./mindmap-shape.css"

import type { ElementBox } from "./edge-paths"
import { initialMode, strategyForEngine } from "./edge-strategy"
import type { EdgeMode } from "./edge-style"
import { MindmapBackground } from "./MindmapBackground"
import { MindmapEdgeLabels, MindmapEdgeLayer } from "./MindmapEdgeLayer"
import { createSelectionRepainter } from "./edge-highlight"
import { MindmapSelectionLayer } from "./MindmapSelectionLayer"
import { MindmapNode } from "./MindmapNode"
import { createCanvasRuntime, type CanvasRuntime } from "./runtime"
import type { FieldResult } from "../edit/label-commit"
import { installInteraction, type MovedElement, type NodeChrome } from "../interaction/controller"
import type { ResizeBox } from "../interaction/resize"
import type { ShapeType } from "../model/document"
import type { AbsoluteLine } from "../scene/line-geometry"
import { EMPTY_SELECTION, isEmpty, type Selection } from "../interaction/selection"
import { cursorFor, type MindmapTool, type SelectMode } from "../interaction/tool"
import type { Point, Scene, Viewport } from "../model/scene"

const NO_SUBTREE: readonly string[] = []

export interface MindmapCanvasProps {
  scene: Scene
  // A plain ref object because the runtime is recreated with each scene.
  runtimeRef?: RefObject<CanvasRuntime | null>
  selection?: Selection
  onSelection?: (next: Selection) => void
  onCommitMove?: (moves: readonly MovedElement[]) => void
  onCommitResize?: (id: string, box: ResizeBox) => void
  onActivate?: (id: string) => void
  onActivateEdge?: (id: string) => void
  editingId?: string | null
  onEditEnd?: (id: string, result: FieldResult) => void | Promise<unknown>
  editingEdgeId?: string | null
  onEdgeLabelEnd?: (id: string, text: string | null) => void | Promise<unknown>
  subtreeOf?: (id: string) => readonly string[]
  tool?: MindmapTool
  onPlant?: (tool: MindmapTool, at: Point) => void
  onGroup?: (ids: readonly string[]) => void
  onConnect?: (fromId: string, toId: string, link: boolean) => void
  onChrome?: (id: string, part: NodeChrome) => void
  armedShape?: ShapeType
  selectMode?: SelectMode
  onCommitRotate?: (id: string, degrees: number) => void
  onCommitLine?: (id: string, line: AbsoluteLine) => void
  onDraw?: (shape: ShapeType, line: AbsoluteLine) => void
  onCamera?: (viewport: Viewport) => void
  onCameraSettled?: (viewport: Viewport) => void
  onFitClamped?: () => void
  readOnly?: boolean
  className?: string
}

export function MindmapCanvas({
  scene,
  runtimeRef,
  selection = EMPTY_SELECTION,
  onSelection,
  onCommitMove,
  onCommitResize,
  onActivate,
  onActivateEdge,
  editingId,
  onEditEnd,
  editingEdgeId,
  onEdgeLabelEnd,
  subtreeOf,
  tool = "select",
  onPlant,
  onGroup,
  onConnect,
  onChrome,
  armedShape = "rectangle",
  selectMode = "box",
  onCommitRotate,
  onCommitLine,
  onDraw,
  onCamera,
  onCameraSettled,
  onFitClamped,
  readOnly = false,
  className,
}: MindmapCanvasProps) {
  const pane = useRef<HTMLDivElement>(null)
  const world = useRef<HTMLDivElement>(null)
  const edgeCamera = useRef<SVGGElement | null>(null)
  const edgeCanvas = useRef<HTMLCanvasElement | null>(null)
  const overlayCamera = useRef<SVGGElement | null>(null)
  const background = useRef<HTMLDivElement>(null)
  const runtime = useRef<CanvasRuntime | null>(null)
  // Without the overlay redraw a selected edge's highlight is left behind.
  const repaint = useRef<((movedEdgeIds?: readonly string[]) => void) | null>(null)
  // Kept so an edit does not refit the map.
  const camera = useRef<{ id: string; viewport: Viewport } | null>(null)

  // Read at press time since the controller is installed once per scene.
  const live = useRef({
    selection,
    onSelection,
    onCommitMove,
    onCommitResize,
    onActivate,
    onActivateEdge,
    subtreeOf,
    tool,
    onPlant,
    onGroup,
    onConnect,
    onChrome,
    armedShape,
    selectMode,
    onCommitRotate,
    onCommitLine,
    onDraw,
    onCamera,
    onCameraSettled,
    onFitClamped,
  })
  live.current = {
    selection,
    onSelection,
    onCommitMove,
    onCommitResize,
    onActivate,
    onActivateEdge,
    subtreeOf,
    tool,
    onPlant,
    onGroup,
    onConnect,
    onChrome,
    armedShape,
    selectMode,
    onCommitRotate,
    onCommitLine,
    onDraw,
    onCamera,
    onCameraSettled,
    onFitClamped,
  }

  // Read from the stamp the entry writes. A test that skips it gets the hybrid.
  const [strategy] = useState(() => strategyForEngine(document.documentElement.dataset.engine))

  const [edgeMode, setEdgeMode] = useState<EdgeMode>(() => initialMode(strategy, 1))

  // Both the index and the culler are snapshots of the DOM by design.
  useEffect(() => {
    if (!pane.current || !world.current) {
      return
    }

    const created = createCanvasRuntime({
      scene,
      strategy,
      edgeMode,
      elements: {
        pane: pane.current,
        world: world.current,
        edgeCamera: edgeCamera.current,
        edgeCanvas: edgeCanvas.current,
        background: background.current,
        overlayCamera,
      },
      onEdgeMode: setEdgeMode,
      onCameraChange: (next) => live.current.onCamera?.(next),
      onCameraSettled: (next) => live.current.onCameraSettled?.(next),
      onFitClamped: () => live.current.onFitClamped?.(),
      canPrimaryPan: () => isEmpty(live.current.selection),
      primaryPans: () => readOnly || live.current.tool === "pan",
      readOnly,
    })
    runtime.current = created
    if (runtimeRef) {
      runtimeRef.current = created
    }
    if (camera.current?.id === scene.id) {
      created.setViewport(camera.current.viewport)
    } else {
      created.fit()
    }
    // The index writes and remembers the ring. A fresh index must be told the selection.
    created.index().setSelected([...live.current.selection.elements])

    const repaintSelection = createSelectionRepainter(scene, (id) => created.index().boxOf(id))
    repaint.current = (movedEdgeIds) => {
      created.redraw(movedEdgeIds)
      repaintSelection(overlayCamera.current)
    }
    const installed = readOnly ? null : installInteraction(
      {
        pane: pane.current,
        index: created.index(),
        scene,
        subtreeOf: (id) => live.current.subtreeOf?.(id) ?? NO_SUBTREE,
        toCanvas: (x, y) => created.toCanvas(x, y),
        toPane: (point) => created.toPane(point),
        zoom: () => created.viewport().zoom,
        redraw: (movedEdgeIds) => repaint.current?.(movedEdgeIds),
        pin: (elementIds, edgeIds) => created.pin(elementIds, edgeIds),
        unpin: () => created.unpin(),
        spacePan: () => created.spacePan(),
      },
      {
        selection: () => live.current.selection,
        setSelection: (next) => live.current.onSelection?.(next),
        tool: () => live.current.tool,
        commitMove: (moves) => live.current.onCommitMove?.(moves),
        commitResize: (id, box) => live.current.onCommitResize?.(id, box),
        activate: (id) => live.current.onActivate?.(id),
        activateEdge: (id) => live.current.onActivateEdge?.(id),
        plant: (armed, at) => live.current.onPlant?.(armed, at),
        group: (ids) => live.current.onGroup?.(ids),
        connect: (fromId, toId, link) => live.current.onConnect?.(fromId, toId, link),
        chrome: (id, part) => live.current.onChrome?.(id, part),
        armedShape: () => live.current.armedShape,
        selectMode: () => live.current.selectMode,
        commitRotate: (id, degrees) => live.current.onCommitRotate?.(id, degrees),
        commitLine: (id, line) => live.current.onCommitLine?.(id, line),
        draw: (shape, line) => live.current.onDraw?.(shape, line),
      },
    )
    if (installed) {
      created.cancelGesture = installed.cancel
    }

    return () => {
      installed?.uninstall()
      camera.current = { id: scene.id, viewport: created.viewport() }
      created.dispose()
      runtime.current = null
      repaint.current = null
      if (runtimeRef) {
        runtimeRef.current = null
      }
    }
    // Not keyed on edgeMode. A swap keeps the camera. The effect below tells the runtime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, runtimeRef, strategy, readOnly])

  // A layout effect so edges do not blink.
  useLayoutEffect(() => {
    runtime.current?.rebindEdges({ edgeCamera: edgeCamera.current, edgeCanvas: edgeCanvas.current })
  }, [edgeMode])

  // Not keyed on the scene since the effect above sets up each index.
  useLayoutEffect(() => {
    runtime.current?.index().setSelected([...selection.elements])
  }, [selection])

  // The overlay mounts after the camera is applied. This redraw places it.
  useLayoutEffect(() => {
    runtime.current?.redraw()
  }, [selection.edges])

  // The scene keeps the old size until the edit commits.
  const editResize = useCallback((id: string, box: ElementBox) => {
    const created = runtime.current
    if (!created) {
      return
    }
    const index = created.index()
    if (index.lineOf(id)) {
      return
    }
    index.writeBox(id, box)
    const incident = index.incidentEdges([id])
    index.repaintEdges(incident)
    index.repaintLines(index.linesToRepaint([id]))
    // Through the wrapped redraw so a selected incident edge's highlight follows the box.
    repaint.current?.(incident)
  }, [])

  // A closing field drops focus to the body so the pane takes it back.
  const wasEditing = useRef<string | null>(null)
  useEffect(() => {
    if (wasEditing.current && !editingId) {
      pane.current?.focus({ preventScroll: true })
    }
    wasEditing.current = editingId ?? null
  }, [editingId])

  // Keyed on the scene too since a new runtime has no record of the old hold.
  useEffect(() => {
    const created = runtime.current
    if (!editingId || !created) {
      return
    }
    const index = created.index()
    return created.hold([editingId, ...index.linesToRepaint([editingId])], index.incidentEdges([editingId]))
  }, [editingId, scene])

  return (
    <div
      ref={pane}
      className={cn(
        "relative size-full select-none overflow-hidden bg-canvas outline-none",
        cursorFor(readOnly ? "pan" : tool),
        className,
      )}
      // The pane takes focus so keys work without a click on a node.
      tabIndex={readOnly ? -1 : 0}
      data-mm-canvas
      data-mm-readonly={readOnly ? "" : undefined}
    >
      <MindmapBackground ref={background} background={scene.background} />

      {edgeMode === "canvas" ? (
        <canvas ref={edgeCanvas} className="pointer-events-none absolute inset-0 size-full" aria-hidden />
      ) : null}

      {edgeMode === "svg" ? (
        <MindmapEdgeLayer
          scene={scene}
          cameraRef={(node) => {
            edgeCamera.current = node
          }}
        />
      ) : null}

      <MindmapSelectionLayer scene={scene} edgeIds={selection.edges} cameraRef={overlayCamera} />

      <div ref={world} className="mm-world absolute left-0 top-0 origin-top-left">
        {scene.elements.map((element) => (
          <MindmapNode
            key={element.id}
            element={element}
            editing={element.id === editingId}
            onEditEnd={onEditEnd}
            onEditResize={editResize}
          />
        ))}
        <MindmapEdgeLabels scene={scene} editingId={editingEdgeId} onEditEnd={onEdgeLabelEnd} />
      </div>
    </div>
  )
}
