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
  /**
   * Filled with the live runtime so page chrome can drive the camera without owning it. A plain ref
   * object rather than an imperative handle: the runtime is created in an effect and torn down with
   * the scene, and a handle would have to be told about both.
   */
  runtimeRef?: RefObject<CanvasRuntime | null>
  selection?: Selection
  onSelection?: (next: Selection) => void
  /** One gesture, one call, with every element's final position. */
  onCommitMove?: (moves: readonly MovedElement[]) => void
  /** A resize grip was let go somewhere that means a different box. */
  onCommitResize?: (id: string, box: ResizeBox) => void
  /** A double click, which is how a label asks to be edited. */
  onActivate?: (id: string) => void
  /** A double click on an edge or its label pill, which is how an edge label asks to be edited. */
  onActivateEdge?: (id: string) => void
  /** The node whose label is currently a field. */
  editingId?: string | null
  /** The field closed: its runs or its text, or null when the edit was abandoned. Any promise it returns is the write. */
  onEditEnd?: (id: string, result: FieldResult) => void | Promise<unknown>
  /** The edge whose label is currently a field. */
  editingEdgeId?: string | null
  onEdgeLabelEnd?: (id: string, text: string | null) => void | Promise<unknown>
  /** Descendants in the hierarchy, from the document rather than the scene. See the controller. */
  subtreeOf?: (id: string) => readonly string[]
  /** What a press means. Select unless the toolbar says otherwise. */
  tool?: MindmapTool
  /** An armed creation tool was used on empty canvas. */
  onPlant?: (tool: MindmapTool, at: Point) => void
  /** A sweep with the frame tool armed caught these. */
  onGroup?: (ids: readonly string[]) => void
  /** A connect drag landed on a node. `link` is true when Alt was held on release. */
  onConnect?: (fromId: string, toId: string, link: boolean) => void
  /** A node's own chrome was pressed: a task's box, or a reference's mark. */
  onChrome?: (id: string, part: NodeChrome) => void
  armedShape?: ShapeType
  /** How a sweep with the select tool selects. */
  selectMode?: SelectMode
  onCommitRotate?: (id: string, degrees: number) => void
  onCommitLine?: (id: string, line: AbsoluteLine) => void
  onDraw?: (shape: ShapeType, line: AbsoluteLine) => void
  /** The camera moved, this frame. Drives the minimap; a zoom readout wants onCameraSettled. */
  onCamera?: (viewport: Viewport) => void
  /** The camera stopped moving, for a zoom readout. Never per frame. */
  onCameraSettled?: (viewport: Viewport) => void
  /** A Fit hit the camera's floor: the map is too large to show whole, even at the lowest zoom. */
  onFitClamped?: () => void
  /** Pan and zoom only. No interaction layer, no keys, and the pane is not a tab stop. */
  readOnly?: boolean
  className?: string
}

