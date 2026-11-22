import { AppIcon } from "@/components/icon/AppIcon"

import type { PeekItem } from "./store"

export type PeekKind = PeekItem["kind"]

const GLYPH = { note: "common/file-text", card: "layers", map: "common/sitemap", deck: "square-stack" } as const

export function PageGlyph({
  emoji,
  kind,
  size,
  iconClassName = "text-ink-3",
}: {
  emoji?: string
  kind: PeekKind
  size: number
  iconClassName?: string
}) {
  if (emoji) return <span style={{ fontSize: size }} className="leading-none">{emoji}</span>
  return <AppIcon name={GLYPH[kind]} size={size} className={iconClassName} />
}
