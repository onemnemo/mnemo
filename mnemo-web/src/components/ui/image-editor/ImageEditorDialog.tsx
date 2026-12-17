import { useCallback, useEffect, useRef, useState, type DragEvent, type ClipboardEvent } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"
import { Button } from "@/components/ui/button"
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/ui/menu"
import { Modal } from "@/components/ui/modal"
import { MODAL_MENU_CLASS } from "@/components/ui/modal-menu"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { CropFrame } from "./CropFrame"
import { isWholeCrop } from "./geometry"
import { fitRect, fromImageCrop, reshape, sameRect, toImageCrop, type Rect } from "./frame"
import { ACCEPTED_IMAGE_TYPES, firstImageFile, imageFileProblem } from "./source"
import { ownSourceUrl, type ImageEditRequest, type ImageEditResult } from "./store"

interface AspectPreset {
  id: string
  labelKey: string
  icon: IconName
  /** Null is a free frame. Original takes the picture's own shape. */
  ratio: number | "original" | null
}

const ASPECT_PRESETS: readonly AspectPreset[] = [
  { id: "free", labelKey: "ImageEditorAspectFree", icon: "square-dashed", ratio: null },
  { id: "original", labelKey: "ImageEditorAspectOriginal", icon: "image", ratio: "original" },
  { id: "square", labelKey: "ImageEditorAspectSquare", icon: "square", ratio: 1 },
  { id: "four-three", labelKey: "ImageEditorAspect43", icon: "rectangle-horizontal", ratio: 4 / 3 },
  { id: "three-two", labelKey: "ImageEditorAspect32", icon: "rectangle-horizontal", ratio: 3 / 2 },
  { id: "sixteen-nine", labelKey: "ImageEditorAspect169", icon: "rectangle-horizontal", ratio: 16 / 9 },
]

const ASPECT_EPSILON = 1e-6

interface Source {
  ratio: number
  width: number
  height: number
}

