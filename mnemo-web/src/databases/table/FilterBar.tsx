/** The bar under the tabs while a view has a filter or a sort: the sort pill, a pill per filter, then "+ Filter". */

import type { ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { intlLocale } from "@/i18n/intl-locale"
import { tPlural } from "@/i18n/plural"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { DatabaseSchema, View, ViewFilter, ViewSort } from "../model/schema"
import { propertyLabel } from "./column-edits"
import { FilterEditor } from "./FilterEditor"
import { activeSortNames, filterSummary, itemsOf, pickableProperties, usablePropertyOf } from "./filter-model"
import { PropertyMenu } from "./PropertyMenu"
import { SortEditor } from "./SortEditor"
import type { ViewActions } from "./use-view-actions"

/** The pill whose popover is open: the sort pill or one filter. */
export type OpenPill = { readonly kind: "sort" } | { readonly kind: "filter"; readonly id: string }

const PILL_CLASS =
  "inline-flex h-7 max-w-[280px] items-center gap-1.5 rounded-full border px-2.5 text-[13px] whitespace-nowrap outline-none"
const ACTIVE_CLASS = "border-line bg-canvas text-ink"
const ACCENT_CLASS = "border-accent/40 bg-accent-wash text-accent-ink"
const INACTIVE_CLASS = "border-line-soft bg-frame text-ink-3"
const BUTTON_CLASS =
  "transition-colors duration-[var(--duration-fast)] hover:bg-frame-hover focus-visible:outline-2 focus-visible:outline-accent data-[state=open]:bg-frame-hover"

/** A pill is a button that opens its popover, or plain text when the table cannot be edited. */
function Pill({ id, inactive, editable, accent = false, children }: { id: string; inactive: boolean; editable: boolean; accent?: boolean; children: ReactNode }) {
  const className = cn(PILL_CLASS, inactive ? INACTIVE_CLASS : accent ? ACCENT_CLASS : ACTIVE_CLASS)
  if (!editable) {
    return (
      <span data-pill={id} data-inactive={inactive ? "" : undefined} className={className}>
        {children}
      </span>
    )
  }
  return (
    <PopoverTrigger asChild>
      <button type="button" data-pill={id} data-inactive={inactive ? "" : undefined} className={cn(className, BUTTON_CLASS)}>
        {children}
      </button>
    </PopoverTrigger>
  )
}

/** Puts the first field of the opened popover under the caret, and falls back to the panel itself. */
function focusFirstField(event: Event) {
  event.preventDefault()
  const content = event.target
  if (content instanceof HTMLElement) (content.querySelector<HTMLElement>("input") ?? content).focus()
}

function SortPill({
  schema,
  sorts,
  inactiveIds,
  editable,
  actions,
  open,
  onOpenChange,
}: {
  schema: DatabaseSchema
  sorts: readonly ViewSort[]
  inactiveIds: ReadonlySet<string>
  editable: boolean
  actions: ViewActions | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const t = useT()
  const names = activeSortNames(schema, sorts, inactiveIds, t)
  // Two names fit on the pill; more read as a count.
  const text = names.length === 0 ? tPlural(t, "NotesEditor", "DatabaseSortCount", sorts.length) : names.length <= 2 ? names.join(", ") : tPlural(t, "NotesEditor", "DatabaseSortCount", names.length)
  // One sort shows its direction; several show both arrows.
  const only = names.length === 1 && sorts.length === 1 ? sorts[0] : undefined
  const arrow = only ? (only.direction === "desc" ? "arrow-down" : "arrow-up") : "arrow-up-down"
  return (
    <Popover open={editable && open} onOpenChange={onOpenChange}>
      <Pill id="sort" inactive={names.length === 0} editable={editable} accent>
        <AppIcon name={arrow} size={13} className="shrink-0" />
        <span className="truncate">{text}</span>
      </Pill>
      {editable && actions ? (
        <PopoverContent label={t("NotesEditor", "DatabaseSortButton")} onOpenAutoFocus={focusFirstField} className="w-[340px]">
          <SortEditor schema={schema} sorts={sorts} inactiveIds={inactiveIds} actions={actions} onClose={() => onOpenChange(false)} />
        </PopoverContent>
      ) : null}
    </Popover>
  )
}

function FilterPill({
  schema,
  filter,
  inactive,
  editable,
  actions,
  open,
  onOpenChange,
}: {
  schema: DatabaseSchema
  filter: ViewFilter
  inactive: boolean
  editable: boolean
  actions: ViewActions | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const t = useT()
  const locale = intlLocale(useI18nStore((state) => state.language))
  const property = usablePropertyOf(schema, filter.propertyId)
  return (
    <Popover open={editable && open} onOpenChange={onOpenChange}>
      <Pill id={filter.id} inactive={inactive || !property} editable={editable}>
        {property ? (
          <>
            <span className="truncate font-medium">{propertyLabel(property, t)}</span>{" "}
            <span className="truncate text-ink-2">{filterSummary(property, filter, t, locale)}</span>
          </>
        ) : (
          <span className="truncate">{t("NotesEditor", "DatabasePropertyUnavailable")}</span>
        )}
      </Pill>
      {editable && actions ? (
        <PopoverContent label={t("NotesEditor", "DatabaseFilterButton")} onOpenAutoFocus={focusFirstField} className="w-[272px]">
          <FilterEditor property={property} filter={filter} actions={actions} onClose={() => onOpenChange(false)} />
        </PopoverContent>
      ) : null}
    </Popover>
  )
}

export function FilterBar({
  schema,
  view,
  inactiveFilterIds,
  inactiveSortIds,
  editable,
  actions,
  openPill,
  onOpenPill,
}: {
  schema: DatabaseSchema
  view: View
  inactiveFilterIds: ReadonlySet<string>
  inactiveSortIds: ReadonlySet<string>
  editable: boolean
  actions: ViewActions | null
  openPill: OpenPill | null
  onOpenPill: (pill: OpenPill | null) => void
}) {
  const t = useT()
  const filters = itemsOf(view.filters)
  const sorts = itemsOf(view.sorts)
  return (
    <div data-database-bar role="group" aria-label={t("NotesEditor", "DatabaseFilterBar")} className="mb-2 flex flex-wrap items-center gap-1.5">
      {sorts.length > 0 ? (
        <SortPill
          schema={schema}
          sorts={sorts}
          inactiveIds={inactiveSortIds}
          editable={editable}
          actions={actions}
          open={openPill?.kind === "sort"}
          onOpenChange={(open) => onOpenPill(open ? { kind: "sort" } : null)}
        />
      ) : null}
      {filters.map((filter) => (
        <FilterPill
          key={filter.id}
          schema={schema}
          filter={filter}
          inactive={inactiveFilterIds.has(filter.id)}
          editable={editable}
          actions={actions}
          open={openPill?.kind === "filter" && openPill.id === filter.id}
          onOpenChange={(open) => onOpenPill(open ? { kind: "filter", id: filter.id } : null)}
        />
      ))}
      {editable && actions ? (
        <PropertyMenu
          properties={pickableProperties(schema)}
          onPick={(property) =>
            void actions.addFilter(property).then((id) => {
              if (id !== null) onOpenPill({ kind: "filter", id })
            })
          }
        >
          <Button
            variant="ghost"
            size="sm"
            icon={<AppIcon name="plus" size={13} />}
            className="rounded-full px-2 font-normal text-ink-3 data-[state=open]:bg-frame-hover"
          >
            {t("NotesEditor", "DatabaseFilterAdd")}
          </Button>
        </PropertyMenu>
      ) : null}
    </div>
  )
}
