import type { KeyboardEvent as ReactKeyboardEvent } from "react"

import { isMac } from "@/keybinds/chord"

import type { DatabaseHistory } from "../use-history"

/** True for text fields. They handle their own keys and clipboard. */
export const isTextTarget = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement)

export type HistoryKeyEvent = Pick<ReactKeyboardEvent | KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey" | "target" | "defaultPrevented" | "preventDefault" | "stopPropagation">

/** Ctrl, or Cmd on a Mac. False with both held. */
export const isPrimary = (event: Pick<KeyboardEvent, "ctrlKey" | "metaKey">): boolean =>
  isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey

/** Undo is Ctrl+Z. Redo is Ctrl+Shift+Z or Ctrl+Y. A Mac uses Cmd and has no Cmd+Y. Null in text fields. */
export function historyKey(event: Pick<HistoryKeyEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey" | "target">): "undo" | "redo" | null {
  if (event.altKey || isTextTarget(event.target)) return null
  if (!isPrimary(event)) return null
  const key = event.key.toLowerCase()
  if (key === "z") return event.shiftKey ? "redo" : "undo"
  if (key === "y" && !event.shiftKey && !isMac) return "redo"
  return null
}

/** Runs an undo or redo key. The key is always stopped here. Otherwise it would change the note around the table. */
export function runHistoryKey(event: HistoryKeyEvent, history: DatabaseHistory, editable: boolean): void {
  if (event.defaultPrevented) return
  const direction = historyKey(event)
  if (direction === null) return
  event.preventDefault()
  event.stopPropagation()
  if (!editable) return
  if (direction === "undo" ? history.canUndo : history.canRedo) void history[direction]()
}
