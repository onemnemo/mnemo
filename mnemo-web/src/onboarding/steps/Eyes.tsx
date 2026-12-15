import type { CSSProperties } from "react"

import { cn } from "@/lib/utils"

// The logo's eyes on their own. They glance around and blink.
export function Eyes({ height, className }: { height: number; className?: string }) {
  const eye = "block h-[var(--eye-h)] w-[calc(var(--eye-h)/2)] rounded-full [transform:rotate(-8deg)] bg-ink animate-eyes-blink"
  return (
    <div
      aria-hidden
      className={cn("flex h-[calc(var(--eye-h)*1.25)] items-center justify-center", className)}
      style={{ "--eye-h": `${height}px` } as CSSProperties}
    >
      <div className="flex gap-[calc(var(--eye-h)*0.35)] animate-eyes-look">
        <span className={eye} />
        <span className={cn(eye, "translate-y-[calc(var(--eye-h)*-0.14)]")} />
      </div>
    </div>
  )
}
