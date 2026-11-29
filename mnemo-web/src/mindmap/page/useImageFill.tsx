import { useCallback, useEffect, useRef, type ClipboardEvent, type DragEvent } from "react"

import { describeError } from "@/api/error-copy"
import { useT } from "@/i18n/useT"
import { toast } from "@/stores/toast"

import { IMAGE_ACCEPT, imageFilesOf, measureImageFile, uploadMindmapImage } from "../assets"
import { imageSlotOf, pruneImageSlots, setImageSlot } from "../canvas/image-slots"
import type { CanvasRuntime } from "../canvas/runtime"
import type { MindmapEditor } from "../edit/useMindmapEditor"
import { selectOnly, type Selection } from "../interaction/selection"
import { op } from "../model/ops"
import type { Point, Scene } from "../model/scene"
import { fileFromImageUrl, imageUrlOf, mayCarryImage } from "./dropped-image"
import { isImageSlot, refitImage, slotAt, type Box } from "./image-fill"
import { isTyping } from "./route-guards"

const IMAGE_STEP = 16

interface ImageFillHost {
  readonly mapId: string
  readonly editor: MindmapEditor
  readonly scene: Scene | null
  readonly selection: Selection
  readonly setSelection: (next: Selection) => void
  readonly runtime: { readonly current: CanvasRuntime | null }
  readonly viewportCentre: () => Point
}

