import { AppIcon } from "@/components/icon/AppIcon"

import type { StripTab } from "./TabStrip"

/** The glyph a tab leads with, shared by the strip and the menu. */
export function TabGlyph({ tab }: { tab: StripTab }) {
  return tab.emoji ? (
    <span aria-hidden className="w-[15px] shrink-0 text-center text-[13px] leading-none">{tab.emoji}</span>
  ) : (
    <AppIcon name={tab.icon} size={15} className="shrink-0 text-ink-3" />
  )
}
