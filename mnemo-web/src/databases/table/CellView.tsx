/**
 * One cell of a row, drawn read only. The value is read through the registry, so a cell stored under an
 * earlier type shows as the current type reads it.
 */

import { memo, useContext } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"
import { Checkbox } from "@/components/ui/checkbox"
import { TagPill } from "@/components/ui/tag-pill"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { DatabaseRow } from "../api"
import type { CellValue } from "../model/cell"
import { read, readInstant, specOf } from "../model/registry"
import type { Property } from "../model/schema"
import { dateFormatOf, formatDateCell, formatInstantCell, formatNumberCell } from "./format"
import { CellEditingContext } from "./cell-editing"
import { linkTarget, linkText } from "./link-target"
import { statusGroupOf } from "./option-list"
import { hueOf, optionOf } from "./option-tint"
import { STATUS_GLYPH } from "./status-glyph"

const MUTED = "truncate text-ink-3"
export const LINK = "truncate cursor-pointer text-accent-ink hover:underline"

/**
 * A tinted rectangle with the option's name. A status is a round pill led by its group glyph, so it
 * reads apart from a select. A colour with no hue draws as a neutral wash.
 */
export function OptionPill({ name, color, glyph }: { name: string; color: string | undefined; glyph?: IconName }) {
  const hue = hueOf(color)
  const shape = cn("max-w-full shrink-0 py-0.5 text-[12px] leading-4 font-medium whitespace-nowrap", glyph ? "gap-1 rounded-[var(--radius-pill)] pr-2.5 pl-1.5" : "rounded-sm px-2")
  const content = (
    <>
      {glyph ? <AppIcon name={glyph} size={12} strokeWidth={2.2} className="shrink-0" /> : null}
      <span className="truncate">{name}</span>
    </>
  )
  return hue === null ? (
    <span className={cn(shape, "inline-flex items-center bg-frame-active text-ink-2")} data-status={glyph ? "" : undefined}>{content}</span>
  ) : (
    <TagPill hue={hue} className={shape} data-status={glyph ? "" : undefined}>
      {content}
    </TagPill>
  )
}

/** A deleted option draws nothing, as one with no name does. */
export function Pill({ property, optionId }: { property: Property; optionId: string }) {
  const option = optionOf(property, optionId)
  if (option === undefined || option.deleted === true || option.name === undefined || option.name === "") return null
  return <OptionPill name={option.name} color={option.color} glyph={property.type === "status" ? STATUS_GLYPH[statusGroupOf(option)] : undefined} />
}

/** Options on one line. Laid out as text, so the ones with no room give way whole to an ellipsis. */
export function PillLine({ property, optionIds }: { property: Property; optionIds: readonly string[] }) {
  return (
    <span className="block min-w-0 truncate text-[13px] leading-5 text-ink-3 [&>*]:align-top [&>*+*]:ml-1">
      {optionIds.map((id) => (
        <Pill key={id} property={property} optionId={id} />
      ))}
    </span>
  )
}

function describeRaw(value: unknown): string {
  try {
    return JSON.stringify(value) ?? ""
  } catch {
    return ""
  }
}

function TitleCell({ row, showIcon }: { row: DatabaseRow; showIcon: boolean }) {
  const t = useT()
  const untitled = row.title.trim() === ""
  return (
    <>
      {showIcon ? (
        row.emoji ? (
          <span className="shrink-0 text-[15px] leading-none">{row.emoji}</span>
        ) : (
          <AppIcon name="file-text" size={15} className="shrink-0 text-ink-3" />
        )
      ) : null}
      <span data-title-text className={cn("truncate", untitled ? "text-ink-3" : "text-ink")}>
        {untitled ? t("NotesEditor", "DatabaseRowUntitled") : row.title}
      </span>
    </>
  )
}

/** A checkbox that ticks on a click where the table can be edited. Focus stays with the grid, which keeps the arrow keys. */
function CheckCell({ checked, rowId, property }: { checked: boolean; rowId: string; property: Property }) {
  const t = useT()
  const editing = useContext(CellEditingContext)
  return (
    <span className="flex" onMouseDown={(event) => event.preventDefault()}>
      <Checkbox
        checked={checked}
        disabled={editing === null}
        tabIndex={-1}
        onToggle={() => editing?.writes.toggle(rowId, property.id)}
        label={t("NotesEditor", checked ? "DatabaseChecked" : "DatabaseUnchecked")}
      />
    </span>
  )
}

function Typed({ cell, rowId, property, locale }: { cell: CellValue; rowId: string; property: Property; locale: string }) {
  switch (cell.kind) {
    case "text":
      if (cell.value === "") return null
      if (property.type === "url" || property.type === "email" || property.type === "phone") {
        // Text that is not a link the app may open stays plain.
        return linkTarget(property.type, cell.value) === null ? (
          <span className="truncate">{cell.value}</span>
        ) : (
          <span data-cell-link className={LINK}>
            {linkText(property.type, cell.value)}
          </span>
        )
      }
      return <span className="truncate">{cell.value}</span>
    case "number":
      return <span className="truncate tabular-nums">{formatNumberCell(cell.value, property.config, locale)}</span>
    case "option":
      return cell.optionId === "" ? null : <Pill property={property} optionId={cell.optionId} />
    case "multi":
      return <PillLine property={property} optionIds={cell.optionIds} />
    case "date":
      return <span className="truncate">{formatDateCell(cell.value, locale, property.config?.hour12, dateFormatOf(property.config))}</span>
    case "check":
      return <CheckCell checked={cell.value} rowId={rowId} property={property} />
    default:
      return <Newer>{describeRaw(cell.kind === "raw" ? cell.json : cell)}</Newer>
  }
}

/** A value this build cannot read, shown as stored and never edited. */
function Newer({ children }: { children: string }) {
  const t = useT()
  return (
    <span title={t("NotesEditor", "DatabaseCellNewer")} className={MUTED}>
      {children}
    </span>
  )
}

export interface CellViewProps {
  row: DatabaseRow
  property: Property
  locale: string
  /** The title cell shows the row's page icon when true. */
  showIcon: boolean
}

function CellViewImpl({ row, property, locale, showIcon }: CellViewProps) {
  const type = property.type
  if (specOf(type) === null) {
    const stored = row.values[property.id]
    return stored === undefined ? null : <Newer>{describeRaw(stored.kind === "raw" ? stored.json : stored)}</Newer>
  }
  if (type === "title") return <TitleCell row={row} showIcon={showIcon} />
  if (type === "created" || type === "edited") {
    const instant = readInstant(row, type)
    return instant === null ? null : (
      <span className="truncate text-ink-2">{formatInstantCell(instant, locale, property.config?.hour12)}</span>
    )
  }
  const cell = read(row, property)
  if (cell === null) {
    // An empty checkbox still draws its box.
    return type === "check" ? <CheckCell checked={false} rowId={row.noteId} property={property} /> : null
  }
  return <Typed cell={cell} rowId={row.noteId} property={property} locale={locale} />
}

export const CellView = memo(CellViewImpl)
