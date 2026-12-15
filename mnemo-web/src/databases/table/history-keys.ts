/** Which history key an event is, when it is not meant for a text field. Pure apart from the platform. */

import type { KeyboardEvent as ReactKeyboardEvent } from "react"

import { isMac } from "@/keybinds/chord"

/** True for text fields. They handle their own keys and clipboard. */
export const isTextTarget = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement)

export type HistoryKeyEvent = Pick<ReactKeyboardEvent | KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey" | "target" | "defaultPrevented" | "preventDefault" | "stopPropagation">

/** Undo is Ctrl+Z. Redo is Ctrl+Shift+Z or Ctrl+Y. A Mac uses Cmd and has no Cmd+Y. Null in text fields. */
export function historyKey(event: Pick<HistoryKeyEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey" | "target">): "undo" | "redo" | null {
  if (event.altKey || isTextTarget(event.target)) return null
  const primary = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  if (!primary) return null
  const key = event.key.toLowerCase()
  if (key === "z") return event.shiftKey ? "redo" : "undo"
  if (key === "y" && !event.shiftKey && !isMac) return "redo"
  return null
}
