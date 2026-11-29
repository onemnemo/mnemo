// The message names must match Mnemo.Host/Chrome/WindowChrome.cs.

interface PhotinoBridge {
  sendMessage?: (message: string) => void
  receiveMessage?: (callback: (message: string) => void) => void
}

export type WindowEdge =
  | "top"
  | "bottom"
  | "left"
  | "right"
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right"

function bridge(): PhotinoBridge | undefined {
  return (window as { external?: PhotinoBridge }).external
}

export const isNativeWindow: boolean = typeof bridge()?.sendMessage === "function"

function send(message: Record<string, unknown>): void {
  bridge()?.sendMessage?.(JSON.stringify(message))
}

export function beginWindowDrag(): void {
  send({ type: "chrome.drag" })
}

export function beginWindowResize(edge: WindowEdge): void {
  send({ type: "chrome.resize", edge })
}

export function minimizeWindow(): void {
  send({ type: "chrome.minimize" })
}

export function toggleMaximizeWindow(): void {
  send({ type: "chrome.toggle-maximize" })
}

export function closeWindow(): void {
  send({ type: "chrome.close" })
}

export interface DragRect {
  x: number
  y: number
  w: number
  h: number
}

// Only Linux reads this since GTK and Wayland need the drag areas as hit-test regions.
export function reportDragRegions(drag: DragRect[], noDrag: DragRect[]): void {
  send({ type: "chrome.drag-regions", drag, noDrag })
}

const maximizeListeners = new Set<(maximized: boolean) => void>()
let maximized = false
let receiving = false

function startReceiving(): void {
  if (receiving) return
  receiving = true

  // Photino allows one callback so listeners are fanned out here.
  bridge()?.receiveMessage?.((raw) => {
    let parsed: { type?: string; maximized?: boolean }
    try {
      parsed = JSON.parse(raw)
    } catch {
      return
    }
    if (parsed.type !== "chrome.state") return

    maximized = parsed.maximized === true
    for (const listener of maximizeListeners) listener(maximized)
  })

  send({ type: "chrome.ready" })
}

export function onMaximizeChange(listener: (maximized: boolean) => void): () => void {
  startReceiving()
  maximizeListeners.add(listener)
  listener(maximized)
  return () => {
    maximizeListeners.delete(listener)
  }
}

const DOUBLE_CLICK_MS = 400
const DOUBLE_CLICK_SLOP_PX = 5
let lastPress = { time: 0, x: 0, y: 0 }

// The OS takes the pointer when a drag starts so no dblclick event arrives.
export function onTitlebarPointerDown(event: React.PointerEvent): void {
  if (event.button !== 0) return
  // Portal menus opened from the bar bubble here. Ignore presses from them.
  if (!(event.currentTarget as Node).contains(event.target as Node)) return
  if ((event.target as HTMLElement).closest("button, a, input, [role='button'], [role='tab'], [role='tablist'], .no-drag")) {
    return
  }

  const now = Date.now()
  const isDoubleClick =
    now - lastPress.time < DOUBLE_CLICK_MS &&
    Math.abs(event.clientX - lastPress.x) < DOUBLE_CLICK_SLOP_PX &&
    Math.abs(event.clientY - lastPress.y) < DOUBLE_CLICK_SLOP_PX

  lastPress = { time: now, x: event.clientX, y: event.clientY }

  if (isDoubleClick) {
    lastPress.time = 0 // Stops a triple click from toggling twice.
    toggleMaximizeWindow()
    return
  }

  beginWindowDrag()
}
