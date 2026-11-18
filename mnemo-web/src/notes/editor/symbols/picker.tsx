/**
 * Opens the symbol picker over an editor and puts what is picked into the
 * note. A pick goes in the way the backslash list's does, as its own undo step
 * and into the recents, so the two doors leave the same trace.
 *
 * Shift with Enter or a click inserts and keeps the picker open for a run of
 * characters. Escape gives the caret back, and so does a pick that closes it.
 */

import { createRoot } from "react-dom/client"
import { Plugin, PluginKey } from "prosemirror-state"
import type { EditorView } from "prosemirror-view"

import { matchesEvent, parseChord } from "@/keybinds/chord"
import { localMatcher } from "@/keybinds/local"
import { useKeybindStore } from "@/keybinds/store"
import type { Keybind } from "@/keybinds/types"

import { blockContext } from "../commands/caret-block"
import { openTransientFocus } from "../focus"
import type { Rect } from "../floating/position"
import { asOwnUndoStep } from "../history"
import { OPEN_SYMBOL_PICKER, type SymbolPickerRequest } from "../slash/run-row"
import type { SymbolEntry } from "./catalog"
import { readRecentSymbols, rememberSymbol } from "./recent"
import { SymbolPicker } from "./SymbolPicker"

export const SYMBOL_PICKER_ACTION = "editor.symbols.picker"
const DEFAULT_CHORD = "Primary+Shift+D8"

const open = new WeakMap<EditorView, (defer?: boolean) => void>()

function caretRect(view: EditorView): Rect {
  try {
    const { top, bottom, left, right } = view.coordsAtPos(view.state.selection.from)
    return { top, bottom, left, right }
  } catch {
    return { top: 0, bottom: 0, left: 0, right: 0 }
  }
}

/** Whether a symbol can go at the caret: in a text line, and not in code. */
function canInsert(view: EditorView): boolean {
  const context = blockContext(view.state)
  return context !== null && context.line.type.spec.code !== true
}

export interface SymbolPickerOptions {
  readonly anchor?: Rect
  /** Builds the edit the first pick is added to, such as a new block, so cancelling leaves the note alone. */
  readonly prepare?: SymbolPickerRequest["prepare"]
}

/** Opens the picker at the caret, or at `anchor`. Returns false where a symbol has no place. */
export function openSymbolPicker(view: EditorView, options: SymbolPickerOptions = {}): boolean {
  if (!options.prepare && !canInsert(view)) return false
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
    // Gone at once. Unmounting is deferred when the editor is tearing down, because that can happen mid-render.
    container.remove()
    if (defer) queueMicrotask(() => root.unmount())
    else root.unmount()
    if (open.get(view) === dismiss) open.delete(view)
  }
  /** Taken away from outside, so focus stays wherever the press put it. */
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
      anchor={options.anchor ?? caretRect(view)}
      container={container}
      recents={readRecentSymbols()}
      onPick={pick}
      onCancel={cancel}
      onDismiss={() => dismiss()}
    />,
  )
  return true
}

let cached: { source: readonly Keybind[]; match: ReturnType<typeof localMatcher> } | null = null

/**
 * Whether a press is the picker's chord. The live binding wins, so a rebind or
 * an unbind in the settings is honoured, and the default stands in until the
 * catalog has a row for it.
 */
function isPickerChord(event: KeyboardEvent): boolean {
  const { keybinds } = useKeybindStore.getState()
  if (!keybinds.some((keybind) => keybind.actionId === SYMBOL_PICKER_ACTION)) {
    return matchesEvent(parseChord(DEFAULT_CHORD), event)
  }
  if (cached?.source !== keybinds) cached = { source: keybinds, match: localMatcher(keybinds, "editor") }
  return cached.match(event)?.actionId === SYMBOL_PICKER_ACTION
}

interface PickerState {
  readonly count: number
  readonly request: SymbolPickerRequest | null
}

export const symbolPickerKey = new PluginKey<PickerState>("mnemo-symbol-picker")

/**
 * Opens the picker from its chord and from a slash row that asked for it. The
 * request travels as transaction meta, so the row needs no handle on the view.
 */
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
        openSymbolPicker(view, state.request ? { anchor: state.request.anchor, prepare: state.request.prepare } : {})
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