export function useImageFill({ mapId, editor, scene, selection, setSelection, runtime, viewportCentre }: ImageFillHost) {
  const t = useT()
  const input = useRef<HTMLInputElement>(null)
  const pickingFor = useRef<string | null>(null)
  // Read again when an upload ends because the placeholder may have changed.
  const latest = useRef(scene)
  useEffect(() => {
    latest.current = scene
  }, [scene])

  useEffect(() => {
    if (!scene) {
      return
    }
    const slots = new Set(scene.elements.filter(isImageSlot).map((element) => element.id))
    pruneImageSlots(mapId, (id) => slots.has(id))
  }, [mapId, scene])

  useEffect(() => () => pruneImageSlots(mapId, () => false), [mapId])

  const failed = useCallback(
    (error: unknown) => {
      toast.warning(t("Mindmap", "ErrorTitle"), { description: describeError(t, error) })
    },
    [t],
  )

  const placeImages = useCallback(
    async (files: readonly File[], at: Point, from: "centre" | "left" = "centre") => {
      let left: number | null = from === "left" ? at.x : null
      for (const file of files) {
        try {
          const [asset, [width, height]] = await Promise.all([uploadMindmapImage(file), measureImageFile(file)])
          const x = left ?? at.x - width / 2
          const result = await editor.apply(
            [
              op.addElement(
                "image",
                Math.round(x),
                Math.round(at.y - height / 2),
                { $type: "canvasImage", assetId: asset.assetId },
                { ref: "n", wh: [width, height] },
              ),
            ],
            { label: t("Mindmap", "ToolImage") },
          )
          const created = result?.createdIds?.n
          if (created) {
            setSelection(selectOnly("element", created))
          }
          left = x + width + IMAGE_STEP
        } catch (error) {
          // The rest are skipped because the same error would likely stop them too.
          failed(error)
          return
        }
      }
    },
    [editor, failed, setSelection, t],
  )

  const fillWith = useCallback(
    async (id: string, files: () => Promise<readonly File[]>) => {
      if (!isImageSlot(latest.current?.elements.find((element) => element.id === id))) {
        return
      }
      if (imageSlotOf(mapId, id) === "uploading") {
        return
      }
      setImageSlot(mapId, id, "uploading")

      let list: readonly File[]
      try {
        list = await files()
      } catch {
        setImageSlot(mapId, id, "idle")
        toast.warning(t("Mindmap", "ImageDropFromPage"))
        return
      }
      if (list.length === 0) {
        setImageSlot(mapId, id, "idle")
        return
      }

      let box: Box
      try {
        const [asset, size] = await Promise.all([uploadMindmapImage(list[0]), measureImageFile(list[0])])
        const current = latest.current
        const slot = current?.elements.find((element) => element.id === id)
        const refit =
          current && isImageSlot(slot) ? refitImage(current, id, { $type: "canvasImage", assetId: asset.assetId }, size) : null
        setImageSlot(mapId, id, "idle")
        if (!refit) {
          return
        }
        await editor.apply(refit.ops, { label: t("Mindmap", "ToolImage") })
        box = refit.box
      } catch (error) {
        setImageSlot(mapId, id, "failed")
        failed(error)
        return
      }

      if (list.length > 1) {
        await placeImages(list.slice(1), { x: box.x + box.width + IMAGE_STEP, y: box.y + box.height / 2 }, "left")
      }
    },
    [editor, failed, mapId, placeImages, t],
  )

  const pick = useCallback(
    (id: string) => {
      if (imageSlotOf(mapId, id) === "uploading") {
        return
      }
      pickingFor.current = id
      input.current?.click()
    },
    [mapId],
  )

  const onDragOver = useCallback((event: DragEvent) => {
    // A dropped link that is not a picture is refused here. The webview must not navigate to it.
    if (!event.defaultPrevented && !inLabelField(event.target) && mayCarryImage([...event.dataTransfer.types])) {
      event.preventDefault()
      event.dataTransfer.dropEffect = "copy"
    }
  }, [])

  const onDrop = useCallback(
    (event: DragEvent) => {
      if (event.defaultPrevented || inLabelField(event.target) || !mayCarryImage([...event.dataTransfer.types])) {
        return
      }
      event.preventDefault()
      const at = runtime.current?.toCanvas(event.clientX, event.clientY) ?? viewportCentre()
      const slot = scene ? slotAt(scene, at) : null
      if (slot && imageSlotOf(mapId, slot.id) === "uploading") {
        return
      }

      // Read at once. Drag data is gone after the drop event returns.
      const dropped = imageFilesOf(event.dataTransfer)
      const url = dropped.length > 0 ? null : imageUrlOf(event.dataTransfer)
      if (dropped.length === 0 && !url) {
        return
      }
      const files = async (): Promise<readonly File[]> =>
        dropped.length > 0 ? dropped : [await fileFromImageUrl(url ?? "", t("Mindmap", "RadialImage"))]

      if (slot) {
        void fillWith(slot.id, files)
        return
      }
      files().then(
        (list) => placeImages(list, at),
        () => toast.warning(t("Mindmap", "ImageDropFromPage")),
      )
    },
    [fillWith, mapId, placeImages, runtime, scene, t, viewportCentre],
  )

  const onPaste = useCallback(
    (event: ClipboardEvent) => {
      if (isTyping(event.target)) {
        return
      }
      const files = imageFilesOf(event.clipboardData)
      if (files.length === 0) {
        return
      }
      event.preventDefault()
      const only = selection.elements.size === 1 ? [...selection.elements][0] : null
      const slot = only ? scene?.elements.find((element) => element.id === only) : null
      void (isImageSlot(slot) ? fillWith(slot.id, async () => files) : placeImages(files, viewportCentre()))
    },
    [fillWith, placeImages, scene, selection, viewportCentre],
  )

  const picker = (
    <input
      ref={input}
      type="file"
      accept={IMAGE_ACCEPT}
      multiple
      className="hidden"
      onChange={(event) => {
        const files = Array.from(event.target.files ?? [])
        const id = pickingFor.current
        pickingFor.current = null
        // Cleared first. Picking the same file again still fires a change event.
        event.target.value = ""
        if (id && files.length > 0) {
          void fillWith(id, async () => files)
        }
      }}
    />
  )

  return { picker, pick, onDragOver, onDrop, onPaste }
}

function inLabelField(target: EventTarget | null): boolean {
  return isTyping(target) || (target as Element | null)?.closest?.("[data-mm-editor]") != null
}
