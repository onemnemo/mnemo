import type { InlineSpan } from "@/notes/model/types"

import type { ElementContent, LinkContent } from "../model/document"
import { displayText, refKey, type NodeKind, type RefInfo } from "../scene/content"

export type PlainKind = "text" | "task" | "code"

const PLAIN: ReadonlySet<string> = new Set<PlainKind>(["text", "task", "code"])

export function isPlainKind(kind: NodeKind): kind is PlainKind {
  return PLAIN.has(kind)
}

export function carriedText(content: ElementContent, refs: ReadonlyMap<string, RefInfo>): string {
  const key = refKey(content)
  if (key) {
    const info = refs.get(key)
    return info && !info.missing ? info.label : ""
  }
  return displayText(content)
}

export function plainContent(kind: PlainKind, text: string, runs: readonly InlineSpan[] | null = null): ElementContent {
  switch (kind) {
    case "task":
      return runs ? { $type: "task", text, runs: [...runs] } : { $type: "task", text }
    case "code":
      return { $type: "code", source: text }
    default:
      return runs ? { $type: "text", text, runs: [...runs] } : { $type: "text", text }
  }
}

export function linkContent(url: string, text: string): LinkContent {
  const title = text.trim()
  return title && title !== url ? { $type: "link", url, title } : { $type: "link", url }
}
