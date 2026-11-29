
import { SELECT_MODE_ACTIONS, TOOL_ACTIONS } from "../interaction/tool"

export function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  if (!element) {
    return false
  }
  return (
    element.isContentEditable ||
    element.tagName === "INPUT" ||
    element.tagName === "TEXTAREA" ||
    element.tagName === "SELECT"
  )
}

export function isChromeControl(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false
  }
  return target.closest('button, a[href], [role="menuitem"], [role="option"], [role="tab"], [role="menu"]') !== null
}

/** Tool and mode keys still work on a focused button because buttons do not use letters. */
const TOOLBAR_PASSTHROUGH: ReadonlySet<string> = new Set([
  ...Object.values(TOOL_ACTIONS),
  ...Object.values(SELECT_MODE_ACTIONS),
])

export function keyBelongsToMap(target: EventTarget | null, actionId: string): boolean {
  // No control uses F6 so it always reaches the map.
  if (!isChromeControl(target) || actionId === "mindmap.focus-toolbar") {
    return true
  }
  return isOnToolbar(target) && TOOLBAR_PASSTHROUGH.has(actionId)
}

export function isOnToolbar(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("[data-mm-toolbar]") !== null
}

export function focusCanvas(pane: ParentNode | null | undefined): void {
  pane?.querySelector<HTMLElement>("[data-mm-canvas]:not([data-mm-readonly])")?.focus({ preventScroll: true })
}

export function returnFocusToMap(event: Event): void {
  event.preventDefault()
  const active = document.activeElement
  const idle = !active || active === document.body || active.closest('[role="menu"], [role="dialog"], [aria-haspopup]')
  if (idle) focusCanvas(document)
}