/**
 * The map on screen.
 *
 * React draws this once per scene and then gets out of the way. Everything that happens at pointer
 * rate, the camera, the culling, the level-of-detail bands and a drag's positions, is written to the
 * DOM by the runtime and the interaction controller, because a pan that costs a render is a pan that
 * stops being sixty a second somewhere around a thousand nodes.
 *
 * The one thing React does keep is which edge substrate is up. Canvas draws the edges at readable
 * zoom and SVG draws them at overview zoom, each used only where it was measured to work, and the
 * inactive one is unmounted rather than hidden: both of their failures come from the layer merely
 * existing, so a hidden layer would carry exactly the cost the switch exists to avoid. That crossing
 * happens at a zoom threshold with hysteresis, which is rare enough to be worth a render.
 */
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
  // The runtime's redraw with the selection overlay folded in, which is the redraw every mover
  // wants: a gesture and a growing label both leave a selected edge's highlight behind otherwise.
  const repaint = useRef<((movedEdgeIds?: readonly string[]) => void) | null>(null)
  // Where the camera was when the last scene was torn down. Every edit reprojects, which rebuilds
  // the runtime, and a runtime that fits on creation would reframe the whole map every time anyone
  // moved a node. Fitting is a thing the user asks for, not a thing an edit does.
  const camera = useRef<{ id: string; viewport: Viewport } | null>(null)

  // Read by the controller at press time rather than captured when it was installed, which is once
  // per scene and would otherwise pin it to whatever was selected then.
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

  // Read from the stamp the entry writes rather than resolved here, so a test that never ran the
  // entry keeps the hybrid the map was measured with.
  const [strategy] = useState(() => strategyForEngine(document.documentElement.dataset.engine))

  // Starts wherever a camera at 1:1 belongs, which is where every runtime starts before it fits.
  const [edgeMode, setEdgeMode] = useState<EdgeMode>(() => initialMode(strategy, 1))

  // Rebuilt whenever the scene identity changes, because the index reads the DOM React just wrote and
  // the culler's grid is built from it. Both are snapshots by design: making them incremental is the
  // work an edit path does, not something a remount should be doing.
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
    // A different map gets framed; the same map carries on from wherever it was being looked at.
    if (camera.current?.id === scene.id) {
      created.setViewport(camera.current.viewport)
    } else {
      created.fit()
    }
    // The ring is an attribute the index writes and remembers, so a fresh index believes nothing is
    // selected while the attributes from the last one are still on the hosts React reused. It then
    // has nothing to clear when the selection next changes, and the old ring never goes away.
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
    // Deliberately not on edgeMode: a swap must not tear the runtime down and lose the camera. The
    // runtime is told about the new layer by the effect below instead.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, runtimeRef, strategy, readOnly])

  // Layout rather than passive, so the new substrate is drawing before the browser paints the frame
  // the swap happened on; otherwise the edges blink out for one frame at every threshold crossing.
  useLayoutEffect(() => {
    runtime.current?.rebindEdges({ edgeCamera: edgeCamera.current, edgeCanvas: edgeCanvas.current })
  }, [edgeMode])

  // The ring is an attribute on the host, not a prop, so selecting a node costs one attribute write
  // rather than a render of the element it is on. Not keyed on the scene: a new scene brings a new
  // index, and that one is told by the effect that made it.
  useLayoutEffect(() => {
    runtime.current?.index().setSelected([...selection.elements])
  }, [selection])

  // The overlay mounts after the camera was last applied, so it would sit at the origin until the
  // next pan. Its transform is the runtime's to write, and this is the moment to ask for it.
  useLayoutEffect(() => {
    runtime.current?.redraw()
  }, [selection.edges])

  /**
   * The box of the node being typed into, told to the substrate so the branches meeting it follow.
   *
   * An edge is routed from the index, not from the DOM, and the scene keeps the old size until the
   * edit commits. Growing the box alone leaves every branch landing where the shorter label left it.
   */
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
    // Through the wrapped redraw, not the runtime's own: a selected incident edge's highlight is
    // routed from the box too, and left out it stays where the shorter label had it.
    repaint.current?.(incident)
  }, [])

  // A field that closes takes the focus with it, and it lands on the body. Every key the map
  // answers would then do nothing until someone clicked the canvas again, which is the whole
  // outliner rhythm of Tab, type, Enter, Tab broken at the second Tab.
  const wasEditing = useRef<string | null>(null)
  useEffect(() => {
    if (wasEditing.current && !editingId) {
      pane.current?.focus({ preventScroll: true })
    }
    wasEditing.current = editingId ?? null
  }, [editingId])

  // The node under the caret stays rendered for as long as the field is open. Its box grows with
  // every keystroke while the culler's grid still holds the size it opened at, and the resize gesture
  // pins for exactly this reason; the edit has no gesture to pin from, so it is held here instead.
  // Keyed on the scene as well, because an edit outlives the runtime a reprojection replaces, and
  // the fresh culler knows nothing about a hold the old one had.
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
      // The cursor is on the pane rather than per element, so an armed tool reads the same over a
      // node as over the space between two of them.
      className={cn(
        "relative size-full select-none overflow-hidden bg-canvas outline-none",
        cursorFor(readOnly ? "pan" : tool),
        className,
      )}
      // The pane takes focus so the map answers the keyboard without a click landing on a node
      // first, and so Escape has somewhere to be heard. No focus ring: it is focused for the whole
      // time the map is open, and a permanent line across the top of the canvas is not information.
      // The attribute is how chrome that took the focus, the find bar for one, hands it back.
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