export function ImageEditorDialog({
  request,
  onSettle,
}: {
  request: ImageEditRequest
  onSettle: (result: ImageEditResult | null) => void
}) {
  const t = useT()
  const notes = useCallback((key: string) => t("NotesEditor", key), [t])

  // A bad aspect from a caller falls through to the free frame so the dialog never wedges.
  const locked = typeof request.aspect === "number" && Number.isFinite(request.aspect) && request.aspect > 0
  const baseShape = locked ? (request.aspect as number) : null

  const [src, setSrc] = useState<string | undefined>(request.src)
  const [file, setFile] = useState<File | null>(null)
  const [source, setSource] = useState<Source | null>(null)
  const [shape, setShape] = useState<number | null>(baseShape)
  const [rect, setRect] = useState<Rect | null>(null)
  const [over, setOver] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)

  const picker = useRef<HTMLInputElement>(null)
  const body = useRef<HTMLDivElement>(null)
  // A stored crop applies to the picture it was made on, not to a file dropped in its place.
  const storedCrop = useRef(request.crop ?? null)

  useEffect(() => {
    if (!src) {
      setSource(null)
      return
    }
    let live = true
    const probe = new Image()
    probe.onload = () => {
      if (!live) return
      const width = probe.naturalWidth
      const height = probe.naturalHeight
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        setProblem("ImageEditorLoadFailed")
        return
      }
      const ratio = width / height
      setSource({ ratio, width, height })
      const stored = storedCrop.current
      // A crop saved at one of the fixed shapes reopens in that shape rather than as a free frame.
      const presetShape = (preset: AspectPreset) => (preset.ratio === "original" ? ratio : preset.ratio)
      const match =
        stored && !isWholeCrop(stored)
          ? ASPECT_PRESETS.find((preset) => {
              const value = presetShape(preset)
              return value != null && Math.abs(value - stored.aspect) < ASPECT_EPSILON
            })
          : undefined
      const reopened = baseShape ?? (match ? presetShape(match) : null)
      setShape(reopened)
      setRect(stored ? reshape(fromImageCrop(stored), ratio, reopened) : fitRect(ratio, baseShape))
      setProblem(null)
    }
    probe.onerror = () => {
      if (live) setProblem("ImageEditorLoadFailed")
    }
    probe.src = src
    return () => {
      live = false
    }
  }, [src, baseShape])

  // Focus moves in on open or the editor underneath claims the paste and inserts a stray block.
  useEffect(() => {
    body.current?.focus()
  }, [])

  const take = useCallback(
    (files: FileList | null | undefined) => {
      const picked = firstImageFile(files)
      if (!picked) return
      const trouble = imageFileProblem(picked)
      if (trouble) {
        setProblem(trouble)
        return
      }
      setProblem(null)
      storedCrop.current = null
      setShape(baseShape)
      setRect(null)
      setSource(null)
      setSrc(ownSourceUrl(picked))
      setFile(picked)
    },
    [baseShape],
  )

  // Capture phase so this runs before the notes editor paste handler. The dialog has no text input to steal from.
  useEffect(() => {
    const onDocumentPaste = (event: globalThis.ClipboardEvent) => {
      const files = event.clipboardData?.files
      if (!files || files.length === 0) return
      event.preventDefault()
      event.stopPropagation()
      take(files)
    }
    document.addEventListener("paste", onDocumentPaste, true)
    return () => {
      document.removeEventListener("paste", onDocumentPaste, true)
    }
  }, [take])

  const ready = src != null && source != null && rect != null
  const dirty = ready && !(shape === baseShape && sameRect(rect, fitRect(source.ratio, baseShape)))

  const shapeOfPreset = (preset: AspectPreset): number | null =>
    preset.ratio === "original" ? (source?.ratio ?? null) : preset.ratio

  const activePreset =
    shape == null
      ? ASPECT_PRESETS[0]
      : ASPECT_PRESETS.find((preset) => {
          const value = shapeOfPreset(preset)
          return value != null && Math.abs(value - shape) < ASPECT_EPSILON
        })

  function choosePreset(preset: AspectPreset) {
    if (!source || !rect) return
    const next = shapeOfPreset(preset)
    setShape(next)
    setRect(reshape(rect, source.ratio, next))
  }

  function confirm() {
    if (!ready) return
    onSettle({ file, crop: toImageCrop(rect, source.ratio) })
  }

  // A count rather than a boolean because leave then enter fires between stage and footer. A boolean would flicker.
  const surface = {
    onDragEnter: (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault()
      setOver((count) => count + 1)
    },
    onDragOver: (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault()
    },
    onDragLeave: () => {
      setOver((count) => Math.max(0, count - 1))
    },
    onDrop: (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault()
      setOver(0)
      take(event.dataTransfer.files)
    },
    // On this subtree so the editor's clipboard plugin cannot claim the paste.
    onPaste: (event: ClipboardEvent<HTMLDivElement>) => {
      const files = event.clipboardData.files
      if (files.length === 0) return
      event.preventDefault()
      take(files)
    },
  }

  const cancel = (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => {
        onSettle(null)
      }}
    >
      {t("Common", "Cancel")}
    </Button>
  )

  return (
    <Modal
      open
      size="xl"
      onClose={() => {
        onSettle(null)
      }}
      title={request.title}
      closeLabel={t("Common", "Close")}
      surface={surface}
      footer={
        src == null ? (
          <div className="ml-auto">{cancel}</div>
        ) : (
          <>
            <div className="flex items-center gap-2">
              {!locked && (
                <Menu>
                  <MenuTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!ready}
                      aria-label={`${notes("ImageEditorAspect")}: ${activePreset ? notes(activePreset.labelKey) : ""}`}
                      icon={<AppIcon name={activePreset?.icon ?? "crop"} size={14} strokeWidth={1.8} />}
                      trailing={<AppIcon name="common/chevron-down" size={12} className="text-ink-3" />}
                    >
                      {activePreset ? notes(activePreset.labelKey) : notes("ImageEditorAspect")}
                    </Button>
                  </MenuTrigger>
                  <MenuContent className={MODAL_MENU_CLASS} side="top">
                    <MenuRadioGroup value={activePreset?.id ?? ""} onValueChange={() => undefined}>
                      {ASPECT_PRESETS.map((preset) => (
                        <MenuRadioItem
                          key={preset.id}
                          value={preset.id}
                          icon={preset.icon}
                          onSelect={() => {
                            choosePreset(preset)
                          }}
                        >
                          {notes(preset.labelKey)}
                        </MenuRadioItem>
                      ))}
                    </MenuRadioGroup>
                  </MenuContent>
                </Menu>
              )}
              <Button
                variant="ghost"
                size="sm"
                icon={<AppIcon name="rotate-ccw" size={14} strokeWidth={1.8} />}
                disabled={!dirty}
                onClick={() => {
                  if (!source) return
                  setShape(baseShape)
                  setRect(fitRect(source.ratio, baseShape))
                }}
              >
                {notes("ImageEditorReset")}
              </Button>
            </div>
            <div className="flex items-center gap-2">
              {cancel}
              <Button size="sm" disabled={!ready} onClick={confirm}>
                {request.confirm ?? t("Common", "Save")}
              </Button>
            </div>
          </>
        )
      }
    >
      <div ref={body} tabIndex={-1} className="flex min-w-0 flex-1 flex-col gap-3 px-5 pb-4 pt-1 outline-none">
        <div className="relative flex min-h-0 flex-1 flex-col">
          {ready ? (
            <CropFrame
              src={src}
              ratio={source.ratio}
              natural={source}
              rect={rect}
              shape={shape}
              onRect={setRect}
              label={notes("ImageEditorStageLabel")}
            />
          ) : (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 rounded-lg bg-crop-empty">
              {over > 0 ? null : src && problem == null ? (
                <p className="text-[13px] text-ink-3">{notes("ImageEditorReading")}</p>
              ) : (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    icon={<AppIcon name="image-plus" size={14} strokeWidth={1.8} />}
                    onClick={() => {
                      picker.current?.click()
                    }}
                  >
                    {notes("ImageEditorChoose")}
                  </Button>
                  <p className="text-[11.5px] text-ink-3">{notes("ImageEditorDropHint")}</p>
                </>
              )}
            </div>
          )}

          {over > 0 && (
            <div
              className={cn(
                "animate-fade-in pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2",
                "rounded-lg bg-[color-mix(in_srgb,var(--accent)_12%,var(--crop-empty))] shadow-[inset_0_0_0_1px_var(--accent)]",
              )}
            >
              <AppIcon name="image-plus" size={20} strokeWidth={1.7} className="text-accent-ink" />
              <p className="text-[13px] font-medium text-ink">{notes("ImageEditorDropToUse")}</p>
            </div>
          )}
        </div>

        {problem && <p className="text-[11.5px] text-danger">{notes(problem)}</p>}

        <input
          ref={picker}
          type="file"
          accept={ACCEPTED_IMAGE_TYPES}
          hidden
          onChange={(event) => {
            take(event.target.files)
            // Cleared so choosing the same file twice in a row still fires a change.
            event.target.value = ""
          }}
        />
      </div>
    </Modal>
  )
}
