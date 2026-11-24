import type { ComponentProps } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

type FooterChipProps = ComponentProps<"button"> & {
  /** Cards the fact makes. */
  count: number
  /** Draws a button with a chevron, for a window too small to show the Cards list. */
  expandable: boolean
}

/** "Saves as N cards", which opens the Cards list in a window too small to show it beside the image. */
export function FooterChip({ count, expandable, className, ...rest }: FooterChipProps) {
  const t = useT()
  const text =
    count === 0
      ? t("Flashcards", "FactSavesAsNone")
      : tPlural(t, "Flashcards", { one: "FactSavesAsOne", many: "FactSavesAsMany" }, count)

  return expandable ? (
    <button
      type="button"
      {...rest}
      className={cn(
        "-ml-2 flex h-8 items-center gap-1.5 rounded-lg px-2 text-[13.5px] text-ink-2 outline-none transition-colors hover:bg-frame-hover focus-visible:outline-2 focus-visible:outline-accent disabled:pointer-events-none disabled:text-ink-3",
        className,
      )}
    >
      {text}
      <AppIcon name="chevron-up" size={12} strokeWidth={2.4} className="text-ink-3" />
    </button>
  ) : (
    <div className={cn("text-[13.5px] text-ink-3", className)}>{text}</div>
  )
}
