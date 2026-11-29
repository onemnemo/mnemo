import { EditorState, Selection, TextSelection } from "prosemirror-state"
import type { EditorView } from "prosemirror-view"

import { insertEquation } from "@/notes/editor/atoms"
import { lineOf } from "@/notes/editor/blocks/shared"
import { editorSchema } from "@/notes/editor/schema"
import { mountEditor } from "@/notes/editor/view/mount"
import type { InlineSpan } from "@/notes/model/types"
import "@/notes/page/notes-editor.css"

import { labelPlugins } from "./label-plugins"
import "./label-editor.css"

export interface LabelEditorOptions {
  readonly mount: HTMLElement
  readonly runs: readonly InlineSpan[]
  readonly caret?: "all" | "end"
  readonly insert?: "equation"
  readonly camera?: { subscribe(listener: () => void): () => void }
  onChange(runs: InlineSpan[]): void
  onFinish(runs: InlineSpan[] | null): void
}

export interface LabelEditor {
  readonly view: EditorView
  runs(): InlineSpan[]
  placeCaretNear(point: { readonly left: number; readonly top: number }): void
  destroy(): void
}

const OWN_CHROME = ".notes-formatting-toolbar, .notes-link-flyout, .notes-equation-flyout"

function inOwnChrome(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(OWN_CHROME) !== null
}

export function openLabelEditor(options: LabelEditorOptions): LabelEditor {
  const { schema, registry, inline } = editorSchema()

  const line = schema.nodes.line.create(null, inline.toInline(options.runs, schema))
  const doc = schema.nodes.doc.create(null, schema.nodes.paragraph.create(null, line))
  const caret =
    options.caret === "end"
      ? Selection.atEnd(doc)
      : TextSelection.create(doc, 2, 2 + line.content.size)

  const runsOf = (state: EditorState): InlineSpan[] => {
    const only = state.doc.firstChild ? lineOf(state.doc.firstChild) : null
    return only ? inline.fromInline(only) : inline.fromInline(line)
  }
  const current = (): InlineSpan[] => runsOf(view.state)

  const state = EditorState.create({
    schema,
    doc,
    selection: caret,
    plugins: labelPlugins(registry, inline, {
      finish: () => options.onFinish(current()),
      abandon: () => options.onFinish(null),
    }),
  })

  const editor = mountEditor({ mount: options.mount, state, registry, editable: true })
  const { view } = editor

  view.setProps({
    dispatchTransaction(tr) {
      const next = view.state.apply(tr)
      view.updateState(next)
      if (tr.docChanged) {
        options.onChange(runsOf(next))
      }
    },
  })

  const onBlur = (event: FocusEvent): void => {
    if (inOwnChrome(event.relatedTarget)) {
      return
    }
    options.onFinish(current())
  }
  view.dom.addEventListener("blur", onBlur)

  const unsubscribe = options.camera?.subscribe(() => {
    view.dom.dispatchEvent(new Event("scroll"))
  })

  view.focus()
  if (options.insert === "equation") {
    insertEquation()(view.state, view.dispatch)
  }

  let destroyed = false
  return {
    view,
    runs: current,
    placeCaretNear(point) {
      const box = view.dom.getBoundingClientRect()
      const inside = {
        left: Math.min(Math.max(point.left, box.left + 1), box.right - 1),
        top: Math.min(Math.max(point.top, box.top + 1), box.bottom - 1),
      }
      const found = view.posAtCoords(inside)
      const pos = found ? found.pos : point.left < box.left ? Selection.atStart(view.state.doc).from : Selection.atEnd(view.state.doc).from
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)))
      view.focus()
    },
    destroy() {
      if (destroyed) {
        return
      }
      destroyed = true
      unsubscribe?.()
      view.dom.removeEventListener("blur", onBlur)
      editor.destroy()
    },
  }
}
