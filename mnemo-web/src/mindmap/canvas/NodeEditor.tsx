import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"

import { cn } from "@/lib/utils"
import type { InlineSpan } from "@/notes/model/types"

import type { FieldResult } from "../edit/label-commit"
import { opensWithEquation } from "../edit/label-intent"
import type { LabelEditor } from "../edit/label-editor"
import { contentText } from "../model/document"
import { canHoldRuns, flattenRuns, plainRuns } from "../model/runs"
import type { SceneElement } from "../model/scene"
import { bodyOf, runsOf } from "../scene/content"
import { FONTS, fontScaleOf } from "../scene/measure"
import { richBoxStyle } from "../scene/rich-box"
import { cameraSignal } from "./camera-signal"
import type { ElementBox } from "./edge-paths"
import { loadLabelEditor, loadedLabelEditor, type LabelEditorModule } from "./label-editor-chunk"
import { useFieldFlush, type FieldFlush } from "./useFieldFlush"
import { useLiveBox, type LiveResize } from "./useLiveBox"

export interface NodeEditorProps {
  element: SceneElement
  onEditEnd?: (id: string, result: FieldResult) => void | Promise<unknown>
  onEditResize?: (id: string, box: ElementBox) => void
}

export function NodeEditor(props: NodeEditorProps) {
  return canHoldRuns(props.element.content) ? <RunsField {...props} /> : <TextField {...props} />
}

function TextField({ element, onEditEnd, onEditResize }: NodeEditorProps) {
  const { text, isRoot } = element
  const body = bodyOf(element.content)
  const { finish, track } = useFieldFlush<string>(plainText(element), (value) =>
    onEditEnd?.(element.id, value === null ? null : { text: value }),
  )
  const resize = useLiveBox(element, onEditResize)

  const mount = useCallback(
    (node: HTMLTextAreaElement | null) => {
      if (!node) {
        return
      }
      node.focus({ preventScroll: true })
      node.select()
      resize(node, { text: node.value })
    },
    [resize],
  )

  return (
    <textarea
      ref={mount}
      // Overrides the pane's select-none so the caret can select what it edits.
      className={cn(
        "mm-editor block w-full select-text resize-none overflow-hidden bg-transparent outline-none",
        body === "code" && "whitespace-pre font-mono",
      )}
      defaultValue={plainText(element)}
      rows={1}
      spellCheck={false}
      style={fieldStyle(element, text.lines.length * text.lineHeight, isRoot)}
      onInput={(event) => {
        resize(event.currentTarget, { text: event.currentTarget.value })
        track(event.currentTarget.value)
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.shiftKey) {
          // A composing Enter confirms the IME candidate. Leave it alone.
          if (event.nativeEvent.isComposing) {
            return
          }
          // Enter opens a source line. Code nodes end with the modifier or Escape or a click.
          if (body === "code" && !(event.ctrlKey || event.metaKey)) {
            event.stopPropagation()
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
          return
        }
        if (event.key === "Tab") {
          event.preventDefault()
        }
      }}
      onBlur={(event) => finish(event.currentTarget.value)}
      // Stops the canvas from clearing the selection and unmounting the field.
      onPointerDown={(event) => event.stopPropagation()}
    />
  )
}

function RunsField({ element, onEditEnd, onEditResize }: NodeEditorProps) {
  // Read once because the element re-renders while the field is open.
  const opened = useRef<InlineSpan[] | null>(null)
  opened.current ??= [...(runsOf(element.content) ?? plainRuns(contentText(element.content) ?? ""))]
  const initial = opened.current

  const { finish, track } = useFieldFlush<InlineSpan[]>(initial, (value) =>
    onEditEnd?.(element.id, value === null ? null : { runs: value }),
  )
  const resize = useLiveBox(element, onEditResize)
  const [module, setModule] = useState<LabelEditorModule | null>(loadedLabelEditor)
  const typed = useRef<string | null>(null)
  // Fixed when the chunk arrives so a later render cannot reopen the editor.
  const opening = useRef<{ runs: InlineSpan[]; caret: "all" | "end" } | null>(null)

  useEffect(() => {
    if (module) {
      return
    }
    let live = true
    loadLabelEditor().then(
      (chunk) => {
        if (live) {
          setModule(chunk)
        }
      },
      // A failed chunk load leaves the textarea in place. It still commits its text.
      () => {},
    )
    return () => {
      live = false
    }
  }, [module])

  if (!module) {
    return (
      <StandInField
        element={element}
        text={flattenRuns(initial)}
        finish={finish}
        track={track}
        resize={resize}
        onType={(value) => {
          typed.current = value
        }}
        runsOf={() => (typed.current === null ? initial : plainRuns(typed.current))}
      />
    )
  }

  const carried = typed.current
  opening.current ??= {
    runs: carried === null ? initial : plainRuns(carried),
    caret: carried === null ? "all" : "end",
  }
  return (
    <RichField
      module={module}
      element={element}
      runs={opening.current.runs}
      caret={opening.current.caret}
      finish={finish}
      track={track}
      resize={resize}
    />
  )
}

