import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { describeError } from "@/api/error-copy"
import { announceExport, exportSaveOptions } from "@/api/export-file"
import { navigate } from "@/app/router"
import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { parseChord } from "@/keybinds/chord"
import { useLocalActions } from "@/keybinds/local"
import { dialog } from "@/stores/dialog"
import { toast } from "@/stores/toast"

import {
  useDeleteMindmapTemplate,
  useMindmap,
  useMindmapTemplates,
  type MindmapOpsResult,
  type MindmapTemplates,
} from "../api"
import { ZOOM_STEP } from "../canvas/camera"
import { cameraSignal } from "../canvas/camera-signal"
import { ImageSlotMap } from "../canvas/image-slots"
import { bandForZoom } from "../canvas/lod"
import { MindmapCanvas } from "../canvas/MindmapCanvas"
import type { CanvasRuntime } from "../canvas/runtime"
import type { MinimapSink } from "../chrome/Minimap"
import { MindmapViewDock } from "../chrome/MindmapViewDock"
import { connectorStyle } from "../chrome/toolbar/connector"
import { DockedEdgeContext } from "../chrome/toolbar/docked-edge"
import { MindmapToolbar, type ToolbarCommands } from "../chrome/toolbar/MindmapToolbar"
import type { DockEdge } from "../chrome/toolbar/placement"
import { useToolPresets } from "../chrome/toolbar/useToolPresets"
import type { ColorControl } from "../chrome/color-control"
import type { NodeActions } from "../chrome/NodeBar"
import { StarterCard } from "../chrome/StarterCard"
import { RefPicker, type RefTarget } from "../chrome/RefPicker"
import { SaveTemplateDialog } from "../chrome/SaveTemplateDialog"
import type { AlignControl } from "../chrome/AlignBar"
import type { LinePatch } from "../chrome/LineBar"
import { MindmapSelectionBar } from "../chrome/SelectionBar"
import { useDrainOnExit } from "../edit/useDrainOnExit"
import { FindMarks } from "../find/FindMarks"
import { useMindmapFind } from "../find/useMindmapFind"
import { useMindmapEditor } from "../edit/useMindmapEditor"
import { ALIGN_MIN } from "../edit/align"
import { canDistribute, planAlign, type AlignCandidate } from "../edit/align-plan"
import { connectOps, forestOf, planConnect } from "../edit/connect-plan"
import {
  type Capture,
  captureAnchor,
  captureSelection,
  copyShortfall,
  heldCopy,
  heldFootprint,
  heldSize,
  holdCopy,
  offsetPlacement,
  pastedSelection,
  translated,
  unpinned,
} from "../edit/clipboard"
import { carriedText, isPlainKind, linkContent, plainContent } from "../edit/convert"
import { labelCommit, type FieldResult } from "../edit/label-commit"
import { forgetOpenIntent, openWithEquation } from "../edit/label-intent"
import { detachOps, lineContent, lineOps, moveOps, resizeLineOps, rotateLineOps } from "../edit/line-ops"
import { placeChild, type PlacedBox, stepDownClear } from "../edit/placement"
import { palettePlan } from "../edit/palette"
import { clearsAnything, restyled } from "../edit/restyle"
import type { MovedElement, NodeChrome } from "../interaction/controller"
import type { ResizeBox } from "../interaction/resize"
import { EMPTY_SELECTION, retain, selectElements, selectOnly, type Selection } from "../interaction/selection"
import { isOneShot, SELECT_MODE_OF_ACTION, TOOL_OF_ACTION, type MindmapTool, type SelectMode } from "../interaction/tool"
import { edgeDefaultsFor, materialOf } from "../chrome/material"
import { copyMapImage, exportMap, type MapExportFormat } from "../export/save"
import { pictureSize } from "../export/svg"
import { useMindmapTransfer } from "../transfer/store"
import type { ExportScale } from "../chrome/ExportMenu"
import {
  edgeKind,
  elementKind,
  LAYOUT_ALGORITHMS,
  type EdgeStyle,
  type ElementContent,
  type ElementStyle,
  type FrameContent,
  type LayoutAlgorithm,
  type ShapeContent,
  type ShapeType,
  type StyleTemplate,
} from "../model/document"
import { op, type FrameOp, type MindmapOp } from "../model/ops"
import { absoluteUrl, followRef, isFollowable } from "./follow"
import { PLANT_LABEL, plantOp } from "./plant"
import { focusCanvas, isChromeControl, isOnToolbar, isTyping, keyBelongsToMap } from "./route-guards"
import { MapPageBar } from "./MapPageBar"
import { usePageKeys } from "./usePageKeys"
import { useStarter } from "./useStarter"
import { useMapRename } from "./useMapRename"
import { forgetFresh, isFresh } from "./fresh"
import type { Point, Scene, SceneElement } from "../model/scene"
import type { AbsoluteLine } from "../scene/line-geometry"
import { accentOf, branchSwatchOf } from "../scene/branch"
import { labelEditable, nodeKindOf, runsOf, type NodeKind } from "../scene/content"
import {
  analyzeHierarchy,
  childrenIds,
  descendantsOf,
  grandparentOf,
  hierarchyEdgesBelow,
  reachedBySelection,
} from "../scene/hierarchy"
import { drawnLookOf, frameBox, projectScene, type FrameMemberBox } from "../scene/project"
import { sceneMeasurers } from "../scene/measurers"
import { useFontEpoch } from "../scene/useFontEpoch"
import { isImageSlot } from "./image-fill"
import { useImageFill } from "./useImageFill"
import { useImageMenu } from "./useImageMenu"
import { useRadialRing } from "./useRadialRing"
import { useMindmapRefs } from "../scene/useRefs"

/** No rules at all: every node falls through to the theme. Stable, so it does not reproject a scene. */
const EMPTY_TEMPLATES: MindmapTemplates = { defaultId: "", templates: [], builtInIds: [] }

const NO_SUBTREE: readonly string[] = []

/** How far a duplicate sits from what it was copied from. Far enough to be two nodes, near enough to be a pair. */
const DUPLICATE_STEP = 48

/**
 * What a node is assumed to be before anything has measured it.
 *
 * A brand new node has no text, so this is the empty-label box the measurer would produce anyway. It
 * only has to be close: it decides where the node is put, and the projector measures it properly on
 * the very next frame.
 */
const NEW_NODE_SIZE = { width: 68, height: 30 }

/**
 * One open map.
 *
 * The document and the templates are two queries because they change on completely different clocks:
 * a map changes on every edit, the template library changes when someone saves a template. Projecting
 * them together is memoized on both, so an edit reprojects and a theme flip does not.
 *
 * Selection lives here rather than in the canvas because it is what every piece of chrome is about.
 * The canvas writes the ring straight to the DOM; this only ever hears about it once per gesture.
 */
