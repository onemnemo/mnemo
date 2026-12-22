import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { describeError } from "@/api/error-copy"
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
  EMPTY_CAPTURE,
  footprintOf,
  heldCopy,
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
import {
  edgeKind,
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
import { useMapExport } from "./useMapExport"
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

/** Stable so it does not reproject a scene. */
const EMPTY_TEMPLATES: MindmapTemplates = { defaultId: "", templates: [], builtInIds: [] }

const NO_SUBTREE: readonly string[] = []

const DUPLICATE_STEP = 48

/** Assumed size of a new node until the projector measures it on the next frame. */
const NEW_NODE_SIZE = { width: 68, height: 30 }

// Selection lives here since every piece of chrome depends on it.
export function MindmapRoute({ mapId }: { mapId: string | undefined }) {
  const t = useT()
  const map = useMindmap(mapId ?? null)
  const templates = useMindmapTemplates()
  // Without the loaded revision a fresh editor reads its own first notice as someone else's write.
  const editor = useMindmapEditor(mapId ?? null, map.data?.revision)
  useDrainOnExit(editor)
  const actionFor = useLocalActions("mindmap")
  const [newlyMade] = useState(() => isFresh(mapId))
  useEffect(() => () => forgetFresh(mapId), [mapId])
  const rename = useMapRename(mapId, map.data?.title, newlyMade)
  const startRename = rename.start
  const runtime = useRef<CanvasRuntime | null>(null)
  const [selection, setSelection] = useState<Selection>(EMPTY_SELECTION)
  const [editing, setEditing] = useState<string | null>(null)
  const [editingEdge, setEditingEdge] = useState<string | null>(null)
  const [tool, setTool] = useState<MindmapTool>("select")
  const [zoom, setZoom] = useState(1)
  const [shape, setShape] = useState<ShapeType>("rectangle")
  const [selectMode, setSelectMode] = useState<SelectMode>("box")
  const toolbar = useRef<ToolbarCommands>(null)
  // Tracked continuously because a key event has no position of its own.
  const pointer = useRef<Point | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const corner = useRef<HTMLDivElement>(null)
  const presets = useToolPresets()
  const [docked, setDocked] = useState<DockEdge>("bottom")
  // The canvas writes the camera here each frame so the minimap repaints without a route render.
  const minimapCamera = useRef<MinimapSink["current"]>(null)
  const blank = useRef<string | null>(null)
  /** Bumped when a label opens so a late commit cannot close the field that replaced it. */
  const editSession = useRef(0)
  const [capturing, setCapturing] = useState<string | null>(null)
  const closeCapture = useCallback(() => {
    setCapturing(null)
    // Runs after the modal has put focus back on its opener.
    setTimeout(() => focusCanvas(stage.current), 0)
  }, [])
  const [picking, setPicking] = useState<
    { id: string; target: RefTarget } | { id: null; target: RefTarget; at: Point } | null
  >(null)

  // Waits for the templates to settle and does not need them to succeed.
  const styling = templates.isPending ? null : (templates.data ?? EMPTY_TEMPLATES)

  // Note and deck references are resolved before projection. Each is laid out around its title.
  const refs = useMindmapRefs(map.data)

  // Projection waits for the fonts because a box measured in the fallback face would overlap other nodes.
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
  const exportActions = useMapExport(mapId, map.data?.title, scene)

  const { open: starter, close: closeStarter, placement: starterAt } = useStarter(newlyMade, scene, runtime, stage)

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

  // Controls would otherwise write to a map id the server no longer has.
  useEffect(() => {
    if (!editor.closed) {
      return
    }
    toast.warning(t("Mindmap", "MapDeletedElsewhere"))
    navigate("mindmap", { replace: true })
  }, [editor.closed, t])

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

      // A second batch so joining or leaving a group is its own undo step.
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
      // Rounded because a stored size is a whole number.
      const ops: MindmapOp[] = [op.set(id, { wh: [Math.round(box.width), Math.round(box.height)] })]
      // Every grip except bottom-right also moves the anchor. Size and position commit together.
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

  // Layout is freeform until Arrange so a node placed at no position ends up on the origin.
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
      const nodes = (scene?.elements ?? []).filter((element) => element.kind === "node")
      return placeChild(
        parent,
        grandparentId ? (boxes.get(grandparentId) ?? null) : null,
        siblings,
        size,
        nodes,
      )
    },
    [boxes, hierarchy, scene],
  )

  const pointerOnCanvas = useCallback((): Point | null => {
    const at = pointer.current
    const bounds = stage.current?.getBoundingClientRect()
    const canvas = runtime.current
    if (!at || !bounds || !canvas) {
      return null
    }
    return canvas.toCanvas(bounds.left + at.x, bounds.top + at.y)
  }, [])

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

  const addChild = useCallback(
    async (parentId: string) => {
      const at = childSpot(parentId)
      if (!at) {
        return
      }
      const result = await editor.apply(
        // Unpinned so an Arrange can still move the new node.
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

  const addSibling = useCallback(
    (id: string) => {
      const parentId = hierarchy?.byId.get(id)?.parentId ?? null
      return addChild(parentId ?? id)
    },
    [addChild, hierarchy],
  )

  // Returns a promise. Shutdown can await the save.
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
          // Removing the box retracts the step that created it. The pair is one undo step.
          return editor.apply([op.del([id])], { label: t("Mindmap", "Delete"), retracts: id })
        case "set": {
          // The field stays up until the document holds the committed value. The label does not flash.
          // Only this field closes. A label opened on another node stays open.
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

  const beginEdit = useCallback(
    (id: string) => {
      const content = scene?.elements.find((candidate) => candidate.id === id)?.content
      if (!content || !labelEditable(content)) {
        return
      }
      forgetOpenIntent(id)
      editSession.current += 1
      setEditing(id)
    },
    [scene],
  )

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

  // A picture's options pill selects the picture because its menu acts on it.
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

  const settleSyncConflict = useCallback(
    (id: string, choice: "other" | "keep") => {
      const other = scene?.elements.find((candidate) => candidate.id === id)?.syncConflict
      if (other === undefined) {
        return
      }
      const patch = choice === "other" ? { t: other, clear_sync_conflict: true } : { clear_sync_conflict: true }
      const label = t("Mindmap", choice === "other" ? "SyncConflictUseOther" : "SyncConflictKeep")
      void editor.apply([op.set(id, patch)], { label })
    },
    [editor, scene, t],
  )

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
        // Shown only when the node already holds an address so a guess is never filled in.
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
      // Asked for before the node exists. A closed picker leaves nothing behind.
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

  // The element is its own cluster and has no parent. A Tab child has one.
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
        setSelection(selectOnly("element", created))
        return
      }
      if (created) {
        // A shape with no label is kept. An unlabelled node is not.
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

  // The box comes from the projector's helper so the frame does not jump when a member moves.
  const group = useCallback(
    async (ids: readonly string[]) => {
      setTool("select")
      const caught = new Set(ids)
      const members: string[] = []
      const memberBoxes: FrameMemberBox[] = []
      // Walked in document order. The member list matches the map.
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
        // An unnamed group stays a group so no step is retracted.
        setSelection(selectOnly("element", created))
        setEditing(created)
      }
    },
    [editor, scene, t],
  )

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

  // The server has never seen the font so the projector's measurements are the only accurate ones.
  // A named arrangement is one batch so one undo reverts both.
  const arrange = useCallback(
    (algorithm?: LayoutAlgorithm) => {
      void editor.arrange(arrangeSizes(scene), { label: t("Mindmap", "Layout") }, algorithm)
    },
    [editor, scene, t],
  )

  const countArrange = useCallback(
    (signal: AbortSignal) => editor.countArrange(arrangeSizes(scene), signal),
    [editor, scene],
  )

  const mapStyle = useCallback(
    (patch: Parameters<typeof op.layout>[0]) => {
      void editor.apply([op.layout(patch)], { label: t("Mindmap", "StyleMap") })
    },
    [editor, t],
  )

  // A cluster's template outranks the document's so a document-only write leaves the map unchanged.
  const setPalette = useCallback(
    (id: string) => {
      void editor.apply(palettePlan(id, map.data?.clusters ?? []), { label: t("Mindmap", "StyleMap") })
    },
    [editor, map.data, t],
  )

  // Arrangement is set per cluster so lighting the first one found would misstate the others.
  const algorithm = useMemo((): LayoutAlgorithm | null => {
    const clusters = map.data?.clusters ?? []
    const named = new Set(clusters.map((cluster) => cluster.layoutAlgorithm).filter(Boolean))
    const only = named.size === 1 ? [...named][0] : null
    return only && (LAYOUT_ALGORITHMS as readonly string[]).includes(only)
      ? (only as LayoutAlgorithm)
      : null
  }, [map.data])

  const capture = useCallback(
    (placeAt?: Parameters<typeof captureSelection>[3], lookOf?: Parameters<typeof captureSelection>[4]) =>
      map.data && hierarchy
        ? captureSelection(map.data, hierarchy, selection.elements, placeAt, lookOf)
        : EMPTY_CAPTURE,
    [hierarchy, map.data, selection],
  )

  const selectCreated = useCallback((result: MindmapOpsResult | null | undefined) => {
    const created = pastedSelection(result?.createdIds ?? {})
    if (created.length > 0) {
      setSelection(selectElements(created))
    }
  }, [])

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

  // Positions are kept relative to each other so a paste keeps the branch shape.
  const copySelection = useCallback(() => {
    const taken = capture(
      map.data ? offsetPlacement(map.data, scene?.elements ?? [], 0, 0) : undefined,
      map.data && hierarchy && styling ? drawnLookOf(map.data, hierarchy, styling.templates, styling.defaultId) : undefined,
    )
    if (taken.specs.length > 0) {
      const first = scene?.elements.find((element) => element.id === taken.ids[0])
      holdCopy({
        specs: taken.specs,
        links: taken.links,
        size: first ? { width: first.width, height: first.height } : null,
        footprint: hierarchy ? footprintOf(taken.ids, hierarchy, boxes) : [],
      })
    }
    reportShortfall(taken)
    return taken
  }, [boxes, capture, hierarchy, map.data, reportShortfall, scene, styling])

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
    // A shape the capture left out is not held anywhere so it stays.
    if (taken.ids.length > 0) {
      const detach = scene ? detachOps(scene, withDescendants(taken.ids)) : []
      void editor.apply([...detach, op.del(taken.ids)], { label: t("Mindmap", "Cut") })
    }
  }, [copySelection, editor, scene, t, withDescendants])

  // One op covers the whole paste so it is one undo step.
  const pasteCopy = useCallback(async () => {
    const { specs: held, links, size: heldSize, footprint } = heldCopy()
    if (held.length === 0) {
      return
    }
    const primary = selection.primary?.kind === "element" ? selection.primary.id : null
    const under = scene?.elements.find(
      (candidate) => candidate.id === primary && candidate.kind === "node",
    )
    const size = heldSize ?? NEW_NODE_SIZE
    const centre = pointerOnCanvas() ?? viewportCentre()
    const at = (under ? childSpot(under.id, size) : null) ?? {
      x: Math.round(centre.x - size.width / 2),
      y: Math.round(centre.y - size.height / 2),
    }

    const anchor = captureAnchor(held)
    let placed = held
    if (anchor) {
      const dx = at.x - anchor.x
      const dy = at.y - anchor.y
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

  // Each copy goes under the parent of its original so a duplicated child stays a sibling.
  // At the same spot the copy would look as if nothing happened.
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
      // Detach ends before deleting. The whole change is one undo step.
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

  // A grandparent is the target so a depth-one node cannot be outdented.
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

  // Clearing sends the style that remains because a missing member is left alone.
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

  // One op per node since there is no bulk form for a pin.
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

  // Only free elements can be aligned since a node's position belongs to the layout.
  // A mixed selection gets no bar since the bar would move only part of it.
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
        // One batch so the whole alignment is one undo step. Rounded because a stored coordinate is whole.
        const moves = planAlign(which, selected, (id) => boxes.get(id))
        void editor.apply(moveOps(scene, moves), {
          label: t("Mindmap", which.startsWith("distribute") ? "Distribute" : "Align"),
        })
      },
    }
  }, [boxes, editor, scene, selection, t])

  // It sets the selected nodes only since a whole branch would repaint its parent and cousins too.
  // The subtree op has no clear flag so a deep reset is per node.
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
    // Read from the stored document. The scene's stroke is already resolved and hides inherited colours.
    const stored = new Map(map.data?.elements?.map((candidate) => [candidate.id, candidate]))
    const inherited = ids.every((id) => stored.get(id)?.style?.stroke == null)
    return {
      slot: branchSwatchOf(element),
      color: accentOf(element),
      inherited,
      inheritedColor: inherited ? accentOf(element) : element.branchColor,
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

  const edgeInherits = useCallback(
    (edgeId: string) => map.data?.edges?.find((candidate) => candidate.id === edgeId)?.style?.color == null,
    [map.data],
  )

  const soleNode =
    selection.elements.size === 1 && selection.primary?.kind === "element" ? selection.primary.id : null

  const nodeActions = useMemo((): NodeActions => {
    const branchy = soleNode && hierarchy && childrenIds(hierarchy, soleNode).length > 0 ? soleNode : null
    // The delete count includes collapsed descendants. They exist only in the document.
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

  const endEdgeLabel = useCallback(
    (id: string, text: string | null): Promise<unknown> => {
      setEditingEdge(null)
      if (text === null) {
        return Promise.resolve()
      }
      const typed = text.trim()
      const edge = scene?.edges.find((candidate) => candidate.id === id)
      // An emptied label is sent because an empty string removes it.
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

  const find = useMindmapFind({
    mapId: mapId ?? null,
    revision: map.data?.revision,
    scene,
    runtime,
    pane: stage,
    onReveal: (id) => setSelection(selectElements([id])),
  })

  // Each press resolves to a catalog action so every shortcut stays rebindable from Settings.
  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (isTyping(event.target)) {
        return
      }

      // The ring reads its own release from the window. The map ignores keys while it is open.
      if (radial.open) {
        return
      }
      // An open image menu also takes the keys even before it has focus.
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

      // Checked before the tools. V is both the select tool and its box.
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
        // Repeats are ignored since a toggling key would flicker on and off.
        if (event.repeat) {
          return
        }
        toolbar.current?.press(tooled)
        return
      }

      const primary = selection.primary?.kind === "element" ? selection.primary.id : null

      switch (hit.actionId) {
        case "mindmap.radial":
          // Repeats are ignored since a held key would reopen the ring.
          if (!event.repeat) {
            event.preventDefault()
            openRing(parseChord(hit.chord).key)
          }
          return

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
          // Below the label threshold the pill is hidden so an editor opened there could never lose focus.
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
          // A gesture in progress is cancelled first so the elements it moved are restored.
          runtime.current?.cancelGesture()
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
        editor={editor}
        rename={rename}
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
          ...exportActions,
        }}
      />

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
          // Chrome portalled over the map is not a leave. Check whether the pointer is still inside.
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
              onSyncConflict={settleSyncConflict}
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
        // Shown because a reload clears the undo stack. An empty Ctrl+Z needs an explanation.
        <Pill>{t("Mindmap", "MapChangedElsewhere")}</Pill>
      ) : editor.rejected ? (
        <Pill>{t("Mindmap", "EditRejected")}</Pill>
      ) : templates.isError ? (
        // Shown because the map draws unstyled without its templates. That would look like a fault.
        <Pill>{t("Mindmap", "TemplatesUnavailable")}</Pill>
      ) : null}
    </div>
  )
}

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

function collapsed(scene: { elements: readonly { id: string; collapsed?: boolean }[] } | null, id: string): boolean {
  return scene?.elements.find((element) => element.id === id)?.collapsed === true
}

// Leaving needs none of the element inside. Measure against the frame as drawn before the drop.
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
    // Its frame moved with it. The member is not leaving the frame.
    if (was && moved.has(was)) {
      continue
    }

    const dropped = { x: move.x, y: move.y, width: element.width, height: element.height }
    let home: SceneElement | null = null
    for (const frame of frames) {
      // Frames do not nest. An element can sit inside two only where they overlap.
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

