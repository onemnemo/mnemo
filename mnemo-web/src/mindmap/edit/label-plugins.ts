import { baseKeymap } from "prosemirror-commands"
import { keymap } from "prosemirror-keymap"
import { Fragment, type Node as PMNode } from "prosemirror-model"
import { Plugin, TextSelection, type Command, type EditorState, type Transaction } from "prosemirror-state"

import { clipboardPlugin } from "@/notes/clipboard/clipboard-plugin"
import { equationOpenOnInsert } from "@/notes/editor/atoms"
import { editorKeymap } from "@/notes/editor/commands"
import { insertSoftBreak } from "@/notes/editor/commands/structure"
import { editorHistory, historyBoundaryPlugin } from "@/notes/editor/history"
import type { InlineMapper } from "@/notes/editor/mapper/inline"
import { autoLinkPlugin } from "@/notes/editor/marks/auto-link"
import { linkInteractionPlugin } from "@/notes/editor/marks/link-interaction"
import { controlCharGuard, controlCharTextInputGuard } from "@/notes/editor/pipeline/control-chars"
import { inputTriggerPlugin } from "@/notes/editor/pipeline/input-triggers"
import { nestedInputGuard } from "@/notes/editor/pipeline/nested-input"
import type { BlockRegistry } from "@/notes/editor/registry/build"
import { scriptAssistancePlugin, scriptEscapeKeymap } from "@/notes/editor/scripts/assistance"
import { clearStoredScripts } from "@/notes/editor/scripts/marks"
import { scriptShortcutTriggers } from "@/notes/editor/scripts/shortcuts"
import { symbolPalettePlugin } from "@/notes/editor/symbols"
import { formattingToolbarPlugin } from "@/notes/editor/toolbar/formatting-toolbar"

export interface LabelKeys {
  finish(): void
  abandon(): void
}

export function labelPlugins(registry: BlockRegistry, inline: InlineMapper, keys: LabelKeys): Plugin[] {
  return [
    nestedInputGuard(),
    clipboardPlugin(registry, inline),
    controlCharGuard(),
    singleLinePlugin(),
    symbolPalettePlugin(),
    equationOpenOnInsert(),
    inputTriggerPlugin({ ...registry, inputTriggers: [] }, scriptShortcutTriggers()),
    scriptAssistancePlugin(),
    autoLinkPlugin(),
    controlCharTextInputGuard(),
    labelKeymap(keys),
    editorKeymap(),
    keymap(baseKeymap),
    scriptEscapeKeymap(),
    editorHistory(),
    historyBoundaryPlugin(),
    formattingToolbarPlugin({ blockType: false }),
    linkInteractionPlugin(),
  ]
}

function labelKeymap(keys: LabelKeys): Plugin {
  const finish: Command = () => {
    keys.finish()
    return true
  }
  const escape: Command = (state) => {
    // An armed script ends first. This press must not end the label.
    if (clearStoredScripts(state)) {
      return false
    }
    keys.abandon()
    return true
  }
  const swallow: Command = () => true
  return keymap({
    Enter: finish,
    "Mod-Enter": finish,
    "Shift-Enter": insertSoftBreak,
    Escape: escape,
    Tab: swallow,
    "Shift-Tab": swallow,
  })
}

export function singleLinePlugin(): Plugin {
  return new Plugin({
    appendTransaction(_transactions, _before, state) {
      return isOneParagraph(state.doc) ? null : fold(state)
    },
  })
}

function isOneParagraph(doc: PMNode): boolean {
  const only = doc.childCount === 1 ? doc.firstChild : null
  return only?.type.name === "paragraph" && only.childCount === 1 && only.firstChild?.type.name === "line"
}

function fold(state: EditorState): Transaction {
  const { schema, doc } = state
  const head = state.selection.head
  const inline: PMNode[] = []
  let caret: number | null = null
  let size = 0
  let lines = 0

  doc.descendants((node, pos) => {
    if (node.type.name !== "line" && node.type.name !== "codeLine") {
      return true
    }
    if (lines > 0) {
      inline.push(schema.text("\n"))
      size += 1
    }
    lines += 1
    if (caret === null && head >= pos + 1 && head <= pos + 1 + node.content.size) {
      caret = size + (head - pos - 1)
    }
    node.content.forEach((child) => inline.push(child))
    size += node.content.size
    return false
  })

  const line = schema.nodes.line.create(null, Fragment.fromArray(inline))
  const paragraph = schema.nodes.paragraph.create(null, line)
  const tr = state.tr.replaceWith(0, doc.content.size, paragraph)
  const at = 2 + (caret ?? line.content.size)
  return tr.setSelection(TextSelection.create(tr.doc, Math.min(at, tr.doc.content.size - 2)))
}
