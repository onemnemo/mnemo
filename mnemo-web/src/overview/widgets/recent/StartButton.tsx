import { useId } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { FOCUS, PRESS } from "@/components/ui/interaction"
import { cn } from "@/lib/utils"

export function StartButton({
  title,
  hint,
  icon,
  variant,
  framed,
  onSelect,
}: {
  title: string
  hint: string
  icon: string
  variant: "tiles" | "compact"
  framed: boolean
  onSelect: () => void
}) {
  const hintId = useId()
  const tone = framed ? "bg-canvas-sunken hover:bg-frame-active" : "bg-frame hover:bg-frame-hover"

  if (variant === "compact") {
    return (
      <button
        type="button"
        onClick={onSelect}
        className={cn("flex h-8 min-w-0 items-center gap-2 rounded-lg px-2.5 text-left text-[13.5px] font-medium text-ink transition-colors", tone, PRESS, FOCUS, "duration-[var(--duration-fast)]")}
      >
        <AppIcon name={icon} size={16} strokeWidth={1.7} className="shrink-0 text-ink-2" />
        <span className="truncate">{title}</span>
      </button>
    )
  }

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-describedby={hintId}
      className={cn("flex min-h-0 min-w-0 flex-col justify-between gap-3 overflow-hidden rounded-xl px-4 py-3.5 text-left transition-colors", tone, PRESS, FOCUS, "duration-[var(--duration-fast)]")}
    >
      <span className={cn("grid size-9 shrink-0 place-items-center rounded-[9px] text-ink-2", framed ? "bg-frame" : "bg-canvas-sunken")}>
        <AppIcon name={icon} size={20} strokeWidth={1.7} />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[15px] font-semibold text-ink">{title}</span>
        <span id={hintId} className="mt-0.5 block truncate text-[12.5px] text-ink-3">
          {hint}
        </span>
      </span>
    </button>
  )
}