export function MindmapRoute({ mapId }: { mapId: string | undefined }) {
  const t = useT()
  const map = useMindmap(mapId ?? null)
  const templates = useMindmapTemplates()
  // The loaded revision goes in, or a fresh editor believes it holds revision zero and reads the
  // first notice for its own map as somebody else's write.
  const editor = useMindmapEditor(mapId ?? null, map.data?.revision)
  useDrainOnExit(editor)
  const actionFor = useLocalActions("mindmap")
  // A map made a moment ago opens with its title ready to type over.
  const [newlyMade] = useState(() => isFresh(mapId))
  useEffect(() => () => forgetFresh(mapId), [mapId])
  const rename = useMapRename(mapId, map.data?.title, newlyMade)
  const startRename = rename.start
  // The starter card shows for a new map until a node is added, Escape or a pick.
  const [starterAt, setStarterAt] = useState<{ at: Point; pane: { width: number; height: number } } | null>(null)
  const runtime = useRef<CanvasRuntime | null>(null)
  const [selection, setSelection] = useState<Selection>(EMPTY_SELECTION)
  const [editing, setEditing] = useState<string | null>(null)
  const [editingEdge, setEditingEdge] = useState<string | null>(null)
  const [tool, setTool] = useState<MindmapTool>("select")
  const [zoom, setZoom] = useState(1)
  const [shape, setShape] = useState<ShapeType>("rectangle")
  const [selectMode, setSelectMode] = useState<SelectMode>("box")
  const toolbar = useRef<ToolbarCommands>(null)
  /** Where the ring is and which key is holding it open, while it is open. Null when it is not. */
  // Tracked continuously rather than sampled when the key goes down, because a key event carries no
  // position of its own and the ring has to open where the hand already is.
  const pointer = useRef<Point | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const corner = useRef<HTMLDivElement>(null)
  const presets = useToolPresets()
  const [docked, setDocked] = useState<DockEdge>("bottom")
  // The canvas writes the camera here on every frame and the view dock reads it, so a pan repaints the
  // minimap without re-rendering the route. A ref rather than state for exactly that reason.
  const minimapCamera = useRef<MinimapSink["current"]>(null)
  /** The node this edit created. Abandoning the edit takes it away again. */
  const blank = useRef<string | null>(null)
  /** Bumped when a label opens, so a commit that comes back late does not close the field that replaced it. */
  const editSession = useRef(0)
  /** The node whose branch is being saved as a template, for as long as the dialog is up. */
  const [capturing, setCapturing] = useState<string | null>(null)
  const closeCapture = useCallback(() => {
    setCapturing(null)
    // After the modal has put focus back on its opener.
    setTimeout(() => focusCanvas(stage.current), 0)
  }, [])
  /** The node waiting on a reference to point at, and which library it is being picked from. */
  const [picking, setPicking] = useState<
    { id: string; target: RefTarget } | { id: null; target: RefTarget; at: Point } | null
  >(null)

  // Waits for the templates to settle, not to succeed. They style a map rather than make one, so a
  // library that cannot be read costs the map its template rules and nothing else; refusing to draw
  // until they arrive turns a styling problem into a blank page that says "Loading" forever.
  const styling = templates.isPending ? null : (templates.data ?? EMPTY_TEMPLATES)

  // What the map's note and deck nodes point at, resolved before the projector runs so a reference
  // is laid out around the title it reads as rather than around a blank that arrives late.
  const refs = useMindmapRefs(map.data)

  // Boxes are measured in the page's own faces, so the first projection waits for them and every
  // later batch of fonts projects again. A map measured in the fallback face would overlap
  // itself for as long as the page stayed open.
  const fontEpoch = useFontEpoch()

  const scene = useMemo(() => {
    if (!map.data || !styling || fontEpoch === 0) {
      return null
    }
    return projectScene(map.data, {
      templates: styling.templates,
      defaultTemplateId: styling.defaultId,
      measurers: sceneMeasurers(fontEpoch),
      refs,
    })
  }, [map.data, styling, refs, fontEpoch])

  const hierarchy = useMemo(() => (map.data ? analyzeHierarchy(map.data) : null), [map.data])

  const { open: starter, close: closeStarter } = useStarter(newlyMade, scene ? scene.elements.length : null)

  useEffect(() => {
    const root = scene?.elements[0]
    if (!starter || !root) return
    const place = () => {
      const at = runtime.current?.toPane({ x: root.x + root.width / 2, y: root.y + root.height })
      const bounds = stage.current
      if (!at || !bounds) return
      setStarterAt({ at: { x: at.x, y: at.y + 28 }, pane: { width: bounds.clientWidth, height: bounds.clientHeight } })
    }
    place()
    return cameraSignal.subscribe(place)
  }, [starter, scene])

  const { nodeCount, linkCount } = useMemo(
    () => ({
      nodeCount: (map.data?.elements ?? []).filter((element) => elementKind(element) === "node").length,
      linkCount: (map.data?.edges ?? []).filter((edge) => edgeKind(edge) === "link").length,
    }),
    [map.data],
  )

  /**
   * Descendants from the document rather than the scene, so a collapsed subtree still travels with
   * the node it hangs off. Memoized per node because a drag asks once per gesture and a big branch
   * is not free to walk.
   */
  const subtreeOf = useMemo(() => {
    if (!hierarchy) {
      return () => NO_SUBTREE
    }
    const cache = new Map<string, readonly string[]>()
    return (id: string): readonly string[] => {
      const known = cache.get(id)
      if (known) {
        return known
      }
      const found = descendantsOf(hierarchy, id)
      cache.set(id, found)
      return found
    }
  }, [hierarchy])

  /**
   * The map was deleted while it was open.
   *
   * Walked out of rather than left up. Everything on this page acts on a document that is not there
   * any more: the canvas draws the last copy the cache happens to hold, and every control on it
   * would send a write to a map id the server has forgotten.
   */
  useEffect(() => {
    if (!editor.closed) {
      return
    }
    toast.warning(t("Mindmap", "MapDeletedElsewhere"))
    navigate("mindmap", { replace: true })
  }, [editor.closed, t])

  // An edit, an undo or another session's change can all take something out from under a selection.
  useEffect(() => {
    if (!scene) {
      return
    }
    const elements = new Set(scene.elements.map((element) => element.id))
    const edges = new Set(scene.edges.map((edge) => edge.id))
    setSelection((current) =>
      retain(
        current,
        (id) => elements.has(id),
        (id) => edges.has(id),
      ),
    )
  }, [scene])

  const commitMove = useCallback(
    (moves: readonly MovedElement[]) => {
      if (!scene) {
        return
      }
      void editor.apply(moveOps(scene, moves), { label: t("Mindmap", "Move") })

      // A second batch, so joining or leaving a group is its own undo. Dragging a node onto a frame
      // is one action to the hand but two to the document, and someone who only wanted the node back
      // where it was should not have to un-join it first.
      const regroup = scene ? regroupOps(scene, moves) : []
      if (regroup.length > 0) {
        void editor.apply(regroup, {
          label: t("Mindmap", regroup.some((change) => change.add) ? "Group" : "Ungroup"),
        })
      }
    },
    [editor, scene, t],
  )

  const boxes = useMemo(() => {
    const index = new Map<string, PlacedBox>()
    for (const element of scene?.elements ?? []) {
      index.set(element.id, {
        x: element.x,
        y: element.y,
        width: element.width,
        height: element.height,
      })
    }
    return index
  }, [scene])

  const commitResize = useCallback(
    (id: string, box: ResizeBox) => {
      // Rounded for the same reason a move is: a stored size is a number someone will read back, and
      // the fractional part of it is the pointer's noise rather than anything anyone meant.
      const ops: MindmapOp[] = [op.set(id, { wh: [Math.round(box.width), Math.round(box.height)] })]
      // Every grip but the bottom-right one moves the anchor too, and a size committed without its
      // position would slide the box out from under the corner that was not being held.
      const before = boxes.get(id)
      if (
        !before ||
        Math.round(before.x) !== Math.round(box.x) ||
        Math.round(before.y) !== Math.round(box.y)
      ) {
        ops.push(op.moveTo(id, Math.round(box.x), Math.round(box.y)))
      }
      if (scene) {
        ops.push(...resizeLineOps(scene, id, box))
      }
      void editor.apply(ops, { label: t("Mindmap", "Resize") })
    },
    [boxes, editor, scene, t],
  )

  const commitRotate = useCallback(
    (id: string, degrees: number) => {
      if (!scene) return
      void editor.apply(rotateLineOps(scene, id, degrees), { label: t("Mindmap", "Rotate") })
    },
    [editor, scene, t],
  )

  const commitLine = useCallback(
    (id: string, line: AbsoluteLine) => {
      const element = scene?.elements.find((candidate) => candidate.id === id)
      if (!element?.line) {
        return
      }
      void editor.apply(lineOps(element, line), { label: t("Mindmap", "Resize") })
    },
    [editor, scene, t],
  )

  const draw = useCallback(
    async (drawn: ShapeType, line: AbsoluteLine) => {
      setTool("select")
      const { content, box } = lineContent({ $type: "shape", shape: drawn }, line)
      const result = await editor.apply(
        [op.addElement("shape", box.x, box.y, content, { ref: "n", wh: [box.width, box.height] })],
        { label: t("Mindmap", "ToolShape") },
      )
      const created = result?.createdIds?.n
      if (created) {
        setSelection(selectOnly("element", created))
      }
    },
    [editor, t],
  )

  /**
   * Where a new child of this node goes.
   *
   * Worked out here rather than left to the server, because layout is freeform until Arrange and a
   * node the server places at no position lands on the origin, on top of the root. Both of the ways
   * to gain a child, typing one and pasting one, ask this.
   */
  const childSpot = useCallback(
    (parentId: string, size: { width: number; height: number } = NEW_NODE_SIZE): Point | null => {
      const parent = hierarchy && boxes.get(parentId)
      if (!hierarchy || !parent) {
        return null
      }
      const grandparentId = hierarchy.byId.get(parentId)?.parentId ?? null
      const siblings: PlacedBox[] = []
      for (const childId of childrenIds(hierarchy, parentId)) {
        const box = boxes.get(childId)
        if (box) {
          siblings.push(box)
        }
      }
      return placeChild(
        parent,
        grandparentId ? (boxes.get(grandparentId) ?? null) : null,
        siblings,
        size,
      )
    },
    [boxes, hierarchy],
  )

  /** The pointer in canvas coordinates, or null when it is not over the map. */
  const pointerOnCanvas = useCallback((): Point | null => {
    const at = pointer.current
    const bounds = stage.current?.getBoundingClientRect()
    const canvas = runtime.current
    if (!at || !bounds || !canvas) {
      return null
    }
    return canvas.toCanvas(bounds.left + at.x, bounds.top + at.y)
  }, [])

  /** The middle of what is on screen, in canvas coordinates. Where something with nothing to hang off goes. */
  const viewportCentre = useCallback((): Point => {
    const bounds = stage.current?.getBoundingClientRect()
    const canvas = runtime.current
    if (!bounds || !canvas) {
      return { x: 0, y: 0 }
    }
    return canvas.toCanvas(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2)
  }, [])

  const images = useImageFill({ mapId: mapId ?? "", editor, scene, selection, setSelection, runtime, viewportCentre })
  const pickImage = images.pick
  const imageMenu = useImageMenu({ stage, scene, selection, setSelection, editor, pick: pickImage })
  const openImageMenu = imageMenu.openOnSelection
  const imageMenuOpen = imageMenu.isOpen
  const openImageMenuFromPill = imageMenu.openFromPill

  /** Adds a child and puts the caret in it. */
  const addChild = useCallback(
    async (parentId: string) => {
      const at = childSpot(parentId)
      if (!at) {
        return
      }
      const result = await editor.apply(
        // Unpinned: the spot is only there so the node does not land on the origin, and a guess
        // should not outrank the layout the way a position someone dragged it to does.
        [op.addNodes([{ ref: "n", t: "", xy: [at.x, at.y], pin: false }], parentId)],
        { label: t("Mindmap", "AddNode") },
      )

      const created = result?.createdIds?.n
      if (created) {
        blank.current = created
        setSelection(selectOnly("element", created))
        setEditing(created)
      }
    },
    [childSpot, editor, t],
  )

  /** A sibling is a child of the same parent. A node with no parent gets a child instead. */
  const addSibling = useCallback(
    (id: string) => {
      const parentId = hierarchy?.byId.get(id)?.parentId ?? null
      return addChild(parentId ?? id)
    },
    [addChild, hierarchy],
  )

  // Require a promise so shutdown callers can await persistence instead of discarding the write.
  const endEdit = useCallback(
    (id: string, result: FieldResult): Promise<unknown> => {
      const wasBlank = blank.current === id
      blank.current = null
      forgetOpenIntent(id)

      const content = scene?.elements.find((candidate) => candidate.id === id)?.content
      const commit = labelCommit(content, wasBlank, result)
      switch (commit.kind) {
        case "none":
          setEditing(null)
          return Promise.resolve()
        case "delete":
          setEditing(null)
          // Taking the box away retracts the step that made it, so the pair costs no undo presses.
          return editor.apply([op.del([id])], { label: t("Mindmap", "Delete"), retracts: id })
        case "set": {
          // The field stays up until the document carries what it committed. Closed first, the node
          // would draw its old label for the round trip and then snap to the new one, a flicker on
          // every commit; the field already shows the new one, so it is the thing to keep on screen.
          // Only this field is closed: a label opened on another node meanwhile stays open.
          const session = editSession.current
          return editor.apply([op.set(id, commit.patch)], { label: t("Mindmap", "Rename") }).finally(() => {
            if (editSession.current === session) {
              setEditing((current) => (current === id ? null : current))
            }
          })
        }
      }
    },
    [editor, scene, t],
  )

  /**
   * Opens a node's label for typing, unless it has no label of its own.
   *
   * A note or deck reference reads as its target's title, which is the target's to change; and the
   * edit protocol's text slot for those two kinds is a plain-text conversion, so committing one
   * would quietly replace the reference with the words it happened to be showing. They are not
   * editable here at all. A link, which does have a title of its own, still is.
   *
   * A picture is not editable either, for a plainer reason: there is nothing to type. Opening a field
   * over one would put a caret on a photo and commit an empty string over the file it points at.
   */
  const beginEdit = useCallback(
    (id: string) => {
      const content = scene?.elements.find((candidate) => candidate.id === id)?.content
      if (!content || !labelEditable(content)) {
        return
      }
      // An equation asked for by a field that never opened is not a thing this edit wants.
      forgetOpenIntent(id)
      editSession.current += 1
      setEditing(id)
    },
    [scene],
  )

  /**
   * A double click, which is how a label asks to be edited, except on a reference: there it opens
   * what the node points at, which is the thing anyone double clicking one is after.
   */
  const activate = useCallback(
    (id: string) => {
      const content = scene?.elements.find((candidate) => candidate.id === id)?.content
      if (content && isFollowable(content)) {
        followRef(content)
        return
      }
      if (isImageSlot(scene?.elements.find((candidate) => candidate.id === id))) {
        pickImage(id)
        return
      }
      beginEdit(id)
    },
    [beginEdit, pickImage, scene],
  )

  /**
   * A press on a node's own chrome rather than on the node.
   *
   * Every part acts at once and leaves the selection alone. Ticking a box is not selecting the node
   * the box is on, a reference's mark is a way to leave the map rather than a way to pick something
   * on it, and letting a pin go is a thing you do to a node you can already see. A picture's options
   * pill is the exception: its menu acts on the picture, so the picture is selected as it opens.
   */
  const pressChrome = useCallback(
    (id: string, part: NodeChrome) => {
      const content = scene?.elements.find((candidate) => candidate.id === id)?.content
      if (!content) {
        return
      }
      if (part === "ref") {
        followRef(content)
        return
      }
      if (part === "pin") {
        void editor.apply([op.set(id, { pinned: false })], { label: t("Mindmap", "TogglePin") })
        return
      }
      if (part === "image") {
        pickImage(id)
        return
      }
      if (part === "imageMenu") {
        openImageMenuFromPill(id)
        return
      }
      if (content.$type === "task") {
        void editor.apply([op.set(id, { content: { ...content, done: content.done !== true } })], {
          label: t("Mindmap", "ToggleTask"),
        })
      }
    },
    [editor, openImageMenuFromPill, pickImage, scene, t],
  )

  /**
   * Turns the selected node into a different kind of node.
   *
   * The words come with it, because they are what is on screen and nobody converting a line into a
   * task meant to lose the line. Four kinds are made of nothing else and land straight away. The
   * other three point at something, which is a question rather than a conversion: a link is asked
   * for as an address, and the two reference kinds open the picker on their own library.
   *
   * An address that will not open is refused rather than stored. The gate is the same function that
   * follows a link, so a link node that exists is a link node that goes somewhere.
   */
  const changeKind = useCallback(
    async (kind: NodeKind, on?: string) => {
      const id = on ?? (selection.primary?.kind === "element" ? selection.primary.id : null)
      const element = id ? scene?.elements.find((candidate) => candidate.id === id) : null
      if (!id || !element || nodeKindOf(element.content) === kind) {
        return
      }

      const carried = carriedText(element.content, refs)
      const step = { label: t("Mindmap", "ChangeType") }

      if (isPlainKind(kind)) {
        void editor.apply([op.set(id, { content: plainContent(kind, carried, runsOf(element.content)) })], step)
        return
      }
      if (kind !== "link") {
        setPicking({ id, target: kind })
        return
      }

      const typed = await dialog.prompt({
        title: t("Mindmap", "LinkUrlTitle"),
        message: t("Mindmap", "LinkUrlDescription"),
        // Only when the node is already showing an address, which is the paste-then-convert route.
        // Anything looser guesses, and a guess here becomes the stored destination.
        defaultValue: /^https?:\/\//i.test(carried) ? carried : "",
        placeholder: "https://",
        confirmLabel: t("Mindmap", "Save"),
        cancelLabel: t("Mindmap", "Cancel"),
      })
      if (typed === null) {
        return
      }

      const url = absoluteUrl(typed)
      if (!url) {
        toast.warning(t("Mindmap", "LinkUrlRejected"), {
          description: t("Mindmap", "LinkUrlDescription"),
        })
        return
      }
      void editor.apply([op.set(id, { content: linkContent(url, carried) })], step)
    },
    [editor, refs, scene, selection, t],
  )

  /** What the picker came back with. It lands on the node the picker was opened for. */
  const pickRef = useCallback(
    (targetId: string) => {
      if (!picking) {
        return
      }
      const content: ElementContent =
        picking.target === "note"
          ? { $type: "note", noteId: targetId }
          : { $type: "flashcard", deckId: targetId }
      setPicking(null)
      if (picking.id !== null) {
        void editor.apply([op.set(picking.id, { content })], { label: t("Mindmap", "ChangeType") })
        return
      }
      // Asked for before the node existed, so a picker closed with nothing picked leaves nothing behind.
      const xy: [number, number] = [Math.round(picking.at.x), Math.round(picking.at.y)]
      const style = presets.nodeStyle ? { nodeShape: presets.nodeStyle } : undefined
      void editor
        .apply([op.addNodes([{ ref: "n", content, xy, pin: false, style }])], {
          label: t("Mindmap", picking.target === "note" ? "RadialLinkToNote" : "RadialLinkToDeck"),
        })
        .then((result) => {
          const created = result?.createdIds?.n
          if (created) {
            setSelection(selectOnly("element", created))
          }
        })
    },
    [editor, picking, presets.nodeStyle, t],
  )

  /**
   * Puts a new element where the pointer said, and hands the map back to the select tool.
   *
   * A planted element belongs to nothing: it is its own cluster with no parent, which is what makes
   * it different from Tab's child. Its position is the click, so nothing has to be worked out.
   */
  const plant = useCallback(
    async (armed: MindmapTool, at: Point, extra?: { opens?: "equation"; shape?: ShapeType }) => {
      setTool("select")
      const xy: [number, number] = [Math.round(at.x), Math.round(at.y)]
      const planted = plantOp(armed, xy, { shape: extra?.shape ?? shape, nodeStyle: presets.nodeStyle })
      const result = await editor.apply([planted], {
        label: t("Mindmap", PLANT_LABEL[armed] ?? "AddNode"),
      })

      const created = result?.createdIds?.n
      if (created && armed === "image") {
        // Nothing to type into: the empty image is selected and waits for a file.
        setSelection(selectOnly("element", created))
        return
      }
      if (created) {
        // A shape with no label is still a shape someone meant to draw, so it is not taken back the
        // way an unlabelled node is.
        blank.current = armed === "shape" ? null : created
        if (extra?.opens === "equation") {
          openWithEquation(created)
        }
        setSelection(selectOnly("element", created))
        setEditing(created)
      }
    },
    [editor, shape, presets.nodeStyle, t],
  )

  /**
   * Puts a frame around whatever the sweep caught.
   *
   * The box is worked out here rather than left to the server, with the helper the projector uses,
   * because a frame's drawn bounds come from its members: a stored box that disagreed would jump the
   * first time anything inside it moved.
   */
  const group = useCallback(
    async (ids: readonly string[]) => {
      setTool("select")
      const caught = new Set(ids)
      const members: string[] = []
      const memberBoxes: FrameMemberBox[] = []
      // Walked in document order rather than in the order the sweep found them, so the membership
      // list reads the same way the map does.
      for (const element of scene?.elements ?? []) {
        if (caught.has(element.id)) {
          members.push(element.id)
          memberBoxes.push(element)
        }
      }

      const box = frameBox(memberBoxes)
      if (!box) {
        return
      }
      const result = await editor.apply(
        [
          op.addElement(
            "frame",
            Math.round(box.x),
            Math.round(box.y),
            { $type: "frame", title: "", childIds: members },
            { ref: "n", wh: [Math.round(box.width), Math.round(box.height)] },
          ),
        ],
        { label: t("Mindmap", "Group") },
      )

      const created = result?.createdIds?.n
      if (created) {
        // Straight into the title, since a group is a thing someone made in order to call it
        // something. Left unnamed it is still a group, so this edit is not one that takes it back.
        setSelection(selectOnly("element", created))
        setEditing(created)
      }
    },
    [editor, scene, t],
  )

  /**
   * Joins two elements as a branch where one can go under the other, or as a link otherwise, and
   * takes the connector away if they are already joined.
   *
   * The prototype's connect gesture could only add, and taking a connector away meant selecting the
   * line and pressing Delete. Drawing the same connector twice is not a thing anyone means, so the
   * second draw is the natural place to put the undo.
   */
  const connect = useCallback(
    (fromId: string, toId: string, link: boolean) => {
      setTool("select")
      const existing = (map.data?.edges ?? []).find(
        (edge) =>
          (edge.fromId === fromId && edge.toId === toId) ||
          (edge.fromId === toId && edge.toId === fromId),
      )
      if (existing) {
        void editor.apply([op.unlinkEdge(existing.id)], { label: t("Mindmap", "Disconnect") })
        return
      }
      const forest = forestOf(map.data)
      const plan = planConnect(forest, fromId, toId, { link })
      void editor.apply(connectOps(forest, plan, fromId, toId, connectorStyle(presets.connector)), {
        label: t("Mindmap", "Connect"),
      })
    },
    [editor, map.data, presets.connector, t],
  )

  /**
   * Hands the whole map to the layout engine.
   *
   * The sizes go with it. Every node is as wide as its rendered text and the server has never seen
   * the font, so the measurements the projector already made are the only honest ones there are.
   *
   * A named arrangement is chosen and applied in one step: the server writes it onto every cluster
   * in the same batch as the moves it produced, so one undo puts back both.
   */
  const arrange = useCallback(
    (algorithm?: LayoutAlgorithm) => {
      void editor.arrange(arrangeSizes(scene), { label: t("Mindmap", "Layout") }, algorithm)
    },
    [editor, scene, t],
  )

  /** Whether Arrange now would move anything, measured exactly as the arrange it stands for. */
  const countArrange = useCallback(
    (signal: AbortSignal) => editor.countArrange(arrangeSizes(scene), signal),
    [editor, scene],
  )

  /** What the whole map looks like, as opposed to what one selected thing looks like. */
  const mapStyle = useCallback(
    (patch: Parameters<typeof op.layout>[0]) => {
      void editor.apply([op.layout(patch)], { label: t("Mindmap", "StyleMap") })
    },
    [editor, t],
  )

  /**
   * The map's palette, on the document and on every cluster that pinned one of its own.
   *
   * A cluster's template outranks the document's, so a document-only write leaves a map carrying one
   * unchanged. `palettePlan` has the rest.
   */
  const setPalette = useCallback(
    (id: string) => {
      void editor.apply(palettePlan(id, map.data?.clusters ?? []), { label: t("Mindmap", "StyleMap") })
    },
    [editor, map.data, t],
  )

  /**
   * The arrangement to show as chosen.
   *
   * Null when the clusters disagree, which they can: arrangement is a per-cluster setting and a map
   * with two trees can genuinely have one of each. Lighting the first one found would say something
   * untrue about the other.
   */
  const algorithm = useMemo((): LayoutAlgorithm | null => {
    const clusters = map.data?.clusters ?? []
    const named = new Set(clusters.map((cluster) => cluster.layoutAlgorithm).filter(Boolean))
    const only = named.size === 1 ? [...named][0] : null
    return only && (LAYOUT_ALGORITHMS as readonly string[]).includes(only)
      ? (only as LayoutAlgorithm)
      : null
  }, [map.data])

  /** What a copy or a cut would carry off, with each node's subtree under it. */
  const capture = useCallback(
    (placeAt?: Parameters<typeof captureSelection>[3], lookOf?: Parameters<typeof captureSelection>[4]) =>
      map.data && hierarchy
        ? captureSelection(map.data, hierarchy, selection.elements, placeAt, lookOf)
        : { ids: [], specs: [], links: [] },
    [hierarchy, map.data, selection],
  )

  /** Selects the copies of the nodes that were selected. */
  const selectCreated = useCallback((result: MindmapOpsResult | null | undefined) => {
    const created = pastedSelection(result?.createdIds ?? {})
    if (created.length > 0) {
      setSelection(selectElements(created))
    }
  }, [])

  /** Says when a copy, cut or duplicate had to leave shapes, text, frames, images or lines out. */
  const reportShortfall = useCallback(
    (taken: Capture) => {
      const shortfall = hierarchy
        ? copyShortfall(hierarchy, selection.elements, taken, selection.edges.size)
        : "none"
      if (shortfall !== "none") {
        toast.info(shortfall === "nothing" ? t("Mindmap", "CopyUnsupported") : t("Mindmap", "CopyNodesOnly"))
      }
    },
    [hierarchy, selection, t],
  )

  /**
   * Holds a copy of the selection. An empty selection leaves the last copy alone rather than clearing it.
   *
   * Captured where it is drawn, which a paste then moves as one piece. The absolute coordinates are
   * meaningless anywhere else, but the distances between them are the shape of the branch, and that is
   * what a paste has to arrive with.
   *
   * Each node keeps the style it is drawn with, so a copy pasted at another depth or into another
   * map still looks the same.
   */
  const copySelection = useCallback(() => {
    const taken =
      map.data && hierarchy
        ? capture(
            offsetPlacement(map.data, scene?.elements ?? [], 0, 0),
            styling ? drawnLookOf(map.data, hierarchy, styling.templates, styling.defaultId) : undefined,
          )
        : { ids: [], specs: [], links: [] }
    if (taken.specs.length > 0) {
      const first = scene?.elements.find((element) => element.id === taken.ids[0])
      const footprint: PlacedBox[] = []
      for (const id of taken.ids) {
        for (const each of [id, ...(hierarchy ? descendantsOf(hierarchy, id) : [])]) {
          const drawn = boxes.get(each)
          if (drawn) {
            footprint.push(drawn)
          }
        }
      }
      holdCopy(taken, first ? { width: first.width, height: first.height } : undefined, footprint)
    }
    reportShortfall(taken)
    return taken
  }, [boxes, capture, hierarchy, map.data, reportShortfall, scene, styling])

  /** Includes collapsed descendants removed by the server cascade. */
  const withDescendants = useCallback(
    (ids: readonly string[]): ReadonlySet<string> => {
      const reached = new Set(ids)
      if (hierarchy) {
        for (const id of ids) {
          for (const below of descendantsOf(hierarchy, id)) {
            reached.add(below)
          }
        }
      }
      return reached
    },
    [hierarchy],
  )

  const cutSelection = useCallback(() => {
    const taken = copySelection()
    // Only what the copy actually carried. A selection can hold a shape the capture left behind, and
    // a cut that took it away would be removing something nothing is holding on to.
    if (taken.ids.length > 0) {
      const detach = scene ? detachOps(scene, withDescendants(taken.ids)) : []
      void editor.apply([...detach, op.del(taken.ids)], { label: t("Mindmap", "Cut") })
    }
  }, [copySelection, editor, scene, t, withDescendants])

  /**
   * Puts the held copy down, under the selected node.
   *
   * Under rather than beside, because a mindmap is written by hanging things off other things and the
   * node you have selected is the one you are working on. With nothing selected it is centred on the
   * pointer, or on the middle of the screen when the pointer is not over the map.
   *
   * Placed here rather than left to the server for the reason a new child is, and moved as one piece
   * so the branch keeps its shape. One op for the whole thing however deep it is: the add op plants a
   * nested subtree in a single step, so a paste of forty nodes is one undo.
   */
  const pasteCopy = useCallback(async () => {
    const { specs: held, links } = heldCopy()
    if (held.length === 0) {
      return
    }
    const primary = selection.primary?.kind === "element" ? selection.primary.id : null
    const under = scene?.elements.find(
      (candidate) => candidate.id === primary && candidate.kind === "node",
    )
    const size = heldSize() ?? NEW_NODE_SIZE
    const centre = pointerOnCanvas() ?? viewportCentre()
    const at = (under ? childSpot(under.id, size) : null) ?? {
      x: Math.round(centre.x - size.width / 2),
      y: Math.round(centre.y - size.height / 2),
    }

    // Moved down as one piece until no node of it lands on a node already there.
    const anchor = captureAnchor(held)
    let placed = held
    if (anchor) {
      const dx = at.x - anchor.x
      const dy = at.y - anchor.y
      const footprint = heldFootprint()
      const landing =
        footprint.length > 0
          ? footprint.map((box) => ({ ...box, x: box.x + dx, y: box.y + dy }))
          : [{ ...at, ...size }]
      const nodes = (scene?.elements ?? []).filter((element) => element.kind === "node")
      placed = translated(held, dx, dy + stepDownClear(landing, nodes))
    }
    const result = await editor.apply(
      [op.addNodes(unpinned(placed, under !== undefined), under?.id, undefined, [...links])],
      { label: t("Mindmap", "Paste") },
    )
    selectCreated(result)
  }, [childSpot, editor, pointerOnCanvas, scene, selectCreated, selection, t, viewportCentre])

  /**
   * A second copy of the selection, a step down and to the right of the first.
   *
   * Each one is planted under the parent of what it was copied from, so a duplicated child is a
   * sibling rather than a child of itself. One op per top and one batch, because a selection can span
   * parents and an add op plants under one.
   *
   * The step is what makes it visible as a second thing. A copy sent with no coordinates would land
   * on the origin rather than beside what it came from, and one sent with the same coordinates would
   * sit exactly on top of it, which reads as nothing having happened.
   */
  const duplicateSelection = useCallback(async () => {
    if (!map.data) {
      return
    }
    const taken = capture(offsetPlacement(map.data, scene?.elements ?? [], DUPLICATE_STEP, DUPLICATE_STEP))
    reportShortfall(taken)
    if (taken.specs.length === 0) {
      return
    }
    const result = await editor.apply(
      taken.specs.map((spec, index) => {
        const parentId = hierarchy?.byId.get(taken.ids[index])?.parentId ?? undefined
        return op.addNodes(unpinned([spec], parentId !== undefined), parentId)
      }),
      { label: t("Mindmap", "Duplicate") },
    )
    selectCreated(result)
  }, [capture, editor, hierarchy, map.data, reportShortfall, scene, selectCreated, t])

  const deleteSelection = useCallback(() => {
    const ops: MindmapOp[] = []
    if (selection.elements.size > 0) {
      // Detach ends before deletion so the change remains one undo step.
      if (scene) {
        ops.push(...detachOps(scene, withDescendants([...selection.elements])))
      }
      ops.push(op.del([...selection.elements]))
    }
    for (const edgeId of selection.edges) {
      ops.push(op.unlinkEdge(edgeId))
    }
    if (ops.length > 0) {
      void editor.apply(ops, { label: t("Mindmap", "Delete") })
    }
  }, [editor, scene, selection, t, withDescendants])

  /**
   * Moves a node out one level, taking its place right after the parent it just left.
   *
   * Only a grandparent makes this a `reparent` the server can take: the op needs either an `under`
   * or an `xy`, never neither, so a depth-one node has nowhere to go without inventing a new root
   * position. The grandparent is always a strict ancestor of the node it is adopting, so this can
   * never fold a node under its own descendant.
   */
  const outdent = useCallback(
    (id: string) => {
      const grandparentId = grandparentOf(hierarchy, id)
      const parentId = hierarchy?.byId.get(id)?.parentId
      if (!grandparentId || !parentId) {
        return
      }
      void editor.apply([op.reparent(id, grandparentId, parentId)], { label: t("Mindmap", "Outdent") })
    },
    [editor, hierarchy, t],
  )

  /**
   * Restyles every selected edge in one step, and everything below it when asked.
   *
   * One op per edge, since an edge style is written to one edge at a time, but one batch: pressing
   * Dashed with four edges selected is one decision and has to be one undo, and so is pressing it
   * with a branch of forty.
   *
   * Taking a style away is a different op from setting one. The protocol merges a patch member by
   * member and reads a missing member as "leave it alone", so there is no value for "unset this";
   * clearing means sending what the edge should keep with the cleared member left out.
   */
  const styleEdges = useCallback(
    (patch: EdgeStyle, deep = false) => {
      const ids = new Set(selection.edges)
      if (ids.size === 0) {
        return
      }

      const data = map.data
      if (deep && data && hierarchy) {
        for (const id of [...ids]) {
          const edge = data.edges?.find((candidate) => candidate.id === id)
          if (edge && edgeKind(edge) === "hierarchy") {
            for (const below of hierarchyEdgesBelow(data, hierarchy, edge.toId)) {
              ids.add(below)
            }
          }
        }
      }

      const clearing = clearsAnything(patch)
      void editor.apply(
        [...ids].map((id) => {
          if (!clearing) {
            return op.setEdge(id, { style: patch })
          }
          const own = data?.edges?.find((candidate) => candidate.id === id)?.style
          return op.setEdge(id, { clear_style: true, style: restyled(own, patch) })
        }),
        { label: t("Mindmap", deep ? "StyleBranch" : "StyleEdge") },
      )
    },
    [editor, hierarchy, map.data, selection, t],
  )

  /** Restyles every selected node. The bulk form exists, so more than one is still a single op. */
  const styleNodes = useCallback(
    (patch: ElementStyle) => {
      const ids = [...selection.elements]
      if (ids.length === 0) {
        return
      }
      void editor.apply([ids.length === 1 ? op.set(ids[0], { style: patch }) : op.styleIds(ids, patch)], {
        label: t("Mindmap", "StyleNode"),
      })
    },
    [editor, selection, t],
  )

  const styleLines = useCallback(
    (patch: LinePatch) => {
      const ops: MindmapOp[] = []
      for (const id of selection.elements) {
        const element = scene?.elements.find((candidate) => candidate.id === id)
        if (!element?.line) {
          continue
        }
        ops.push(op.set(id, { content: { ...(element.content as ShapeContent), ...patch } }))
      }
      if (ops.length > 0) {
        void editor.apply(ops, { label: t("Mindmap", "StyleLine") })
      }
    },
    [editor, scene, selection, t],
  )

  /**
   * Holds every selected node where it is, or hands them all back to the layout.
   *
   * One op per node rather than a bulk form, because there is no bulk form for a pin: it is not a
   * style, and the subtree op only carries styles. A selection is what someone can point at, so the
   * batch is small even when the map is not.
   */
  const pinNodes = useCallback(
    (pinned: boolean) => {
      const ids = [...selection.elements]
      if (ids.length === 0) {
        return
      }
      void editor.apply(
        ids.map((id) => op.set(id, { pinned })),
        { label: t("Mindmap", "TogglePin") },
      )
    },
    [editor, selection, t],
  )

  /**
   * The align controls, or null when this selection is not something to line up.
   *
   * Free elements only, and two or more of them. A node's position is the layout's to decide, so a
   * branch lined up against a shape would come apart at the next arrange and the control would read
   * as broken. A selection mixing the two gets no bar rather than a bar that only moves half of what
   * is highlighted.
   */
  const align = useMemo((): AlignControl | null => {
    if (!scene || selection.elements.size < ALIGN_MIN) {
      return null
    }

    const selected: AlignCandidate[] = []
    for (const id of selection.elements) {
      const element = scene.elements.find((candidate) => candidate.id === id)
      if (!element || element.kind === "node") {
        return null
      }
      selected.push({
        id: element.id,
        x: element.x,
        y: element.y,
        width: element.width,
        height: element.height,
        members: element.kind === "frame" ? (element.content as FrameContent).childIds : undefined,
      })
    }

    return {
      canDistribute: canDistribute(selected),
      apply: (which) => {
        // One batch, so lining six things up is one press and one Ctrl+Z. Rounded for the same reason
        // a drag is: a stored coordinate is where the user put something, not a float.
        const moves = planAlign(which, selected, (id) => boxes.get(id))
        void editor.apply(moveOps(scene, moves), {
          label: t("Mindmap", which.startsWith("distribute") ? "Distribute" : "Align"),
        })
      },
    }
  }, [boxes, editor, scene, selection, t])

  /**
   * The colour control, or null when nothing coloured is selected.
   *
   * It sets the colour of what is highlighted, and nothing else. Writing every pick down the whole
   * branch a node sits in repaints its parent, its grandparent and every cousin hanging off them.
   * The subtree is reachable as an option inside the panel, and it starts at the selected node
   * rather than at the top of its branch.
   *
   * Clearing is a different op from setting. The protocol merges a patch member by member and reads
   * a missing member as "leave it alone", so there is no value meaning "unset this"; handing a node
   * back to its branch means sending what it should keep with the stroke left out. `style_subtree`
   * carries no such flag, so a deep reset is written one node at a time.
   */
  const color = useMemo((): ColorControl | null => {
    const ids = [...selection.elements]
    if (!scene || ids.length === 0) {
      return null
    }
    const primaryId = selection.primary?.kind === "element" ? selection.primary.id : ids[0]
    const element = scene.elements.find((candidate) => candidate.id === primaryId)
    if (!element) {
      return null
    }

    const children = hierarchy ? childrenIds(hierarchy, primaryId) : []
    // Read off the stored document: the scene's stroke is already resolved through the cascade, so it
    // cannot tell a colour somebody chose from one the node inherited. Auto only while every selected
    // node inherits.
    const stored = new Map(map.data?.elements?.map((candidate) => [candidate.id, candidate]))
    const inherited = ids.every((id) => stored.get(id)?.style?.stroke == null)
    return {
      slot: branchSwatchOf(element),
      color: accentOf(element),
      inherited,
      inheritedColor: inherited ? accentOf(element) : element.branchColor,
      // Only when one node is selected and there is something under it. A multi-selection can span
      // several branches, and "and everything under all of these" is not one thing to picture.
      hasSubtree: ids.length === 1 && children.length > 0,
      below: ids.length === 1 && hierarchy ? descendantsOf(hierarchy, primaryId).length : 0,
      branching: element.branchColor !== undefined,
      onPick: (token, subtree) => {
        const reached = subtree && hierarchy ? [primaryId, ...descendantsOf(hierarchy, primaryId)] : ids
        const label = t("Mindmap", subtree ? "StyleSubtree" : "StyleNode")
        if (token !== null) {
          void editor.apply(
            [
              subtree
                ? op.styleSubtree(primaryId, { stroke: token })
                : ids.length === 1
                  ? op.set(ids[0], { style: { stroke: token } })
                  : op.styleIds(ids, { stroke: token }),
            ],
            { label },
          )
          return
        }
        void editor.apply(
          reached.map((id) => {
            const own = map.data?.elements?.find((candidate) => candidate.id === id)?.style
            return op.set(id, { clear_style: true, style: restyled(own, { stroke: null }) })
          }),
          { label },
        )
      },
    }
  }, [editor, hierarchy, map.data, scene, selection, t])

  /** Whether an edge has no colour of its own, read off the stored document for the same reason. */
  const edgeInherits = useCallback(
    (edgeId: string) => map.data?.edges?.find((candidate) => candidate.id === edgeId)?.style?.color == null,
    [map.data],
  )

  /**
   * The one selected node, or null when there is not exactly one.
   *
   * Two controls hang off this, for the same reason the branch swatch does. A capture reads a
   * subtree from one root, and a kind change rewrites one node's content and may have to ask what
   * it should point at; a selection spanning several has no single answer to either.
   */
  const soleNode =
    selection.elements.size === 1 && selection.primary?.kind === "element" ? selection.primary.id : null

  /**
   * Everything the node bar's overflow menu offers.
   *
   * These are things a node is told to do rather than ways it can be styled, which is why they are
   * gathered here and not next to the style controls. Collapsing and saving a template both ask for
   * one node with something under it; the rest work on the whole selection.
   */
  const nodeActions = useMemo((): NodeActions => {
    const branchy = soleNode && hierarchy && childrenIds(hierarchy, soleNode).length > 0 ? soleNode : null
    // What a delete actually removes: the selection, plus every descendant each selected node takes
    // with it. Collapsed descendants are absent from the scene but not from the document, and a
    // delete reaches those too, so this reads the hierarchy rather than what happens to be drawn.
    const reached = reachedBySelection(hierarchy, selection.elements)
    return {
      onPin: pinNodes,
      collapse: branchy
        ? {
            collapsed: collapsed(scene, branchy),
            onToggle: () =>
              void editor.apply([op.set(branchy, { collapsed: !collapsed(scene, branchy) })], {
                label: t("Mindmap", "ToggleCollapse"),
              }),
          }
        : null,
      onSaveTemplate: soleNode ? () => setCapturing(soleNode) : null,
      onOutdent: soleNode && grandparentOf(hierarchy, soleNode) ? () => outdent(soleNode) : null,
      onDuplicate: () => void duplicateSelection(),
      onDelete: deleteSelection,
      deleteCount: reached.size,
    }
  }, [deleteSelection, duplicateSelection, editor, hierarchy, outdent, pinNodes, scene, selection, soleNode, t])

  const removeTemplate = useDeleteMindmapTemplate()

  const deleteTemplate = useCallback(
    async (template: StyleTemplate) => {
      const ok = await dialog.confirm({
        title: t("Mindmap", "DeleteTemplateTitle"),
        message: t("Mindmap", "DeleteTemplateMessage").replace("{0}", template.name),
        destructive: true,
        confirmLabel: t("Mindmap", "Delete"),
        cancelLabel: t("Mindmap", "Cancel"),
      })
      if (!ok) {
        return
      }
      try {
        await removeTemplate.mutateAsync(template.id)
      } catch (error) {
        toast.warning(t("Mindmap", "ErrorTitle"), {
          description: describeError(t, error),
        })
      }
    },
    [removeTemplate, t],
  )

  /**
   * Saving the map as a file.
   *
   * The scene rather than the document, because a picture of a map is a picture of what is on the
   * screen: a collapsed branch is not in it, and a box is the size its label came out at here. The
   * outline ignores all of that and is fetched from the server instead.
   */
  const runExport = useCallback(
    async (format: MapExportFormat, transparent: boolean, scale: ExportScale) => {
      if (!scene || !mapId) {
        return
      }
      try {
        const outcome = await exportMap(
          format,
          {
            id: mapId,
            title: map.data?.title ?? "",
            scene,
            transparent,
            save: exportSaveOptions((key) => t("Common", key)),
          },
          scale,
        )
        // Dismissing the chooser is a decision, not a result, so nothing is said about it.
        announceExport(outcome, {
          title: t("Common", "ExportCompleteTitle"),
          downloaded: t("Common", "TransferExportFinished"),
        })
      } catch (error) {
        toast.warning(t("Mindmap", "ExportFailedTitle"), {
          description: describeError(t, error),
        })
      }
    },
    [map.data?.title, mapId, scene, t],
  )

  const copyImage = useCallback(
    async (transparent: boolean, scale: ExportScale) => {
      if (!scene || !mapId) {
        return
      }
      try {
        await copyMapImage(
          {
            id: mapId,
            title: map.data?.title ?? "",
            scene,
            transparent,
            save: exportSaveOptions((key) => t("Common", key)),
          },
          scale,
        )
        toast.success(t("Mindmap", "ExportCopied"))
      } catch (error) {
        toast.warning(t("Mindmap", "ExportFailedTitle"), {
          description: describeError(t, error),
        })
      }
    },
    [map.data?.title, mapId, scene, t],
  )

  const scenePictureSize = useCallback(() => (scene ? pictureSize(scene) : null), [scene])

  const moreFormats = useCallback(() => {
    if (!mapId) {
      return
    }
    const label = map.data?.title || t("Mindmap", "UntitledMap")
    useMindmapTransfer.getState().open({ direction: "export", scope: { label, mapIds: [mapId] } })
  }, [map.data?.title, mapId, t])

  const endEdgeLabel = useCallback(
    (id: string, text: string | null): Promise<unknown> => {
      setEditingEdge(null)
      if (text === null) {
        return Promise.resolve()
      }
      const typed = text.trim()
      const edge = scene?.edges.find((candidate) => candidate.id === id)
      // An unchanged label costs no revision and no undo step. An emptied one is sent, because an
      // empty string is how the edit protocol says to take a label away.
      if (!edge || (edge.label ?? "") === typed) {
        return Promise.resolve()
      }
      return editor.apply([op.setEdge(id, { label: typed })], { label: t("Mindmap", "EditLabel") })
    },
    [editor, scene, t],
  )

  const radial = useRadialRing({
    stage,
    runtime,
    pointer,
    scene,
    document: map.data,
    selection,
    setSelection,
    refs,
    boxes,
    align,
    hasChildren: (id) => (hierarchy ? childrenIds(hierarchy, id).length > 0 : false),
    shape,
    connector: connectorStyle(presets.connector),
    editor,
    setTool,
    setShape,
    act: {
      plant: (armed, at, extra) => void plant(armed, at, extra),
      pickRef: (target, at) => setPicking({ id: null, target, at }),
      changeKind: (kind, id) => void changeKind(kind, id),
      arrange,
      group: (ids) => void group(ids),
    },
  })
  const openRing = radial.openRing

  // Selecting the match is what marks it: the ring is the canvas's one way of pointing at a node,
  // and a found node left unselected would be centred and then indistinguishable from its neighbours.
  const find = useMindmapFind({
    mapId: mapId ?? null,
    revision: map.data?.revision,
    scene,
    runtime,
    pane: stage,
    onReveal: (id) => setSelection(selectElements([id])),
  })

  /**
   * The keyboard, as the catalog defines it.
   *
   * Nothing here decides which key does what. The press is resolved to one of the module's actions
   * first and this only says what each action does, which is what makes every one of them
   * rebindable from Settings and what keeps the map's shortcuts in the one list the app shows.
   */
  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (isTyping(event.target)) {
        return
      }

      // The ring owns the keyboard while it is up. It reads its own release from the window, and
      // everything else the map answers to would be a second thing happening inside one gesture.
      if (radial.open) {
        return
      }
      // So does an open image menu, including the moment before it has taken the focus.
      if (imageMenuOpen) {
        return
      }

      if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
        if (!isChromeControl(event.target) && openImageMenu()) {
          event.preventDefault()
        }
        return
      }

      const hit = actionFor(event)
      if (!hit || !keyBelongsToMap(event.target, hit.actionId)) {
        return
      }

      // Checked before the tools, since V is both the select tool and its box.
      const mode = SELECT_MODE_OF_ACTION[hit.actionId]
      if (mode) {
        event.preventDefault()
        setTool("select")
        setSelectMode(mode)
        return
      }

      const tooled = TOOL_OF_ACTION[hit.actionId]
      if (tooled) {
        event.preventDefault()
        // A held key repeats, and a press that toggles a group would flicker it open and shut.
        if (event.repeat) {
          return
        }
        toolbar.current?.press(tooled)
        return
      }

      const primary = selection.primary?.kind === "element" ? selection.primary.id : null

      switch (hit.actionId) {
        case "mindmap.radial":
          // Hold, flick, release. Guarded on the repeat because holding a key fires it about thirty
          // times a second, and each one would reopen the ring around a pointer that had moved on.
          if (!event.repeat) {
            event.preventDefault()
            openRing(parseChord(hit.chord).key)
          }
          return

        // Tab and Enter are the outliner's two moves, and they are why a mindmap is faster to write
        // than a diagram. Both are only reached when nothing is being typed into, since the guard
        // above hands every key to the field while one is open.
        case "mindmap.add-child":
          event.preventDefault()
          if (primary) void addChild(primary)
          return
        case "mindmap.enter":
          event.preventDefault()
          if (primary && isImageSlot(scene?.elements.find((element) => element.id === primary))) {
            pickImage(primary)
          } else if (primary) {
            void addSibling(primary)
          }
          return
        case "mindmap.outdent":
          event.preventDefault()
          if (primary) outdent(primary)
          return
        case "mindmap.edit-edge-label":
          event.preventDefault()
          // A selected edge is what the label belongs to; with a node selected it is the node's own
          // text. Below the label threshold the pill is display: none, so an editor opened there
          // could never blur.
          if (selection.primary?.kind === "edge" && bandForZoom(zoom) !== "bare") {
            setEditingEdge(selection.primary.id)
          } else if (primary) {
            beginEdit(primary)
          } else {
            startRename()
          }
          return

        case "mindmap.focus-toolbar":
          event.preventDefault()
          if (isOnToolbar(event.target)) {
            focusCanvas(stage.current)
          } else {
            toolbar.current?.focus()
          }
          return

        case "mindmap.undo":
          event.preventDefault()
          editor.undo()
          return
        case "mindmap.redo":
          event.preventDefault()
          editor.redo()
          return
        case "mindmap.select-all":
          event.preventDefault()
          setSelection(selectElements(scene?.elements.map((element) => element.id) ?? []))
          return

        case "mindmap.copy":
          event.preventDefault()
          copySelection()
          return
        case "mindmap.cut":
          event.preventDefault()
          cutSelection()
          return
        case "mindmap.paste":
          event.preventDefault()
          void pasteCopy()
          return
        case "mindmap.duplicate":
          event.preventDefault()
          void duplicateSelection()
          return

        case "mindmap.delete-selection":
          event.preventDefault()
          deleteSelection()
          return
        case "mindmap.recenter":
          event.preventDefault()
          runtime.current?.fit()
          return
        case "mindmap.find":
          event.preventDefault()
          find.show()
          return
        case "mindmap.zoom-in":
          event.preventDefault()
          runtime.current?.zoomBy(ZOOM_STEP)
          return
        case "mindmap.zoom-out":
          event.preventDefault()
          runtime.current?.zoomBy(1 / ZOOM_STEP)
          return
        case "mindmap.clear-selection":
          event.preventDefault()
          if (starter) {
            closeStarter()
            return
          }
          // A gesture in progress first: Escape means "never mind this", and a drag, resize, marquee
          // or connect line half finished is the most recent thing the user asked for, same as an
          // armed tool below. Cancelling it also puts every moved element back, so the selection it
          // leaves behind is the one from before the gesture, not a half-committed one.
          runtime.current?.cancelGesture()
          // An armed tool next: Escape is "never mind", and the thing most recently asked for is
          // the thing it should take back.
          if (isOneShot(tool)) {
            setTool("select")
            return
          }
          setSelection(EMPTY_SELECTION)
          return

        default:
          return
      }
    },
    [
      actionFor,
      addChild,
      addSibling,
      beginEdit,
      copySelection,
      cutSelection,
      deleteSelection,
      duplicateSelection,
      editor,
      find,
      startRename,
      starter,
      closeStarter,
      imageMenuOpen,
      openImageMenu,
      openRing,
      outdent,
      pasteCopy,
      pickImage,
      radial.open,
      scene,
      selection,
      tool,
      zoom,
    ],
  )

  usePageKeys(onKeyDown)

  if (map.isError) {
    return <Notice icon="triangle-alert" title={t("Mindmap", "MapNotFound")} />
  }
  if (!scene) {
    return <Notice icon="loader-circle" spinning title={t("Mindmap", "Loading")} />
  }

  return (
    <div
      className="relative flex h-full min-h-0 flex-col bg-canvas"
      onKeyDown={(event) => onKeyDown(event.nativeEvent)}
      onPaste={images.onPaste}
    >
      {images.picker}

      <MapPageBar
        mapId={mapId ?? ""}
        title={map.data?.title}
        modifiedAt={map.data?.modifiedAt}
        nodeCount={nodeCount}
        linkCount={linkCount}
        editor={editor}
        rename={rename}
        onFind={find.show}
        find={find}
        styleMenu={{
          algorithm,
          onAlgorithm: arrange,
          onArrange: arrange,
          canArrange: scene.elements.length > 0,
          revision: map.data?.revision ?? 0,
          sizesKey: scene,
          countArrange,
          material: materialOf(map.data?.canvas?.edgeDefaults),
          onMaterial: (next) => mapStyle({ edge_defaults: edgeDefaultsFor(next) }),
          templates: styling?.templates ?? [],
          templateId: map.data?.canvas?.defaultTemplateId ?? styling?.defaultId ?? null,
          onTemplate: setPalette,
          builtInIds: styling?.builtInIds ?? [],
          onDeleteTemplate: (template) => void deleteTemplate(template),
          background: scene.background,
          onBackground: (next) => mapStyle({ background: next }),
        }}
        exportMenu={{
          canExport: scene.elements.length > 0,
          onExport: (format, transparent, scale) => void runExport(format, transparent, scale),
          onCopyImage: (transparent, scale) => void copyImage(transparent, scale),
          onMoreFormats: moreFormats,
          pictureSize: scenePictureSize,
        }}
      />

      {/* The toolbar and the ring float inside this, not under it, so the map keeps the whole pane. The
          mark is what a flyout measures itself against before deciding which way to open. */}
      <div
        ref={stage}
        data-mm-pane
        className="relative min-h-0 flex-1"
        onPointerMove={(event) => {
          const bounds = stage.current?.getBoundingClientRect()
          if (bounds) {
            pointer.current = { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
          }
        }}
        onPointerLeave={(event) => {
          // Chrome portalled over the map counts as leaving; the pointer is still over the pane.
          const bounds = stage.current?.getBoundingClientRect()
          const inside =
            bounds &&
            event.clientX >= bounds.left &&
            event.clientX < bounds.right &&
            event.clientY >= bounds.top &&
            event.clientY < bounds.bottom
          if (!inside) {
            pointer.current = null
          }
        }}
        onDragOver={images.onDragOver}
        onDrop={images.onDrop}
        onContextMenu={imageMenu.onContextMenu}
      >
        <ImageSlotMap.Provider value={mapId ?? ""}>
          <MindmapCanvas
            scene={scene}
            runtimeRef={runtime}
            selection={selection}
            onSelection={setSelection}
            onCommitMove={commitMove}
            onCommitResize={commitResize}
            armedShape={shape}
            selectMode={selectMode}
            onCommitRotate={commitRotate}
            onCommitLine={commitLine}
            onDraw={(drawn, line) => void draw(drawn, line)}
            onActivate={activate}
            onActivateEdge={setEditingEdge}
            onChrome={pressChrome}
            editingId={editing}
            onEditEnd={endEdit}
            editingEdgeId={editingEdge}
            onEdgeLabelEnd={endEdgeLabel}
            subtreeOf={subtreeOf}
            tool={tool}
            onPlant={(armed, at) => void plant(armed, at)}
            onGroup={(ids) => void group(ids)}
            onConnect={connect}
            onCamera={(viewport) => {
              minimapCamera.current?.(viewport)
              cameraSignal.emit()
            }}
            onCameraSettled={(viewport) => setZoom(viewport.zoom)}
            onFitClamped={() => toast.info(t("Mindmap", "FitClamped"))}
          />
        </ImageSlotMap.Provider>

        {/* Not while a label is being typed: the bar would sit over the field, and none of what it
            offers is a thing anyone reaches for mid-word. */}
        {editing === null && editingEdge === null && !imageMenu.isOpen ? (
          <DockedEdgeContext.Provider value={docked}>
            <MindmapSelectionBar
              scene={scene}
              selection={selection}
              runtime={runtime}
              pane={stage}
              onEdgeStyle={styleEdges}
              onNodeStyle={styleNodes}
              onLineStyle={styleLines}
              onEdgeLabel={setEditingEdge}
              edgeInherits={edgeInherits}
              color={color}
              align={align}
              onKind={soleNode ? (kind) => void changeKind(kind) : null}
              actions={nodeActions}
            />
          </DockedEdgeContext.Provider>
        ) : null}

        <MindmapToolbar
          tool={tool}
          onTool={setTool}
          selectMode={selectMode}
          onSelectMode={setSelectMode}
          shape={shape}
          onShape={setShape}
          nodeStyle={presets.nodeStyle}
          onNodeStyle={presets.setNodeStyle}
          connector={presets.connector}
          onConnector={presets.setConnector}
          stage={stage}
          corner={corner}
          edge={presets.edge}
          onEdge={presets.setEdge}
          onDocked={setDocked}
          keysSuspended={radial.open}
          commands={toolbar}
        />

        <MindmapViewDock
          ref={corner}
          zoom={zoom}
          onZoomBy={(factor) => runtime.current?.zoomBy(factor)}
          // Through the same anchored arithmetic every other zoom uses, so a reset lands on exactly 1
          // and leaves the middle of the view where it was.
          onZoomReset={() => runtime.current?.zoomBy(1 / (runtime.current?.viewport().zoom ?? 1))}
          onFit={() => runtime.current?.fit()}
          scene={scene}
          runtime={runtime}
          pane={stage}
          sink={minimapCamera}
          selected={selection.elements}
        />

        <FindMarks find={find} runtime={runtime} pane={stage} scene={scene} />

        {starter && starterAt ? (
          <StarterCard
            templates={styling?.templates ?? []}
            currentId={map.data?.canvas?.defaultTemplateId ?? styling?.defaultId ?? null}
            at={starterAt.at}
            pane={starterAt.pane}
            onClose={() => {
              closeStarter()
              focusCanvas(stage.current)
            }}
            onPick={(id) => {
              setPalette(id)
              closeStarter()
            }}
          />
        ) : null}

        {radial.menu}

        {imageMenu.menu}
      </div>

      {scene.elements.length === 0 ? (
        // Reachable by emptying a map, and it has to say so: an empty canvas and a broken one look
        // identical, and the one thing the user cannot tell from the outside is which they have.
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="flex flex-col items-center gap-2 text-ink-3">
            <AppIcon name="common/sitemap" size={22} />
            <p className="text-[13px]">{t("Mindmap", "MapIsEmpty")}</p>
          </div>
        </div>
      ) : null}

      <SaveTemplateDialog mapId={mapId ?? ""} rootId={capturing} onClose={closeCapture} />

      <RefPicker target={picking?.target ?? null} onPick={pickRef} onClose={() => setPicking(null)} />

      {editor.reloaded ? (
        // Said rather than swallowed, because a reload costs the undo stack. Someone who reaches for
        // Ctrl+Z after one and finds nothing there has no way to tell a lost history from a broken
        // button.
        <Pill>{t("Mindmap", "MapChangedElsewhere")}</Pill>
      ) : editor.rejected ? (
        <Pill>{t("Mindmap", "EditRejected")}</Pill>
      ) : templates.isError ? (
        // Said rather than swallowed. The map is drawn, but every node is a neutral card and every
        // branch is grey, and a map that looks like that for a reason nobody mentioned reads as a
        // rendering fault rather than as a library that could not be read.
        <Pill>{t("Mindmap", "TemplatesUnavailable")}</Pill>
      ) : null}
    </div>
  )
}

