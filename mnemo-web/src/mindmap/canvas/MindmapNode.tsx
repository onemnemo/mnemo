import { memo } from "react"
import "katex/dist/katex.min.css"

import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { bodyOf, imageRefOf, refGlyphOf, runsOf } from "../scene/content"
import { accentOf } from "../scene/branch"
import { FRAME_HEAD } from "../scene/project"
import { hasLineCaption, lineLabelPoint } from "../scene/element-geometry"
import { mixColor, washOf } from "../scene/tokens"
import type { FieldResult } from "../edit/label-commit"
import type { CodeContent, FrameContent } from "../model/document"
import type { ShapeContent, ShapeType } from "../model/document"
import type { SceneElement } from "../model/scene"
import type { ElementBox } from "./edge-paths"
import { ImageBody } from "./ImageBody"
import { NodeEditor } from "./NodeEditor"
import { RichLabel } from "./RichLabel"
import { ResizeHandles, RotateHandle, SelectionBox } from "./ShapeHandles"
import { ShapeLine, ShapeLineHandles } from "./ShapeLine"
import { shapePath, shapeTextInset } from "./shape-path"
import { useFieldFlush } from "./useFieldFlush"

export interface MindmapNodeProps {
  element: SceneElement
  editing?: boolean
  onEditEnd?: (id: string, result: FieldResult) => void | Promise<unknown>
  onEditResize?: (id: string, box: ElementBox) => void
}

