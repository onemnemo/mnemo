import type { ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { FOCUS } from "@/components/ui/interaction"
import { cn } from "@/lib/utils"

/** A picture card that is chosen as a whole: a hairline ring that darkens on hover, an ink ring and a tick when chosen. */
export function ChoiceCard({
  selected,
  onSelect,
  name,
  note,
  children,
  className,
}: {
  selected: boolean
  onSelect: () => void
  name: string
  note?: string
  children: ReactNode
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "rounded-xl p-1.5 text-left shadow-[0_0_0_1px_var(--line)] transition-shadow duration-[var(--duration-fast)]",
        "hover:shadow-[0_0_0_1px_var(--ink-4)] aria-pressed:shadow-[0_0_0_1.5px_var(--ink)]",
        FOCUS,
        className,
      )}
    >
      {children}
      <span className="flex items-center gap-2 px-1 pb-0.5 pt-2 text-[13.5px] font-medium text-ink">
        <span className="flex-1 truncate">{name}</span>
        {selected ? (
          <span className="grid size-4 shrink-0 place-items-center rounded-full bg-ink text-canvas">
            <AppIcon name="check" size={10} strokeWidth={3} />
          </span>
        ) : null}
      </span>
      {note ? <span className="block truncate px-1 pb-0.5 text-[12px] text-ink-3">{note}</span> : null}
    </button>
  )
}
