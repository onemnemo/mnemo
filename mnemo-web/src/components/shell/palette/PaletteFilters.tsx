import { useRef, type KeyboardEvent } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Menu, MenuCheckItem, MenuContent, MenuTrigger } from "@/components/ui/menu"
import { FOCUS } from "@/components/ui/interaction"
import { formatCount } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { rovingIndex } from "@/lib/roving"
import { cn } from "@/lib/utils"
import { ITEM_ICON } from "@/search/entity"
import {
  CHIPS,
  EDITED_RANGES,
  type ChipCount,
  type ChipKind,
  type EditedRange,
  type Filters,
} from "@/search/model"

const CHIP =
  "inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[7px] px-[9px] text-[13px] font-medium text-ink-3 transition-colors hover:bg-frame-hover hover:text-ink-2 aria-checked:bg-frame-active aria-checked:text-ink aria-pressed:bg-frame-active aria-pressed:text-ink data-[state=open]:bg-frame-active data-[state=open]:text-ink"

const CHIP_LABEL: Record<ChipKind, string> = { note: "GroupNotes", card: "GroupCards", deck: "GroupDecks", map: "GroupMaps", database: "GroupDatabases" }
const EDITED_ICON: Record<EditedRange, string> = { today: "clock", week: "calendar-days", month: "calendar-clock" }
const EDITED_LABEL: Record<EditedRange, string> = { today: "EditedToday", week: "EditedWeek", month: "EditedMonth" }

interface PaletteFiltersProps {
  filters: Filters
  counts: Record<ChipKind, ChipCount>
  typed: boolean
  hasDatabases: boolean
  onChange: (patch: Partial<Filters>) => void
  container: HTMLElement | null
  onRefocus: () => void
}

export function PaletteFilters({ filters, counts, typed, hasDatabases, onChange, container, onRefocus }: PaletteFiltersProps) {
  const t = useT()
  const gs = (key: string, params?: Record<string, string | number>) => t("GlobalSearch", key, params)
  const chipRefs = useRef<Array<HTMLButtonElement | null>>([])

  const chips = hasDatabases ? CHIPS : CHIPS.filter((kind) => kind !== "database")
  const stop = filters.chip ? chips.indexOf(filters.chip) : 0

  function onChipKeys(event: KeyboardEvent): void {
    const from = chipRefs.current.findIndex((node) => node === document.activeElement)
    const next = rovingIndex(event.key, from, chips.length)
    if (next === null) return
    event.preventDefault()
    chipRefs.current[next]?.focus()
    onChange({ chip: chips[next] })
  }

  return (
    <div role="group" aria-label={gs("FiltersLabel")} className="scroll-thin flex h-10 shrink-0 items-center gap-0.5 overflow-x-auto border-t border-line px-3">
      <div role="radiogroup" aria-label={gs("FiltersLabel")} onKeyDown={onChipKeys} className="flex items-center gap-0.5">
        {chips.map((kind, i) => {
          const { n, capped } = counts[kind]
          const checked = filters.chip === kind
          return (
            <button
              key={kind}
              ref={(node) => {
                chipRefs.current[i] = node
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={i === stop ? 0 : -1}
              onClick={(event) => {
                onChange({ chip: checked ? null : kind })
                if (event.detail > 0) onRefocus()
              }}
              className={cn(CHIP, typed && n === 0 && "opacity-50", FOCUS)}
            >
              <AppIcon name={ITEM_ICON[kind]} size={14} />
              {gs(CHIP_LABEL[kind])}
              {typed && n ? <i className="text-[12px] not-italic tabular-nums text-ink-3">{`${formatCount(n)}${capped ? "+" : ""}`}</i> : null}
            </button>
          )
        })}
      </div>

      <span className="flex-1" />

      <button type="button" aria-pressed={filters.titleOnly} onClick={() => onChange({ titleOnly: !filters.titleOnly })} className={cn(CHIP, FOCUS)}>
        <AppIcon name="type" size={14} />
        {gs("FilterTitleOnly")}
      </button>

      <span className="inline-flex shrink-0 items-center">
        <Menu onOpenChange={(open) => !open && window.setTimeout(onRefocus, 0)}>
          <MenuTrigger asChild>
            <button
              type="button"
              aria-label={filters.edited ? `${gs("FilterEdited")}: ${gs(EDITED_LABEL[filters.edited])}` : gs("FilterEdited")}
              data-on={filters.edited ? "" : undefined}
              className={cn(CHIP, "data-[on]:bg-frame-active data-[on]:text-ink", filters.edited && "pr-6", FOCUS)}
            >
              <AppIcon name="clock" size={14} />
              {filters.edited ? gs(EDITED_LABEL[filters.edited]) : gs("FilterEdited")}
              {filters.edited ? null : <AppIcon name="chevron-down" size={13} />}
            </button>
          </MenuTrigger>
          <MenuContent align="end" opensDialog container={container} className="w-[200px]">
            <MenuCheckItem icon="circle" checked={filters.edited === null} onSelect={() => onChange({ edited: null })}>
              {gs("EditedAny")}
            </MenuCheckItem>
            {EDITED_RANGES.map((range) => (
              <MenuCheckItem key={range} icon={EDITED_ICON[range]} checked={filters.edited === range} onSelect={() => onChange({ edited: range })}>
                {gs(EDITED_LABEL[range])}
              </MenuCheckItem>
            ))}
          </MenuContent>
        </Menu>
        {filters.edited ? (
          <button
            type="button"
            aria-label={gs("FilterClearFormat", { 0: gs("FilterEdited") })}
            onClick={() => onChange({ edited: null })}
            className={cn("-ml-5 mr-1 grid size-4 place-items-center rounded text-ink-3 hover:bg-frame-active hover:text-ink", FOCUS)}
          >
            <AppIcon name="x" size={13} />
          </button>
        ) : null}
      </span>
    </div>
  )
}
