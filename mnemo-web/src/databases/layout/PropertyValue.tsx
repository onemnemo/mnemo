/**
 * One cell of a row drawn read only and compact, for board cards and list rows. Values look as they do
 * in the table, but nothing here edits. The view opens a pressed link, and any other press opens the row.
 */

import { memo } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { DatabaseRow } from "../api"
import { read, readInstant, specOf } from "../model/registry"
import type { Property } from "../model/schema"
import { CellView, LINK, Pill, PillLine } from "../table/CellView"
import { propertyLabel } from "../table/column-edits"
import { dateFormatOf, formatDateCell, formatInstantCell } from "../table/format"
import { linkTarget, linkText } from "../table/link-target"

function PropertyValueImpl({
  row,
  property,
  locale,
  wrap,
  muted = false,
}: {
  row: DatabaseRow
  property: Property
  locale: string
  /** Text wraps to three lines and pills to more lines, as on a card; otherwise everything stays on one line. */
  wrap: boolean
  /** Draws plain values such as numbers and dates in the secondary ink, so they sit behind the title. */
  muted?: boolean
}) {
  const t = useT()
  const thisYear = new Date().getFullYear()
  if (property.type === "created" || property.type === "edited") {
    const instant = readInstant(row, property.type)
    return instant === null ? null : <span className="truncate text-ink-2">{formatInstantCell(instant, locale, property.config?.hour12, thisYear)}</span>
  }
  const cell = specOf(property.type) === null ? null : read(row, property)
  if (cell?.kind === "text") {
    const target = linkTarget(property.type, cell.value)
    if (target !== null) {
      return (
        <span data-cell-link={target} className={LINK}>
          {linkText(property.type, cell.value)}
        </span>
      )
    }
    return <span className={cn("min-w-0 text-ink", wrap ? "line-clamp-3 break-words whitespace-pre-wrap" : "truncate")}>{cell.value}</span>
  }
  if (cell?.kind === "date") {
    return <span className={cn("truncate", muted ? "text-ink-2" : "text-ink")}>{formatDateCell(cell.value, locale, property.config?.hour12, dateFormatOf(property.config), thisYear)}</span>
  }
  if (cell?.kind === "check") {
    // On one line the value has a place of its own, where the tick alone says enough.
    if (!wrap) {
      const label = propertyLabel(property, t)
      return (
        <span title={label} className="flex shrink-0 text-ink-2">
          <AppIcon name="square-check" size={14} title={label} />
        </span>
      )
    }
    return (
      <span className="flex min-w-0 items-center gap-1.5 text-ink-2">
        <AppIcon name="square-check" size={14} className="shrink-0" />
        <span className="truncate">{propertyLabel(property, t)}</span>
      </span>
    )
  }
  if (cell?.kind === "multi") {
    if (!wrap) return <PillLine property={property} optionIds={cell.optionIds} />
    return (
      <span className="flex min-w-0 flex-wrap items-center gap-1">
        {cell.optionIds.map((id) => (
          <Pill key={id} property={property} optionId={id} />
        ))}
      </span>
    )
  }
  if (cell?.kind === "number" && wrap) {
    // A number says nothing without its name, and a card has no column header.
    return (
      <span className="flex min-w-0 items-center gap-1.5 text-ink-2">
        <span className="truncate text-ink-3">{propertyLabel(property, t)}</span>
        <CellView row={row} property={property} locale={locale} showIcon={false} />
      </span>
    )
  }
  return (
    <span className={cn("flex min-w-0 items-center", muted ? "text-ink-2" : "text-ink")}>
      <CellView row={row} property={property} locale={locale} showIcon={false} />
    </span>
  )
}

export const PropertyValue = memo(PropertyValueImpl)
