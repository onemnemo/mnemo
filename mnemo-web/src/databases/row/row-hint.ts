import type { CSSProperties } from "react"

/** Hands the empty page text to the stylesheet, which draws it while the document is empty and not being edited. */
export function rowHintStyle(text: string): CSSProperties {
  return { ["--row-hint" as string]: JSON.stringify(text) }
}
