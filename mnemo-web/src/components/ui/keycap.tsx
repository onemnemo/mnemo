import { cn } from "@/lib/utils"

import { formatChordParts } from "@/keybinds/chord"

/** The hairline around a cap that is not filled, for the places that draw a literal glyph as a cap of their own. */
export const KEYCAP_HAIRLINE = "shadow-[0_0_0_1px_var(--line-soft)]"

/**
 * A shortcut drawn as the keys you press.
 *
 * One cap per key rather than one pill for the whole chord. A shortcut is a physical
 * instruction and reads as a sequence: three small boxes say "hold these, then press
 * that" in a way "Ctrl Shift H" set in a single border does not.
 */
export function Keycap({
  chord,
  muted,
  flat,
  className,
}: {
  /** A canonical chord ("Primary+Shift+H"), or null when the action has none. */
  chord: string | null
  /** Unbound or inactive: the caps lose their fill and keep only a hairline. */
  muted?: boolean
  /** A soft filled chip with no ring, for a settings list. */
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
