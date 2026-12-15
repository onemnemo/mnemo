/** Unlike table cells, values on a row page are shown in full. */

import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { DatabaseRow } from "../api"
import { read, readInstant, specOf } from "../model/registry"
import type { Property } from "../model/schema"
import { CellView, Pill } from "../table/CellView"
import { linkTarget } from "../table/link-target"
import { optionOf } from "../table/option-tint"

/** The link for a URL, email or phone value. Null otherwise. */
export function rowLink(row: DatabaseRow, property: Property): string | null {
  const cell = specOf(property.type) === null ? null : read(row, property)
  return cell?.kind === "text" ? linkTarget(property.type, cell.value) : null
}

/** A deleted option counts as empty. */
function isEmptyValue(row: DatabaseRow, property: Property): boolean {
  if (specOf(property.type) === null) return row.values[property.id] === undefined
  if (property.type === "created" || property.type === "edited") return readInstant(row, property.type) === null
  const cell = read(row, property)
  if (cell === null) return true
  const named = (id: string) => {
    const option = optionOf(property, id)
    return option !== undefined && option.deleted !== true && (option.name ?? "") !== ""
  }
  if (cell.kind === "text") return cell.value === ""
  if (cell.kind === "option") return !named(cell.optionId)
  if (cell.kind === "multi") return !cell.optionIds.some(named)
  return false
}

/** `links` controls whether clicking link text opens it. */
export function RowValue({ row, property, locale, links }: { row: DatabaseRow; property: Property; locale: string; links: boolean }) {
  const t = useT()
  if (isEmptyValue(row, property)) return <span className="text-ink-3">{t("NotesEditor", "DatabaseRowValueEmpty")}</span>

  const cell = specOf(property.type) === null ? null : read(row, property)
  if (cell?.kind === "text") {
    const link = links && linkTarget(property.type, cell.value) !== null
    return (
      <span data-cell-link={link ? "" : undefined} className={cn("min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]", link && "cursor-pointer text-accent-ink hover:underline")}>
        {cell.value}
      </span>
    )
  }
  if (cell?.kind === "multi") {
    return (
      <span className="flex min-w-0 flex-wrap items-center gap-1">
        {cell.optionIds.map((id) => (
          <Pill key={id} property={property} optionId={id} />
        ))}
      </span>
    )
  }
  return <CellView row={row} property={property} locale={locale} showIcon={false} />
}