/** Every element's rendered size, as an arrange hands them to the server. */
function arrangeSizes(scene: Scene | null): Record<string, [number, number]> {
  const sizes: Record<string, [number, number]> = {}
  for (const element of scene?.elements ?? []) {
    sizes[element.id] = [element.width, element.height]
  }
  return sizes
}

function Pill({ children }: { children: React.ReactNode }) {
  return (
    <p className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-canvas px-3 py-1 text-[11.5px] text-ink-2 shadow-[0_0_0_1px_var(--line)]">
      {children}
    </p>
  )
}

function Notice({ icon, title, spinning }: { icon: string; title: string; spinning?: boolean }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 text-ink-3">
      <AppIcon name={icon} size={20} strokeWidth={1.5} className={spinning ? "animate-spin" : undefined} />
      <p className="text-[13px]">{title}</p>
    </div>
  )
}

/** Whether this node is already collapsed, so the ring's one control toggles rather than only closes. */
function collapsed(scene: { elements: readonly { id: string; collapsed?: boolean }[] } | null, id: string): boolean {
  return scene?.elements.find((element) => element.id === id)?.collapsed === true
}

/**
 * Who changed hands in a drag: what was dropped into a frame, and what was taken out of one.
 *
 * Joining asks for the whole element to be inside the frame and leaving asks for none of it to be,
 * so a member left straddling the edge stays a member and a stranger overlapping a corner does not
 * become one. Both are measured against the frame as it was drawn when the drop happened, since its
 * box comes from its members and would otherwise already have grown around whatever was let go
 * beside it.
 */
