/** The popover of a filter pill: the condition, the value field for the property's type, and Delete filter. */

import { useCallback, useEffect, useRef, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { IconButton } from "@/components/ui/icon-button"
import { Menu, MenuCheckItem, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu"
import { Segmented } from "@/components/ui/segmented"
import { intlLocale } from "@/i18n/intl-locale"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"

import { specOf } from "../model/registry"
import type { Property, ViewFilter } from "../model/schema"
import { propertyLabel } from "./column-edits"
import { OptionPill } from "./CellView"
import { addDays, todayOf } from "./date-edit"
import {
  carryValue,
  conditionLabelKey,
  daysOf,
  numberTextOf,
  optionIdsOf,
  parseDayText,
  rangeValueOf,
  textValueOf,
  valueKindOf,
} from "./filter-model"
import { parsePropertyNumber } from "./number-input"
import { liveOptions } from "./option-list"
import type { ViewActions } from "./use-view-actions"

/** Typed values reach the host this long after the last key, and at once when the popover closes. */
const WRITE_DELAY = 300

function useDebouncedWrite() {
  const timer = useRef<number | null>(null)
  const pending = useRef<(() => void) | null>(null)
  const stop = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
  }, [])
  const flush = useCallback(() => {
    stop()
    const run = pending.current
    pending.current = null
    run?.()
  }, [stop])
  const schedule = useCallback(
    (run: () => void) => {
      pending.current = run
      stop()
      timer.current = window.setTimeout(flush, WRITE_DELAY)
    },
    [stop, flush],
  )
  const cancel = useCallback(() => {
    stop()
    pending.current = null
  }, [stop])
  useEffect(() => flush, [flush])
  return { schedule, cancel, flush }
}

const FIELD_CLASS =
  "h-8 w-full min-w-0 rounded-md border border-line bg-transparent px-2 text-[13.5px] text-ink outline-none placeholder:text-ink-3 focus:border-accent"

function TextValue({ filter, onWrite }: { filter: ViewFilter; onWrite: (value: string | null) => void }) {
  const t = useT()
  const [text, setText] = useState(() => textValueOf(filter.value))
  return (
    <input
      value={text}
      maxLength={500}
      aria-label={t("NotesEditor", "DatabaseFilterValue")}
      placeholder={t("NotesEditor", "DatabaseFilterTextPlaceholder")}
      onChange={(event) => {
        setText(event.target.value)
        onWrite(event.target.value === "" ? null : event.target.value)
      }}
      className={FIELD_CLASS}
    />
  )
}

function NumberValue({ property, filter, onWrite }: { property: Property; filter: ViewFilter; onWrite: (value: number | null) => void }) {
  const t = useT()
  const locale = intlLocale(useI18nStore((state) => state.language))
  const [text, setText] = useState(() => numberTextOf(filter.value, locale))
  return (
    <input
      inputMode="decimal"
      value={text}
      aria-label={t("NotesEditor", "DatabaseFilterValue")}
      placeholder={t("NotesEditor", "DatabaseFilterNumberPlaceholder")}
      onChange={(event) => {
        setText(event.target.value)
        // A half typed number such as "-" waits until it reads as one.
        const parsed = parsePropertyNumber(event.target.value, property.config, locale)
        if (parsed.kind === "empty") onWrite(null)
        else if (parsed.kind === "number") onWrite(parsed.value)
      }}
      className={FIELD_CLASS}
    />
  )
}

/** The quick days next to the day field: the label key and how many days from today. */
const DAY_PRESETS = [
  { key: "DatabaseFilterToday", offset: 0 },
  { key: "DatabaseFilterTomorrow", offset: 1 },
  { key: "DatabaseFilterYesterday", offset: -1 },
  { key: "DatabaseFilterWeekAgo", offset: -7 },
  { key: "DatabaseFilterWeekAhead", offset: 7 },
] as const

