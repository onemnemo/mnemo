import type { OcclusionDocument, OcclusionMask } from "../../facts/occlusion"

export function rect(id: string, x: number, y: number, w: number, h: number, extra: Partial<OcclusionMask> = {}): OcclusionMask {
  return { id, shape: "rect", x, y, w, h, order: 0, ...extra }
}

export function makeDoc(...masks: OcclusionMask[]): OcclusionDocument {
  return { mode: "hideAll", masks: masks.map((mask, index) => ({ ...mask, order: mask.order || index })) }
}

export function trio(): OcclusionDocument {
  return makeDoc(rect("a", 0.1, 0.1, 0.1, 0.1), rect("b", 0.4, 0.2, 0.1, 0.1), rect("c", 0.7, 0.3, 0.1, 0.1))
}

export function idsInOrder(document: OcclusionDocument): string[] {
  return [...document.masks].sort((a, b) => a.order - b.order).map((mask) => mask.id)
}

export function keyEvent(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const code = /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : /^\d$/.test(key) ? `Digit${key}` : key
  return new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true, ...init })
}

export function sequence(values: number[]): () => number {
  let at = 0
  return () => values[at++ % values.length]
}
