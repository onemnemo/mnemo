import { AppIcon } from "@/components/icon/AppIcon"
import { cn } from "@/lib/utils"

import type { StripTab } from "./TabStrip"

export function TabGlyph({ tab, className }: { tab: StripTab; className?: string }) {
  return tab.emoji ? (
    <span aria-hidden className="w-[15px] shrink-0 text-center text-[13px] leading-none">{tab.emoji}</span>
  ) : (
    <AppIcon name={tab.icon} size={14} className={cn("shrink-0 text-ink-3", className)} />
  )
}
