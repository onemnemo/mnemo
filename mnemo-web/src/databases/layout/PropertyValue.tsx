/**
 * One cell of a row drawn read only and compact, for board cards and list rows. Values look as they do
 * in the table, but nothing here edits or follows a link: a press on a card or a list row opens the row.
 */

import { memo } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { DatabaseRow } from "../api"
import { read, specOf } from "../model/registry"
import type { Property } from "../model/schema"
import { CellView, Pill } from "../table/CellView"
import { propertyLabel } from "../table/column-edits"

function PropertyValueImpl({
  row,
  property,
  locale,
  wrap,
}: {
  row: DatabaseRow
  property: Property
  locale: string
  /** Text wraps to three lines and pills to more lines, as on a card; otherwise everything stays on one line. */
  wrap: boolean
}) {
  const t = useT()
  const cell = specOf(property.type) === null ? null : read(row, property)
  if (cell?.kind === "text") {
    return <span className={cn("min-w-0 text-ink", wrap ? "line-clamp-3 break-words whitespace-pre-wrap" : "truncate")}>{cell.value}</span>
  }
  if (cell?.kind === "check") {
    return (
      <span className="flex min-w-0 items-center gap-1.5 text-ink-2">
        <AppIcon name="square-check" size={14} className="shrink-0" />
        <span className="truncate">{propertyLabel(property, t)}</span>
      </span>
    )
  }
  if (cell?.kind === "multi") {
    return (
      <span className={cn("flex min-w-0 items-center gap-1", wrap ? "flex-wrap" : "overflow-hidden")}>
        {cell.optionIds.map((id) => (
          <Pill key={id} property={property} optionId={id} />
        ))}
      </span>
    )
  }
  return (
    <span className="flex min-w-0 items-center text-ink">
      <CellView row={row} property={property} locale={locale} showIcon={false} />
    </span>
  )
}

export const PropertyValue = memo(PropertyValueImpl)
