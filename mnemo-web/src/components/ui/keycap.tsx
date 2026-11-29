import { cn } from "@/lib/utils"

import { formatChordParts } from "@/keybinds/chord"

export const KEYCAP_HAIRLINE = "shadow-[0_0_0_1px_var(--line-soft)]"

export function Keycap({
  chord,
  muted,
  flat,
  className,
}: {
  chord: string | null
  muted?: boolean
  flat?: boolean
  className?: string
}) {
  if (!chord) {
    return <span className="text-[12.5px] text-ink-3">—</span>
  }

  return (
    <span className={cn("flex items-center gap-1", className)}>
      {formatChordParts(chord).map((part, i) => (
        <kbd
          key={`${part}:${i}`}
          className={cn(
            "flex items-center justify-center rounded-[5px] px-1.5",
            "font-sans text-[11.5px] font-medium",
            flat ? "h-5 min-w-5" : "h-[22px] min-w-[22px]",
            flat
              ? cn("bg-frame-hover", muted ? "text-ink-3" : "text-ink-2")
              : muted
                ? cn("text-ink-3", KEYCAP_HAIRLINE)
                : "bg-canvas text-ink-2 shadow-[0_0_0_1px_var(--line)]",
          )}
        >
          {part}
        </kbd>
      ))}
    </span>
  )
}
