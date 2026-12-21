import { AppIcon } from "@/components/icon/AppIcon"

import type { PeekItem } from "./store"

export type PeekKind = PeekItem["kind"]

const GLYPH = { note: "notes/page", card: "layers", map: "common/sitemap", deck: "square-stack" } as const

export function PageGlyph({
  emoji,
  kind,
  database,
  size,
  iconClassName = "text-ink-3",
}: {
  emoji?: string
  kind: PeekKind
  /** The page of a database. */
  database?: boolean
  size: number
  iconClassName?: string
}) {
  if (emoji) return <span style={{ fontSize: size }} className="leading-none">{emoji}</span>
  return <AppIcon name={database ? "notes/database" : GLYPH[kind]} size={size} className={iconClassName} />
}
