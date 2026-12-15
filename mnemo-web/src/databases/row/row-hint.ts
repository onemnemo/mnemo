import type { CSSProperties } from "react"

/** Passes the empty page text to CSS. CSS shows it while the page is empty and not being edited. */
export function rowHintStyle(text: string): CSSProperties {
  return { ["--row-hint" as string]: JSON.stringify(text) }
}
