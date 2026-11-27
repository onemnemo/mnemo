import { AppIcon } from "@/components/icon/AppIcon"
import { FOCUS, PRESS } from "@/components/ui/interaction"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { FILTER_KINDS, kindIcon, kindPluralLabel } from "@/trash/kinds"

/** The value the All chip carries. */
const ALL = ""

/** The kind filter as chips with counts. Without `counts` every kind gets a chip and no number. */
export function TrashChips({
  kind,
  onChange,
  counts,
  total,
  loading,
}: {
  kind: string | null
  onChange: (next: string | null) => void
  counts: Record<string, number> | undefined
  total: number | undefined
  /** Counts are still on their way, so only All is drawn until they arrive. */
  loading: boolean
}) {
  const t = useT()

  const options = [
    { value: ALL, label: t("Trash", "ChipAll"), icon: null, count: counts ? total : undefined },
    ...FILTER_KINDS.filter((value) => value === kind || (!loading && (!counts || (counts[value] ?? 0) > 0))).map((value) => ({
      value: value as string,
      label: kindPluralLabel(value, t),
      icon: kindIcon(value),
      count: counts ? (counts[value] ?? 0) : undefined,
    })),
  ]
  const current = kind ?? ALL

  function move(event: React.KeyboardEvent<HTMLDivElement>) {
    const at = options.findIndex((option) => option.value === current)
    let next: number
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (at + 1) % options.length
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (at - 1 + options.length) % options.length
    else if (event.key === "Home") next = 0
    else if (event.key === "End") next = options.length - 1
    else return
    event.preventDefault()
    onChange(options[next]!.value === ALL ? null : options[next]!.value)
    event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus()
  }

  return (
    <div role="radiogroup" aria-label={t("Trash", "FilterLabel")} className="inline-flex flex-wrap items-center gap-1.5 @max-[760px]:-mx-1 @max-[760px]:w-[calc(100%+8px)] @max-[760px]:flex-nowrap @max-[760px]:overflow-x-auto @max-[760px]:px-1 @max-[760px]:py-1 @max-[760px]:[scrollbar-width:none] @max-[760px]:[&::-webkit-scrollbar]:hidden" onKeyDown={move}>
      {options.map((option) => {
        const on = option.value === current
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(option.value === ALL ? null : option.value)}
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13.5px] font-medium",
              "transition-colors duration-[var(--duration-fast)]",
              on ? "bg-frame-hover text-ink" : "text-ink-3 hover:text-ink-2",
              FOCUS,
              PRESS,
            )}
          >
            {option.icon ? <AppIcon name={option.icon} size={14} strokeWidth={1.7} className="shrink-0" /> : null}
            {option.label}
            {option.count !== undefined ? (
              <span className="text-[12.5px] font-normal tabular-nums text-ink-4">{option.count}</span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}
