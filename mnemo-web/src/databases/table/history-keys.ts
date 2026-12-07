/** Which history key an event is, when it is not meant for a text field. Pure apart from the platform. */

import type { KeyboardEvent as ReactKeyboardEvent } from "react"

import { isMac } from "@/keybinds/chord"

/** True for a field that has keys and a clipboard of its own. */
export const isTextTarget = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement)

export type HistoryKeyEvent = Pick<ReactKeyboardEvent | KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey" | "target" | "defaultPrevented" | "preventDefault" | "stopPropagation">

/** "undo" for Ctrl+Z, "redo" for Ctrl+Shift+Z and Ctrl+Y (Cmd on a Mac), null for anything else or a key typed into a field. */
export function historyKey(event: Pick<HistoryKeyEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey" | "target">): "undo" | "redo" | null {
  if (event.altKey || isTextTarget(event.target)) return null
  const primary = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  if (!primary) return null
  const key = event.key.toLowerCase()
  if (key === "z") return event.shiftKey ? "redo" : "undo"
  if (key === "y" && !event.shiftKey && !isMac) return "redo"
  return null
}
