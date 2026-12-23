import { isLayerOpen } from "@/lib/open-layer"

// While a peek is open a bare caret leaves Escape unhandled so focus decides.

const TEXT_INPUT_TYPES = new Set(["text", "search", "url", "email", "password", "tel", "number"])

// A contenteditable false island is not editable.
export function isEditableElement(node: Element | null): boolean {
  if (!(node instanceof HTMLElement)) return false
  if (node instanceof HTMLTextAreaElement) return true
  if (node instanceof HTMLInputElement) return TEXT_INPUT_TYPES.has(node.type)
  const editable = node.closest("[contenteditable]")
  return editable !== null && editable.getAttribute("contenteditable") !== "false"
}

export interface EscapeContext {
  readonly defaultPrevented: boolean
  readonly overlayOpen: boolean
  readonly focusIsEditable: boolean
  readonly closable: boolean
}

// A field in the panel counts so a draft is not lost to a close.
// A read only note stays contenteditable false so Escape still closes it.
export function escapeShouldClosePeek(context: EscapeContext): boolean {
  if (context.defaultPrevented || context.overlayOpen || !context.closable) return false
  return !context.focusIsEditable
}

export function escapeContextOf(event: KeyboardEvent, closable: boolean): EscapeContext {
  const target = event.target
  return {
    defaultPrevented: event.defaultPrevented,
    overlayOpen: [...document.querySelectorAll<HTMLElement>('[role="menu"], [role="dialog"]')].some(isLayerOpen),
    focusIsEditable:
      isEditableElement(target instanceof Element ? target : null) ||
      isEditableElement(document.activeElement),
    closable,
  }
}