export const MindmapNode = memo(function MindmapNode({ element, editing, onEditEnd, onEditResize }: MindmapNodeProps) {
  const t = useT()
  const { nodeShape, isRoot } = element
  const accentLine = accentOf(element)
  const wash = washOf(accentLine)

  // A frame is a region so the node body below does not apply.
  if (element.kind === "frame") {
    return <FrameBody element={element} editing={editing} onEditEnd={onEditEnd} />
  }

  // Rotation sits inside the host. The scene index keeps translations axis aligned.
  const rotor = element.kind === "shape" && !element.line
  const line = element.line
  const lineLabel = line ? lineLabelPoint(line) : null
  const resizable = isResizable(element)

  const body = (
    <>
      {line || resizable ? null : (
        <>
          <span
            className={cn(
              "pointer-events-none absolute -inset-x-1.5 -inset-y-1 rounded-[10px] transition-colors duration-100",
              "group-hover:bg-frame-hover group-data-[selected]:hidden",
              editing && "hidden",
            )}
            aria-hidden
          />
          <span
            className={cn(
              "pointer-events-none absolute -inset-x-1.5 -inset-y-1 rounded-[10px] outline-2 outline-accent",
              editing ? "block" : "hidden group-data-[selected]:block",
            )}
            aria-hidden
          />
        </>
      )}

      {line ? (
        <ShapeLine element={element} line={line} stroke={accentLine} />
      ) : element.kind === "shape" ? (
        <ShapeOutline element={element} stroke={accentLine} editing={editing} />
      ) : null}

      <div
        data-mm-line-label={line ? "" : undefined}
        className={cn(
          "flex items-center",
          line ? "absolute left-0 top-0 w-max" : "relative h-full w-full",
          line && "rounded-[6px] bg-canvas",
          line && !editing && !hasLineCaption(element) && "hidden",
          line && editing && "min-w-[56px]",
          isRoot && "justify-center",
          element.kind === "shape" && "justify-center",
          line && !editing && "pointer-events-none [&_.mm-label]:pointer-events-auto",
          line && editing && "pointer-events-auto",
          nodeShape === "pill" && "rounded-full",
          (nodeShape === "card" || nodeShape === "outline") && (isRoot ? "rounded-[14px]" : "rounded-[10px]"),
        )}
        style={{
          ...bodyStyle(element, wash, accentLine),
          ...(line && lineLabel
            ? {
                transform: `translate(${lineLabel.x}px, ${lineLabel.y}px) translate(-50%, -50%)`,
                boxShadow: editing
                  ? "0 0 0 2px var(--accent)"
                  : "0 0 0 1px var(--line-soft)",
              }
            : null),
        }}
      >
        <NodeGlyph element={element} accent={accentLine} label={t("Mindmap", "OpenRef")} />

        {element.content.$type === "task" ? (
          <span
            data-mm-chrome="task"
            className={cn(
              "mm-chrome ml-2 grid size-[13px] shrink-0 cursor-pointer place-items-center rounded-[4px]",
              "shadow-[inset_0_0_0_1.5px_currentColor]",
            )}
            style={{ color: accentLine }}
            title={t("Mindmap", "ToggleTask")}
          >
            {isDone(element) ? <AppIcon name="check" size={9} strokeWidth={2.5} /> : null}
          </span>
        ) : null}

        {editing ? (
          <NodeEditor element={element} onEditEnd={onEditEnd} onEditResize={onEditResize} />
        ) : (
          <NodeBody element={element} />
        )}

        {element.refBadge ? (
          <span
            className="mm-chrome pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full px-1.5 text-[9.5px] font-medium leading-[14px] text-canvas"
            style={{ background: accentLine ?? "var(--ink-3)" }}
          >
            {element.refBadge}
          </span>
        ) : null}

        {/* Over the source so the language name does not widen the box. */}
        {codeLanguage(element) ? (
          <span
            className="mm-chrome pointer-events-none absolute rounded-[3px] px-1 font-mono text-[9.5px] leading-[13px] text-ink-3"
            style={{
              top: element.padding.y,
              right: element.padding.x,
              background: surfaceOf(element, wash),
            }}
          >
            {codeLanguage(element)}
          </span>
        ) : null}
      </div>

      {/* After the body so the grips paint over it. */}
      {resizable ? <SelectionBox editing={editing} hover={element.kind !== "shape"} /> : null}
      {resizable && !editing ? <ResizeHandles /> : null}
      {rotor && !editing ? <RotateHandle label={t("Mindmap", "RotateHandle")} value={element.rotation ?? 0} /> : null}

      {line ? <ShapeLineHandles element={element} line={line} hidden={editing} /> : null}

      {/* The next arrange skips a pinned node. */}
      {element.kind === "node" && element.pinned ? (
        <span
          data-mm-chrome="pin"
          title={t("Mindmap", "TogglePin")}
          className="mm-chrome absolute right-px top-px grid size-4 cursor-pointer place-items-center"
        >
          <span
            className="size-[9px] rounded-full"
            style={{ background: element.textColor ?? "var(--ink)" }}
          />
        </span>
      ) : null}

      {/* Two devices changed the words at once. The mark only says so; selecting the node shows both
          versions in the bar, so it passes presses through to the node. */}
      {element.syncConflict !== undefined ? (
        <span
          role="img"
          aria-label={t("Mindmap", "SyncConflictMark")}
          className="mm-chrome pointer-events-none absolute -left-1.5 -top-1.5 grid size-4 place-items-center rounded-full bg-canvas text-tone-amber"
        >
          <AppIcon name="circle-alert" size={14} strokeWidth={2} />
        </span>
      ) : null}

      {element.hiddenCount > 0 ? (
        <span
          className="mm-chrome absolute -right-1 top-1/2 -translate-y-1/2 translate-x-full rounded-full px-1.5 text-[10px] font-medium leading-[15px] text-canvas"
          style={{ background: accentLine }}
        >
          {element.hiddenCount}
        </span>
      ) : null}
    </>
  )

  return (
    <div
      className={cn("mm-node group absolute left-0 top-0 select-none", (rotor || line) && "pointer-events-none")}
      data-mm-id={element.id}
      data-mm-line={line ? "" : undefined}
      style={{
        transform: `translate(${element.x}px, ${element.y}px)`,
        width: element.width,
        height: element.height,
        "--mm-marker": markerFill(element, wash, accentLine),
      } as React.CSSProperties}
    >
      {rotor ? (
        <div
          data-mm-rotor=""
          className="pointer-events-auto absolute inset-0"
          style={{ rotate: `${element.rotation ?? 0}deg` }}
        >
          {body}
        </div>
      ) : (
        body
      )}
    </div>
  )
})

function NodeGlyph({
  element,
  accent,
  label,
}: {
  element: SceneElement
  accent: string | undefined
  label: string
}) {
  const refGlyph = refGlyphOf(element.content)
  const glyph = element.icon ?? refGlyph
  if (!glyph) {
    return null
  }

  if (!refGlyph) {
    return <AppIcon name={glyph} size={13} strokeWidth={1.6} className="mm-chrome ml-2 shrink-0 text-ink-icon" />
  }

  return (
    <span
      data-mm-chrome="ref"
      className="mm-chrome ml-1.5 shrink-0 cursor-pointer hover:opacity-70"
      style={{ color: element.refMissing ? undefined : accent }}
      title={label}
    >
      <AppIcon
        name={glyph}
        size={14}
        strokeWidth={1.6}
        className={cn("block", element.refMissing && "text-ink-3")}
      />
    </span>
  )
}

