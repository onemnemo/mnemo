import { createRoot } from "react-dom/client"
import { Plugin, PluginKey } from "prosemirror-state"
import type { EditorView } from "prosemirror-view"

import { canTypeAt } from "../commands/caret-block"
import { liveChordMatches } from "../commands/live-chord"
import { openTransientFocus } from "../focus"
import { caretRect } from "../floating/caret-rect"
import type { Rect } from "../floating/position"
import { asOwnUndoStep } from "../history"
import { OPEN_SYMBOL_PICKER } from "../slash"
import type { SymbolPickerRequest } from "../slash/run-row"
import type { SymbolEntry } from "./catalog"
import { readRecentSymbols, rememberSymbol } from "./recent"
import { SymbolPicker } from "./SymbolPicker"

export const SYMBOL_PICKER_ACTION = "editor.symbols.picker"
const DEFAULT_CHORD = "Primary+Shift+D8"

const NO_RECT: Rect = { top: 0, bottom: 0, left: 0, right: 0 }

const open = new WeakMap<EditorView, (defer?: boolean) => void>()

export interface SymbolPickerOptions {
  readonly anchor?: Rect
  readonly prepare?: SymbolPickerRequest["prepare"]
}

export function openSymbolPicker(view: EditorView, options: SymbolPickerOptions = {}): boolean {
  if (!options.prepare && !canTypeAt(view.state)) return false
  open.get(view)?.()

  const scope = openTransientFocus(view)
  const container = document.createElement("div")
  document.body.appendChild(container)
  const root = createRoot(container)
  let closed = false
  let prepare = options.prepare

  const close = (defer = false) => {
    if (closed) return
    closed = true
    // Unmount is deferred during teardown because it can run mid render.
    container.remove()
    if (defer) queueMicrotask(() => root.unmount())
    else root.unmount()
    if (open.get(view) === dismiss) open.delete(view)
  }
  function dismiss(defer = false) {
    if (closed) return
    close(defer)
    scope.release()
  }

  const pick = (entry: SymbolEntry, keepOpen: boolean) => {
    const base = prepare ? prepare(view.state) : view.state.tr
    prepare = undefined
    if (!base) return
    view.dispatch(asOwnUndoStep(base.insertText(entry.char)))
    rememberSymbol(entry.name)
    if (keepOpen) return
    close()
    scope.release()
    view.focus()
  }
  const cancel = () => {
    if (closed) return
    close()
    scope.restore()
  }

  open.set(view, dismiss)
  root.render(
    <SymbolPicker
      anchor={options.anchor ?? caretRect(view) ?? NO_RECT}
      container={container}
      recents={readRecentSymbols()}
      onPick={pick}
      onCancel={cancel}
      onDismiss={() => dismiss()}
    />,
  )
  return true
}

function isPickerChord(event: KeyboardEvent): boolean {
  return liveChordMatches(event, SYMBOL_PICKER_ACTION, DEFAULT_CHORD)
}

interface PickerState {
  readonly count: number
  readonly request: SymbolPickerRequest | null
}

export const symbolPickerKey = new PluginKey<PickerState>("mnemo-symbol-picker")

export function symbolPickerPlugin(): Plugin<PickerState> {
  return new Plugin<PickerState>({
    key: symbolPickerKey,
    state: {
      init: () => ({ count: 0, request: null }),
      apply: (tr, value) => {
        const meta: unknown = tr.getMeta(OPEN_SYMBOL_PICKER)
        if (meta === true) return { count: value.count + 1, request: null }
        if (meta && typeof meta === "object") return { count: value.count + 1, request: meta as SymbolPickerRequest }
        return value
      },
    },
    view: (editorView) => ({
      update(view, previous) {
        const state = symbolPickerKey.getState(view.state)
        if (!state || state.count === symbolPickerKey.getState(previous)?.count) return
        openSymbolPicker(view, state.request ?? {})
      },
      destroy() {
        open.get(editorView)?.(true)
      },
    }),
    props: {
      handleKeyDown(view, event) {
        if (!isPickerChord(event)) return false
        event.preventDefault()
        return openSymbolPicker(view)
      },
    },
  })
}
