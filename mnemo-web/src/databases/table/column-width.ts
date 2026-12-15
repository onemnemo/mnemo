import type { View } from "../model/schema"

export const DEFAULT_WIDTH = 200
export const TITLE_WIDTH = 280
export const MIN_WIDTH = 60

export function columnWidth(view: View, propertyId: string, type: string | undefined): number {
  const stored = view.widths?.[propertyId]
  const width = typeof stored === "number" && Number.isFinite(stored) ? stored : type === "title" ? TITLE_WIDTH : DEFAULT_WIDTH
  return Math.max(MIN_WIDTH, Math.round(width))
}
