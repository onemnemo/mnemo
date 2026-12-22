/**
 * The picker of a date cell: the date fields, a month calendar, the End date and Include
 * time switches, the date and time formats, and Clear. Each change is written as it is made.
 */

import { type KeyboardEvent, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/ui/menu"
import { Switch } from "@/components/ui/switch"
import { useT } from "@/i18n/useT"
import { isComposingKey } from "@/lib/composing"
import { saveOnLeave } from "@/lib/leaving"
import { cn } from "@/lib/utils"

import { useEditDatabaseProperty } from "../api"
import type { DateValue } from "../model/date"
import { read } from "../model/registry"
import { EditorPanel } from "./EditorPanel"
import { type CellEditorProps, CellEditingContext } from "./cell-editing"
import {
  addDays,
  addMonths,
  dayOf,
  isoDay,
  monthGrid,
  parseTypedDate,
  shiftMonth,
  timeOf,
  todayOf,
  weekStartOf,
  withDay,
  withEnd,
  withTime,
  withTyped,
} from "./date-edit"
import { dateFormatChoices, dateFormatOf, type DateFormat } from "./format"

type End = "start" | "end"

// With the end date and the time format shown.
const PICKER_HEIGHT = 480

/** The text a date field shows: the locale's numeric date, which it reads back, and the time. */
function fieldText(wall: string, locale: string, format: DateFormat, hour12: boolean | undefined): string {
  const day = dayOf(wall)
  const date =
    format === "iso"
      ? day
      : new Intl.DateTimeFormat(locale, { year: "numeric", month: "numeric", day: "numeric", timeZone: "UTC" }).format(
          new Date(`${day}T00:00:00Z`),
        )
  const time = timeOf(wall)
  if (time === null) return date
  // In the app language, as the cell shows it, so "午後6:30" reads back as it is written.
  const clock = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", hour12, timeZone: "UTC" }).format(new Date(`${day}T${time}:00Z`))
  return `${date} ${clock}`
}

export function DatePicker({ gridId, cellDomId, row, property, locale, seed, beside, commit, onClose }: CellEditorProps) {
  const t = useT()
  const editing = useContext(CellEditingContext)
  const editProperty = useEditDatabaseProperty()
  const rowId = row.noteId
  const propertyId = property.id
  const databaseId = editing?.databaseId ?? ""
  const format = dateFormatOf(property.config)
  const formats = useMemo(() => dateFormatChoices(locale, new Date().getFullYear(), format), [locale, format])
  const hour12 = property.config?.hour12

  const stored = read(row, property)
  const [value, setValue] = useState<DateValue | null>(() => (stored?.kind === "date" ? stored.value : null))
  const extra = stored?.kind === "date" ? stored.extra : undefined
  const today = useMemo(() => todayOf(new Date()), [])
  const [which, setWhich] = useState<End>("start")
  const focusDay = value ? dayOf(which === "end" && value.end ? value.end : value.start) : today
  const [month, setMonth] = useState(() => ({ year: Number(focusDay.slice(0, 4)), month: Number(focusDay.slice(5, 7)) }))
  const [cursor, setCursor] = useState(focusDay)
  const weekStart = useMemo(() => weekStartOf(locale), [locale])
  const grid = monthGrid(month.year, month.month, weekStart)
  const gridRef = useRef<HTMLDivElement>(null)
  // Text typed in a field and not yet written, which the grid writes when the picker closes another way than Return.
  const pending = useRef(new Map<End, () => void>())
  useLayoutEffect(() => {
    const run = () => {
      for (const write of pending.current.values()) write()
    }
    commit.current = run
    const forget = saveOnLeave(run)
    return () => {
      forget()
      if (commit.current === run) commit.current = null
    }
  })

  const write = (next: DateValue | null) => {
    setValue(next)
    if (!editing) return
    editing.writes.write(rowId, propertyId, next === null ? null : { kind: "date", value: next, ...(extra ? { extra } : {}) })
  }

  const show = (day: string) => {
    setCursor(day)
    setMonth({ year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)) })
  }

  const pickDay = (day: string) => {
    const next = withDay(value, which, day)
    write(next)
    show(day)
    // With a range, the next pick sets the end, then the start again.
    if (next.end !== undefined) setWhich(which === "start" ? "end" : "start")
  }

  const onGridKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    let next: string | null = null
    if (event.key in step) next = addDays(cursor, step[event.key])
    else if (event.key === "PageUp" || event.key === "PageDown") next = addMonths(cursor, event.key === "PageUp" ? -1 : 1)
    else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault()
      pickDay(cursor)
      return
    } else return
    event.preventDefault()
    show(next)
    requestAnimationFrame(() => gridRef.current?.querySelector<HTMLElement>(`[data-day="${next}"]`)?.focus())
  }

  const monthLabel = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${isoDay(month.year, month.month, 1)}T00:00:00Z`),
  )
  const weekdays = grid.slice(0, 7).map((cell) =>
    new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(new Date(`${cell.iso}T00:00:00Z`)),
  )
  const fullDay = new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "UTC" })
  const inRange = (iso: string) => value?.end !== undefined && iso > dayOf(value.start) && iso < dayOf(value.end)
  const picked = (iso: string) => value !== null && (iso === dayOf(value.start) || (value.end !== undefined && iso === dayOf(value.end)))
  const hasTime = value !== null && timeOf(value.start) !== null

  return (
    <EditorPanel
      gridId={gridId}
      cellDomId={cellDomId}
      onClose={onClose}
      cover={false}
      keepPlace={beside}
      height={PICKER_HEIGHT}
      label={t("NotesEditor", "DatabaseDateCalendar")}
      className="scroll-thin w-[260px] overflow-y-auto rounded-pop p-0 data-[state=open]:animate-none"
    >
      <div className="flex flex-col gap-1 border-b border-line-soft p-2">
        <DateField
          label={t("NotesEditor", "DatabaseDateStart")}
          text={value ? fieldText(value.start, locale, format, hour12) : ""}
          seed={seed}
          autoFocus
          end="start"
          pending={pending.current}
          active={which === "start"}
          locale={locale}
          onFocus={() => setWhich("start")}
          onCommit={(parsed) => {
            write(withTyped(value, "start", parsed.day, parsed.time))
            show(parsed.day)
          }}
          onClear={() => write(null)}
          onEnter={() => onClose("enter")}
        />
        {value?.end !== undefined ? (
          <DateField
            label={t("NotesEditor", "DatabaseDateEndField")}
            text={fieldText(value.end, locale, format, hour12)}
            seed={null}
            end="end"
            pending={pending.current}
            active={which === "end"}
            locale={locale}
            onFocus={() => setWhich("end")}
            onCommit={(parsed) => {
              write(withTyped(value, "end", parsed.day, parsed.time))
              show(parsed.day)
            }}
            onClear={() => write(withEnd(value, false))}
            onEnter={() => onClose("enter")}
          />
        ) : null}
      </div>
      <div className="px-2 pt-2">
        <div className="mb-1 flex items-center gap-1">
          <span className="flex-1 truncate pl-1 text-[13.5px] font-medium text-ink">{monthLabel}</span>
          <button
            type="button"
            onClick={() => show(today)}
            className="rounded-md px-1.5 py-0.5 text-[12.5px] text-ink-3 hover:bg-frame-hover hover:text-ink"
          >
            {t("NotesEditor", "DatabaseDateToday")}
          </button>
          {(["previous", "next"] as const).map((direction) => (
            <button
              key={direction}
              type="button"
              aria-label={t("NotesEditor", direction === "previous" ? "DatabaseDatePreviousMonth" : "DatabaseDateNextMonth")}
              title={t("NotesEditor", direction === "previous" ? "DatabaseDatePreviousMonth" : "DatabaseDateNextMonth")}
              onClick={() => setMonth(shiftMonth(month.year, month.month, direction === "previous" ? -1 : 1))}
              className="grid size-6 place-items-center rounded-md text-ink-3 hover:bg-frame-hover hover:text-ink"
            >
              <AppIcon name={direction === "previous" ? "common/chevron-left" : "common/chevron-right"} size={14} />
            </button>
          ))}
        </div>
        <div role="grid" aria-label={monthLabel} ref={gridRef} onKeyDown={onGridKey} className="grid grid-cols-7 pb-1 text-center">
          {weekdays.map((name, index) => (
            <span key={index} className="pb-1 text-[11.5px] text-ink-3">
              {name}
            </span>
          ))}
          {grid.map((cell) => {
            const isPicked = picked(cell.iso)
            return (
              <button
                key={cell.iso}
                type="button"
                data-day={cell.iso}
                aria-label={fullDay.format(new Date(`${cell.iso}T00:00:00Z`))}
                tabIndex={cell.iso === cursor ? 0 : -1}
                aria-pressed={isPicked}
                aria-current={cell.iso === today ? "date" : undefined}
                onClick={() => pickDay(cell.iso)}
                className={cn(
                  "mx-auto grid size-[30px] place-items-center rounded-md text-[13px] tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  cell.inMonth ? "text-ink" : "text-ink-3",
                  inRange(cell.iso) && "bg-accent-wash",
                  isPicked ? "bg-accent text-canvas" : "hover:bg-frame-hover",
                  cell.iso === today && !isPicked && "font-semibold text-accent-ink",
                )}
              >
                {cell.day}
              </button>
            )
          })}
        </div>
      </div>
      <div className="flex flex-col border-t border-line-soft p-1">
        <SwitchRow label={t("NotesEditor", "DatabaseDateEndSwitch")} checked={value?.end !== undefined} disabled={value === null} onChange={(on) => value && write(withEnd(value, on))} />
        <ChoiceRow
          label={t("NotesEditor", "DatabaseDateFormat")}
          value={formats.find((choice) => choice.chosen)?.format ?? format}
          choices={formats.map((choice) => ({ id: choice.format, label: choice.text }))}
          onChange={(next) => editProperty.mutate({ databaseId, propertyId, set: { format: next } })}
        />
        <SwitchRow label={t("NotesEditor", "DatabaseDateIncludeTime")} checked={hasTime} disabled={value === null} onChange={(on) => value && write(withTime(value, on))} />
        {hasTime ? (
          <ChoiceRow
            label={t("NotesEditor", "DatabaseTimeFormat")}
            value={hour12 === false ? "24" : hour12 === true ? "12" : ""}
            choices={[
              { id: "12", label: t("NotesEditor", "DatabaseTime12") },
              { id: "24", label: t("NotesEditor", "DatabaseTime24") },
            ]}
            onChange={(next) => editProperty.mutate({ databaseId, propertyId, set: { hour12: next === "12" } })}
          />
        ) : null}
        <button
          type="button"
          disabled={value === null && !editing?.bulk?.mixed}
          onClick={() => {
            write(null)
            onClose("enter")
          }}
          className="flex min-h-[30px] items-center rounded-md px-2 text-left text-[13.5px] text-ink-2 hover:bg-frame-hover hover:text-ink disabled:pointer-events-none disabled:opacity-45"
        >
          {t("NotesEditor", "DatabaseDateClear")}
        </button>
      </div>
    </EditorPanel>
  )
}

function DateField({
  label,
  text,
  seed,
  autoFocus,
  end,
  pending,
  active,
  locale,
  onFocus,
  onCommit,
  onClear,
  onEnter,
}: {
  label: string
  end: End
  pending: Map<End, () => void>
  /** The value as the field shows it. */
  text: string
  /** A typed character that replaces the value. */
  seed: string | null
  autoFocus?: boolean
  active: boolean
  locale: string
  onFocus: () => void
  onCommit: (parsed: { day: string; time: string | null }) => void
  onClear: () => void
  onEnter: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState(seed ?? text)
  const [invalid, setInvalid] = useState(false)
  const changed = useRef(seed !== null)

  // A day picked in the calendar shows here, unless the field holds text being typed.
  useEffect(() => {
    if (document.activeElement === input.current && changed.current) return
    changed.current = false
    setInvalid(false)
    setDraft(text)
  }, [text])

  // The field mounts inside the panel's portal, so it can take focus as it appears.
  useLayoutEffect(() => {
    if (!autoFocus) return
    const element = input.current
    if (!element) return
    element.focus({ preventScroll: true })
    if (changed.current) element.setSelectionRange(element.value.length, element.value.length)
    else element.select()
  }, [autoFocus])

  useLayoutEffect(() => {
    pending.set(end, () => void commit())
    return () => {
      pending.delete(end)
    }
  })

  /** True when there was nothing to write or the text was written; false when it is not a date. */
  const commit = () => {
    if (!changed.current) return true
    const parsed = parseTypedDate(draft, locale)
    if (!parsed) {
      setInvalid(draft.trim() !== "")
      return draft.trim() === ""
    }
    changed.current = false
    onCommit(parsed)
    return true
  }

  /** Return in a field that was emptied takes its date away. Leaving an emptied field keeps the date. */
  const enter = () => {
    if (changed.current && draft.trim() === "" && text !== "") {
      changed.current = false
      onClear()
    } else if (!commit()) return
    onEnter()
  }

  return (
    <input
      ref={input}
      value={draft}
      aria-label={label}
      aria-invalid={invalid || undefined}
      spellCheck={false}
      onFocus={onFocus}
      onChange={(event) => {
        changed.current = true
        setInvalid(false)
        setDraft(event.target.value)
      }}
      onBlur={() => void commit()}
      onKeyDown={(event) => {
        if (isComposingKey(event)) return
        if (event.key === "Enter") {
          event.preventDefault()
          enter()
        }
      }}
      className={cn(
        "h-8 w-full rounded-md border bg-frame-hover px-2 text-[14px] text-ink outline-none",
        invalid ? "border-danger-ink" : active ? "border-accent" : "border-line",
      )}
    />
  )
}

function SwitchRow({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className={cn("flex min-h-[30px] items-center justify-between gap-2 rounded-md px-2 text-[13.5px] text-ink-2", disabled && "opacity-45")}>
      <span className="truncate">{label}</span>
      <Switch checked={checked} onChange={onChange} label={label} disabled={disabled} />
    </div>
  )
}

function ChoiceRow({
  label,
  value,
  choices,
  onChange,
}: {
  label: string
  value: string
  choices: { id: string; label: string }[]
  onChange: (id: string) => void
}) {
  const current = choices.find((choice) => choice.id === value)
  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          className="flex min-h-[30px] items-center gap-2 rounded-md px-2 text-left text-[13.5px] text-ink-2 outline-none hover:bg-frame-hover hover:text-ink focus-visible:bg-frame-hover data-[state=open]:bg-frame-hover"
        >
          <span className="flex-1 truncate">{label}</span>
          {current ? <span className="truncate text-[12.5px] text-ink-3">{current.label}</span> : null}
          <AppIcon name="common/chevron-right" size={12} className="shrink-0 text-ink-3" />
        </button>
      </MenuTrigger>
      <MenuContent side="right" align="start">
        <MenuRadioGroup value={value} onValueChange={onChange}>
          {choices.map((choice) => (
            <MenuRadioItem key={choice.id} value={choice.id}>
              {choice.label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  )
}