function DayValue({ filter, onWrite }: { filter: ViewFilter; onWrite: (value: { start: string } | null, now?: boolean) => void }) {
  const t = useT()
  const [text, setText] = useState(() => daysOf(filter.value).start)
  return (
    <div className="flex gap-1.5">
      <input
        value={text}
        maxLength={10}
        aria-label={t("NotesEditor", "DatabaseFilterDay")}
        placeholder={t("NotesEditor", "DatabaseFilterDayPlaceholder")}
        onChange={(event) => {
          setText(event.target.value)
          if (event.target.value.trim() === "") onWrite(null)
          else {
            const day = parseDayText(event.target.value)
            if (day !== null) onWrite({ start: day })
          }
        }}
        className={FIELD_CLASS}
      />
      <Menu>
        <MenuTrigger asChild>
          <IconButton icon="calendar-days" iconSize={15} label={t("NotesEditor", "DatabaseFilterQuickDay")} className="shrink-0" />
        </MenuTrigger>
        <MenuContent align="end" className="w-[200px]">
          {DAY_PRESETS.map((preset) => (
            <MenuItem
              key={preset.key}
              onSelect={() => {
                const day = addDays(todayOf(new Date()), preset.offset)
                setText(day)
                onWrite({ start: day }, true)
              }}
            >
              {t("NotesEditor", preset.key)}
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
    </div>
  )
}

function RangeValue({ filter, onWrite }: { filter: ViewFilter; onWrite: (value: { start: string; end: string } | null) => void }) {
  const t = useT()
  const [days, setDays] = useState(() => daysOf(filter.value))
  const change = (next: { start: string; end: string }) => {
    setDays(next)
    if (next.start.trim() === "" && next.end.trim() === "") onWrite(null)
    else {
      const range = rangeValueOf(next.start, next.end)
      if (range) onWrite(range)
    }
  }
  return (
    <div className="flex gap-1.5">
      <input
        value={days.start}
        maxLength={10}
        aria-label={t("NotesEditor", "DatabaseFilterDayStart")}
        placeholder={t("NotesEditor", "DatabaseFilterDayPlaceholder")}
        onChange={(event) => change({ ...days, start: event.target.value })}
        className={FIELD_CLASS}
      />
      <input
        value={days.end}
        maxLength={10}
        aria-label={t("NotesEditor", "DatabaseFilterDayEnd")}
        placeholder={t("NotesEditor", "DatabaseFilterDayPlaceholder")}
        onChange={(event) => change({ ...days, end: event.target.value })}
        className={FIELD_CLASS}
      />
    </div>
  )
}

function OptionsValue({ property, filter, onChange }: { property: Property; filter: ViewFilter; onChange: (ids: string[]) => void }) {
  const t = useT()
  const options = liveOptions(property)
  // Ticks run on this list, seeded once: two quick ticks both count before the host answers the first.
  const [picked, setPicked] = useState(() => optionIdsOf(filter.value))
  const latest = useRef(picked)
  if (options.length === 0) return <p className="px-1 py-1 text-[13px] text-ink-3">{t("NotesEditor", "DatabaseFilterNoOptions")}</p>
  const toggle = (id: string) => {
    const next = latest.current.includes(id) ? latest.current.filter((other) => other !== id) : [...latest.current, id]
    latest.current = next
    setPicked(next)
    onChange(next)
  }
  return (
    <ul className="m-0 max-h-[220px] list-none overflow-y-auto p-0">
      {options.map((option) => {
        const name = (option.name ?? "").trim() === "" ? t("NotesEditor", "DatabaseOptionUnnamed") : (option.name ?? "")
        return (
          <li key={option.id} data-option-id={option.id}>
            <label className="flex min-h-[30px] cursor-pointer items-center gap-2.5 rounded-md px-2 text-[13.5px] text-ink-2 hover:bg-frame-hover">
              <Checkbox checked={picked.includes(option.id)} label={name} onToggle={() => toggle(option.id)} />
              <OptionPill name={name} color={option.color} />
            </label>
          </li>
        )
      })}
    </ul>
  )
}

function ConditionMenu({
  property,
  filter,
  onChoose,
}: {
  property: Property
  filter: ViewFilter
  onChoose: (condition: string) => void
}) {
  const t = useT()
  const conditions = specOf(property.type)?.conditions ?? []
  const current = filter.condition === undefined ? "" : t("NotesEditor", conditionLabelKey(filter.condition))
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button
          variant="outline"
          aria-label={t("NotesEditor", "DatabaseFilterCondition")}
          trailing={<AppIcon name="chevron-down" size={13} className="text-ink-3" />}
          className="w-full justify-between font-normal"
        >
          <span className="truncate">{current}</span>
        </Button>
      </MenuTrigger>
      <MenuContent className="w-[240px]">
        {conditions.map((condition) => (
          <MenuCheckItem key={condition} checked={condition === filter.condition} onSelect={() => onChoose(condition)}>
            {t("NotesEditor", conditionLabelKey(condition))}
          </MenuCheckItem>
        ))}
      </MenuContent>
    </Menu>
  )
}

export function FilterEditor({
  property,
  filter,
  actions,
  onClose,
}: {
  /** Undefined when the filter's property is deleted or unknown: the filter can only be removed. */
  property: Property | undefined
  filter: ViewFilter
  actions: ViewActions
  onClose: () => void
}) {
  const t = useT()
  const writes = useDebouncedWrite()
  const remove = () => {
    writes.cancel()
    actions.deleteFilter(filter.id)
    onClose()
  }
  const setValue = (value: NonNullable<unknown> | null, now = false) => {
    const write = () => actions.editFilter(filter.id, value === null ? { clearValue: true } : { value })
    if (now) {
      writes.cancel()
      write()
    } else writes.schedule(write)
  }

  if (!property) {
    return (
      <div className="flex flex-col gap-2 p-1">
        <p className="px-1 text-[13px] text-ink-3">{t("NotesEditor", "DatabaseFilterUnavailableBody")}</p>
        <Button variant="danger" size="sm" icon={<AppIcon name="trash-2" size={14} />} onClick={remove} className="justify-start">
          {t("NotesEditor", "DatabaseFilterDelete")}
        </Button>
      </div>
    )
  }

  const kind = valueKindOf(property, filter.condition)
  const spec = specOf(property.type)
  const chooseCondition = (condition: string) => {
    if (condition === filter.condition) return
    // A value still waiting would land after the change: it goes first when it still fits, and is dropped when it does not.
    if (valueKindOf(property, condition) === kind) writes.flush()
    else writes.cancel()
    const kept = carryValue(property, filter.condition, condition, filter.value)
    actions.editFilter(filter.id, kept === undefined ? { condition, clearValue: filter.value !== undefined } : { condition })
  }
  return (
    <div className="flex flex-col gap-1.5 p-1">
      <div className="flex items-center gap-2 pl-1">
        {spec ? <AppIcon name={spec.icon} size={14} className="shrink-0 text-ink-3" /> : null}
        <span className="flex-1 truncate text-[13px] font-medium text-ink-2">{propertyLabel(property, t)}</span>
        <IconButton icon="trash-2" iconSize={14} label={t("NotesEditor", "DatabaseFilterDelete")} onClick={remove} className="p-1" />
      </div>
      <ConditionMenu property={property} filter={filter} onChoose={chooseCondition} />
      {kind === "text" ? <TextValue key={kind} filter={filter} onWrite={setValue} /> : null}
      {kind === "number" ? <NumberValue key={kind} property={property} filter={filter} onWrite={setValue} /> : null}
      {kind === "day" ? <DayValue key={kind} filter={filter} onWrite={setValue} /> : null}
      {kind === "range" ? <RangeValue key={kind} filter={filter} onWrite={setValue} /> : null}
      {kind === "options" ? (
        <OptionsValue
          property={property}
          filter={filter}
          onChange={(ids) => actions.editFilter(filter.id, ids.length === 0 ? { clearValue: true } : { value: ids })}
        />
      ) : null}
      {kind === "check" ? (
        <Segmented
          label={t("NotesEditor", "DatabaseFilterValue")}
          value={filter.value === false ? "false" : "true"}
          options={[
            { value: "true", label: t("NotesEditor", "DatabaseChecked") },
            { value: "false", label: t("NotesEditor", "DatabaseUnchecked") },
          ]}
          onChange={(next) => actions.editFilter(filter.id, { value: next === "true" })}
        />
      ) : null}
    </div>
  )
}