function regroupOps(scene: Scene, moves: readonly MovedElement[]): FrameOp[] {
  const frames = scene.elements.filter((element) => element.kind === "frame")
  if (frames.length === 0) {
    return []
  }

  const byId = new Map(scene.elements.map((element) => [element.id, element] as const))
  const moved = new Set(moves.map((move) => move.id))
  const memberOf = new Map<string, string>()
  for (const frame of frames) {
    for (const id of (frame.content as FrameContent).childIds ?? []) {
      if (!memberOf.has(id)) {
        memberOf.set(id, frame.id)
      }
    }
  }

  const joined = new Map<string, string[]>()
  const left = new Map<string, string[]>()
  const note = (into: Map<string, string[]>, frameId: string, id: string) => {
    const list = into.get(frameId)
    if (list) {
      list.push(id)
    } else {
      into.set(frameId, [id])
    }
  }

  for (const move of moves) {
    const element = byId.get(move.id)
    if (!element || element.kind === "frame") {
      continue
    }
    const was = memberOf.get(move.id) ?? null
    // Its frame travelled with it, which is the group being moved rather than anything leaving it.
    if (was && moved.has(was)) {
      continue
    }

    const dropped = { x: move.x, y: move.y, width: element.width, height: element.height }
    let home: SceneElement | null = null
    for (const frame of frames) {
      // Frames do not nest, so overlapping ones are the only way an element sits inside two. The
      // smaller is the one someone aimed at; the larger is the one that happens to be behind it.
      if (moved.has(frame.id) || !contains(frame, dropped)) {
        continue
      }
      if (!home || frame.width * frame.height < home.width * home.height) {
        home = frame
      }
    }

    if (home && home.id !== was) {
      note(joined, home.id, move.id)
    }
    const old = was ? byId.get(was) : null
    if (old && old.id !== home?.id && (home || !overlaps(old, dropped))) {
      note(left, old.id, move.id)
    }
  }

  const ops: FrameOp[] = []
  for (const frame of frames) {
    const add = joined.get(frame.id)
    const remove = left.get(frame.id)
    if (add || remove) {
      ops.push(op.frame(frame.id, { add, remove }))
    }
  }
  return ops
}

function contains(outer: FrameMemberBox, inner: FrameMemberBox): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  )
}

function overlaps(a: FrameMemberBox, b: FrameMemberBox): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