function NodeBody({ element }: { element: SceneElement }) {
  const image = imageRefOf(element.content)
  if (image) {
    return <ImageBody
        id={element.id}
        image={image}
        slot={element.kind === "image" && !image.assetId}
        menu={element.kind === "image"}
      />
  }
  switch (bodyOf(element.content)) {
    case "code":
      return <CodeBody element={element} />
    case "rich":
      return <RichLabel element={element} runs={runsOf(element.content) ?? []} inset={labelInset(element)} />
    default:
      return <NodeLabel element={element} />
  }
}

// CSS does not wrap again because the box was measured against these breaks.
function NodeLabel({ element }: { element: SceneElement }) {
  const { text } = element
  const done = isDone(element)
  const faded = done || element.refMissing === true

  return (
    <span
      className={cn(
        "mm-label block",
        element.line ? "mx-auto w-auto" : "w-full",
        (element.isRoot || element.kind === "shape") && "text-center",
        faded && "text-ink-3",
        done && "line-through",
        element.refMissing && "italic",
      )}
      style={{
        fontSize: text.fontSize,
        fontWeight: text.fontWeight,
        lineHeight: `${text.lineHeight}px`,
        letterSpacing: text.letterSpacing,
        color: faded ? undefined : element.textColor,
        paddingLeft: element.padding.x + labelInset(element),
        paddingRight: element.padding.x + labelInset(element),
      }}
    >
      {text.lines.map((line, index) => (
        <span key={index} className="block whitespace-pre">
          {line}
        </span>
      ))}
    </span>
  )
}

function CodeBody({ element }: { element: SceneElement }) {
  const { text } = element

  return (
    <span
      className="mm-label block w-full overflow-hidden font-mono"
      style={{
        fontSize: text.fontSize,
        fontWeight: text.fontWeight,
        lineHeight: `${text.lineHeight}px`,
        color: element.textColor,
        paddingLeft: element.padding.x,
        paddingRight: element.padding.x,
      }}
    >
      {text.lines.map((line, index) => (
        <span key={index} className="block whitespace-pre">
          {line}
        </span>
      ))}
    </span>
  )
}

function isDone(element: SceneElement): boolean {
  return element.content.$type === "task" && (element.content as { done?: boolean }).done === true
}

function codeLanguage(element: SceneElement): string | null {
  if (element.content.$type !== "code") {
    return null
  }
  return (element.content as CodeContent).language?.trim() || null
}

function surfaceOf(element: SceneElement, wash: string | null): string {
  if (element.nodeShape === "pill" && wash) {
    return wash
  }
  return element.fill ?? "var(--canvas)"
}

function markerFill(
  element: SceneElement,
  wash: string | null,
  accentLine: string | undefined,
): string {
  if (element.kind === "image") {
    return "var(--line)"
  }
  if (element.kind === "text") {
    return element.textColor ?? "var(--ink-3)"
  }
  if (element.kind === "shape") {
    return element.fill ?? accentLine ?? "var(--line)"
  }

  switch (element.nodeShape) {
    case "pill":
      return wash ?? element.fill ?? accentLine ?? "var(--line)"
    // Plain and outline draw their chrome as a line. The line is the marker for root too.
    case "plain":
    case "outline":
      return accentLine ?? "var(--line)"
    default:
      return element.fill ?? (element.isRoot ? "var(--solid)" : accentLine ?? "var(--line)")
  }
}

function isResizable(element: SceneElement): boolean {
  if (element.line) {
    return false
  }
  return element.kind === "shape" || element.kind === "text" || element.kind === "image"
}

const FRAME_GRIP = 12

function FrameBody({ element, editing, onEditEnd }: MindmapNodeProps) {
  const hue = accentOf(element)
  const title = (element.content as FrameContent).title ?? ""

  return (
    <div
      className="mm-node mm-frame group pointer-events-none absolute left-0 top-0 select-none"
      data-mm-id={element.id}
      style={{
        transform: `translate(${element.x}px, ${element.y}px)`,
        width: element.width,
        height: element.height,
      }}
    >
      {/* Two borders because an inline colour would override a class that changes on selection. */}
      <span
        className="absolute inset-0 rounded-2xl border border-dashed border-line group-data-[selected]:hidden"
        style={{ borderColor: hue ? mixColor(hue, 55) : undefined }}
        aria-hidden
      />
      <span
        className="absolute inset-0 hidden rounded-2xl border border-dashed border-accent group-data-[selected]:block"
        aria-hidden
      />

      {/* Bands rather than one padded element because a child with pointer events off hands them to its parent. */}
      <span className="pointer-events-auto absolute inset-x-0 top-0" style={{ height: FRAME_HEAD }} />
      <span className="pointer-events-auto absolute bottom-0 left-0 top-0" style={{ width: FRAME_GRIP }} />
      <span className="pointer-events-auto absolute bottom-0 right-0 top-0" style={{ width: FRAME_GRIP }} />
      <span className="pointer-events-auto absolute inset-x-0 bottom-0" style={{ height: FRAME_GRIP }} />

      {editing ? (
        <FrameTitle element={element} title={title} onEditEnd={onEditEnd} />
      ) : (
        <span
          className="mm-label absolute left-3 top-[3px] text-[11px] font-medium tracking-[0.01em] text-ink-2"
          style={{ color: hue }}
        >
          {title}
          <span className="ml-1.5 text-ink-3">{element.childCount}</span>
        </span>
      )}
    </div>
  )
}

