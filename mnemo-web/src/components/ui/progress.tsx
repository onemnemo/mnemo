import { Progress as RadixProgress } from "radix-ui"

import { cn } from "@/lib/utils"

/**
 * A thin track. With no `value` it is indeterminate: a short bar that travels the track, which
 * says "working" without promising a time.
 */
export function Progress({ value, label, className }: { value?: number; label: string; className?: string }) {
  return (
    <RadixProgress.Root value={value ?? null} aria-label={label} className={cn("relative h-1 w-full overflow-hidden rounded-full bg-frame-active", className)}>
      {value == null ? (
        <RadixProgress.Indicator className="absolute inset-y-0 w-2/5 animate-indeterminate rounded-full bg-ink motion-reduce:animate-none" />
      ) : (
        <RadixProgress.Indicator
          className="h-full rounded-full bg-ink transition-[width] duration-[var(--duration-panel)] ease-[var(--ease-out)]"
          style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
        />
      )}
    </RadixProgress.Root>
  )
}