function StandInField({
  element,
  text,
  finish,
  track,
  resize,
  onType,
  runsOf,
}: {
  element: SceneElement
  text: string
  finish: FieldFlush<InlineSpan[]>["finish"]
  track: FieldFlush<InlineSpan[]>["track"]
  resize: LiveResize
  onType: (value: string) => void
  runsOf: () => InlineSpan[]
}) {
  const centred = element.isRoot || element.kind === "shape"
  const mount = useCallback(
    (node: HTMLTextAreaElement | null) => {
      if (!node) {
        return
      }
      node.focus({ preventScroll: true })
      node.select()
      resize(node, { text: node.value })
    },
    [resize],
  )

  return (
    <textarea
      ref={mount}
      className="mm-editor block w-full select-text resize-none overflow-hidden bg-transparent outline-none"
      defaultValue={text}
      rows={1}
      spellCheck={false}
      style={fieldStyle(element, element.text.lines.length * element.text.lineHeight, centred)}
      onInput={(event) => {
        onType(event.currentTarget.value)
        resize(event.currentTarget, { text: event.currentTarget.value })
        track(plainRuns(event.currentTarget.value))
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.shiftKey) {
          if (event.nativeEvent.isComposing) {
            return
          }
          event.preventDefault()
          event.stopPropagation()
          finish(runsOf())
          return
        }
        if (event.key === "Escape") {
          event.stopPropagation()
          finish(null)
          return
        }
        if (event.key === "Tab") {
          event.preventDefault()
        }
      }}
      onBlur={() => finish(runsOf())}
      onPointerDown={(event) => event.stopPropagation()}
    />
  )
}

// Opened in a layout effect so StrictMode leaves nothing on the body.
function RichField({
  module,
  element,
  runs,
  caret,
  finish,
  track,
  resize,
}: {
  module: LabelEditorModule
  element: SceneElement
  runs: InlineSpan[]
  caret: "all" | "end"
  finish: FieldFlush<InlineSpan[]>["finish"]
  track: FieldFlush<InlineSpan[]>["track"]
  resize: LiveResize
}) {
  const mount = useRef<HTMLDivElement>(null)
  const open = useRef<LabelEditor | null>(null)
  const { text, padding } = element
  const centred = element.isRoot || element.kind === "shape"

  useLayoutEffect(() => {
    const host = mount.current
    if (!host) {
      return
    }
    const editor = module.openLabelEditor({
      mount: host,
      runs,
      caret,
      insert: opensWithEquation(element.id) ? "equation" : undefined,
      camera: cameraSignal,
      onChange: (next) => {
        track(next)
        resize(host, { text: flattenRuns(next), runs: next })
      },
      onFinish: (result) => {
        void finish(result)
      },
    })
    const opened = editor.runs()
    resize(host, { text: flattenRuns(opened), runs: opened })
    open.current = editor
    return () => {
      open.current = null
      editor.destroy()
    }
    // Every dependency is fixed for the field's life. The editor opens once.
  }, [module, element.id, runs, caret, finish, track, resize])

  return (
    <div
      data-mm-editor=""
      className={cn("flex min-w-0 flex-1 items-center self-stretch", centred && "justify-center")}
      style={{ padding: `${padding.y}px ${padding.x}px` }}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => {
        const editor = open.current
        if (!editor || (event.target instanceof Node && editor.view.dom.contains(event.target))) {
          return
        }
        // Keeping the default would blur the editor.
        event.preventDefault()
        editor.placeCaretNear({ left: event.clientX, top: event.clientY })
      }}
    >
      <div
        ref={mount}
        className="mm-editor inline-marks block shrink-0 select-text"
        style={{
          ...richBoxStyle({
            font: { ...FONTS[fontScaleOf(text.fontSize)], size: text.fontSize, weight: text.fontWeight, letterSpacing: text.letterSpacing },
            lineHeight: text.lineHeight,
          }),
          color: element.textColor,
          textAlign: centred ? "center" : undefined,
        }}
      />
    </div>
  )
}

function fieldStyle(element: SceneElement, height: number | undefined, centred: boolean): React.CSSProperties {
  const { text } = element
  return {
    fontSize: text.fontSize,
    fontWeight: text.fontWeight,
    lineHeight: `${text.lineHeight}px`,
    letterSpacing: text.letterSpacing,
    color: element.textColor,
    paddingLeft: element.padding.x,
    paddingRight: element.padding.x,
    height,
    textAlign: centred ? "center" : undefined,
  }
}

function plainText(element: SceneElement): string {
  return contentText(element.content) ?? element.text.lines.join(" ")
}