function FrameTitle({
  element,
  title,
  onEditEnd,
}: {
  element: SceneElement
  title: string
  onEditEnd?: (id: string, result: FieldResult) => void | Promise<unknown>
}) {
  const { finish, track } = useFieldFlush<string>(title, (value) =>
    onEditEnd?.(element.id, value === null ? null : { text: value }),
  )

  return (
    <input
      ref={(node) => node?.select()}
      autoFocus
      className="mm-editor pointer-events-auto absolute left-3 top-[3px] w-[60%] select-text bg-transparent text-[11px] font-medium tracking-[0.01em] text-ink outline-none"
      defaultValue={title}
      spellCheck={false}
      onChange={(event) => track(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          // A composing Enter confirms the IME candidate so it must be left alone.
          if (event.nativeEvent.isComposing) {
            return
          }
          event.preventDefault()
          event.stopPropagation()
          finish(event.currentTarget.value)
          return
        }
        if (event.key === "Escape") {
          event.stopPropagation()
          finish(null)
        }
      }}
      onBlur={(event) => finish(event.currentTarget.value)}
      onPointerDown={(event) => event.stopPropagation()}
    />
  )
}

function ShapeOutline({
  element,
  stroke,
  editing,
}: {
  element: SceneElement
  stroke: string | undefined
  editing?: boolean
}) {
  const shape = (element.content as ShapeContent).shape ?? DEFAULT_SHAPE
  const d = shapePath(shape, element.width, element.height)

  return (
    <svg
      className="pointer-events-none absolute inset-0 overflow-visible"
      width={element.width}
      height={element.height}
      aria-hidden
    >
      <path
        // Named so a live resize can redraw it.
        data-mm-shape={shape}
        d={d}
        fill={element.fill ?? "var(--canvas)"}
        stroke={stroke ?? "var(--line)"}
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
      <path
        data-mm-shape={shape}
        data-mm-shape-hover=""
        d={d}
        fill="none"
        stroke="var(--accent)"
        strokeWidth={1.5}
        strokeLinejoin="round"
        className={cn(
          "opacity-0 transition-opacity duration-100 group-hover:opacity-100 group-data-[selected]:hidden",
          editing && "hidden",
        )}
      />
    </svg>
  )
}

const DEFAULT_SHAPE: ShapeType = "rectangle"

function labelInset(element: SceneElement): number {
  if (element.kind !== "shape") {
    return 0
  }
  const shape = (element.content as ShapeContent).shape ?? DEFAULT_SHAPE
  return shapeTextInset(shape, element.width, element.height).x
}

const ROOT_LIFT = "0 1px 2px oklch(0 0 0 / 0.12), 0 4px 12px -4px oklch(0 0 0 / 0.18)"

function bodyStyle(
  element: SceneElement,
  wash: string | null,
  accentLine: string | undefined,
): React.CSSProperties {
  if (element.kind === "text" || element.kind === "shape" || element.kind === "image") {
    return {}
  }

  switch (element.nodeShape) {
    case "plain":
      return { borderBottom: `${element.underline ?? 2}px solid ${accentLine ?? "var(--line)"}` }
    case "pill":
      return {
        background: wash ?? element.fill,
        boxShadow: accentLine ? `inset 0 0 0 1px ${mixColor(accentLine, 16)}` : undefined,
      }
    case "outline":
      return { boxShadow: `inset 0 0 0 1px ${accentLine ?? "var(--line)"}` }
    default:
      if (element.isRoot) {
        return {
          background: element.fill,
          boxShadow: `0 0 0 1px ${mixColor(accentLine ?? "var(--line)", 32)}, ${ROOT_LIFT}`,
        }
      }
      return {
        background: element.fill,
        boxShadow: accentLine
          ? `0 0 0 1px ${mixColor(accentLine, 32)}, 0 1px 2px oklch(0 0 0 / 0.05)`
          : "0 0 0 1px var(--line-soft), 0 1px 2px oklch(0 0 0 / 0.05)",
      }
  }
}
