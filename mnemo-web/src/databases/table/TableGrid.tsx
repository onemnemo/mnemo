/** The grid of a table view: a sticky header strip over the rows of every group as one windowed list. */

import { memo, useCallback, useMemo, useRef, type CSSProperties } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { IconButton } from "@/components/ui/icon-button"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { DatabaseRow } from "../api"
import { specOf } from "../model/registry"
import type { DatabaseSchema, Property, View } from "../model/schema"
import { groupPropertyOf, type ViewGroupResult } from "../view/engine"
import { CellView, OptionPill } from "./CellView"
import { optionOf } from "./option-tint"
import { ROW_HEIGHT, useWindowedRows } from "./use-window"
import { columnWidth } from "./column-width"

const GROUP_ROW = ROW_HEIGHT

type Entry =
  | { readonly kind: "group"; readonly key: string; readonly group: ViewGroupResult; readonly collapsed: boolean }
  | { readonly kind: "row"; readonly key: string; readonly row: DatabaseRow }

function entriesOf(groups: readonly ViewGroupResult[], collapsed: ReadonlySet<string>): Entry[] {
  const entries: Entry[] = []
  for (const group of groups) {
    const grouped = group.key !== "all"
    const isCollapsed = grouped && collapsed.has(group.key)
    if (grouped) entries.push({ kind: "group", key: `g:${group.key}`, group, collapsed: isCollapsed })
    if (isCollapsed) continue
    for (const row of group.rows) entries.push({ kind: "row", key: `${group.key}:${row.noteId}`, row })
  }
  return entries
}

function HeaderCell({ property, width, last }: { property: Property; width: number; last: boolean }) {
  const t = useT()
  const spec = specOf(property.type)
  const named = (property.name ?? "").trim() !== ""
  return (
    <div
      role="columnheader"
      style={{ width }}
      className={cn(
        "flex h-[34px] shrink-0 items-center gap-1.5 overflow-hidden border-b border-line px-2 text-[13px] font-medium text-ink-3",
        !last && "border-r",
      )}
    >
      {spec ? <AppIcon name={spec.icon} size={14} className="shrink-0" /> : null}
      <span className="truncate">{named ? property.name : spec ? t("NotesEditor", spec.labelKey) : ""}</span>
    </div>
  )
}

interface RowProps {
  row: DatabaseRow
  columns: readonly Property[]
  widths: readonly number[]
  locale: string
  showIcon: boolean
}

const Row = memo(function Row({ row, columns, widths, locale, showIcon }: RowProps) {
  return (
    <div role="row" data-row-id={row.noteId} style={{ height: ROW_HEIGHT }} className="flex hover:bg-frame-hover">
      {columns.map((property, index) => (
        <div
          key={property.id}
          role="cell"
          style={{ width: widths[index] }}
          className={cn(
            "flex shrink-0 items-center gap-1.5 overflow-hidden border-b border-line px-2 text-[15px] text-ink",
            index < columns.length - 1 && "border-r",
          )}
        >
          <CellView row={row} property={property} locale={locale} showIcon={showIcon} />
        </div>
      ))}
    </div>
  )
})

function GroupLabel({ group, property }: { group: ViewGroupResult; property: Property | undefined }) {
  const t = useT()
  if (group.key === "check:true" || group.key === "check:false") {
    return <OptionPill name={t("NotesEditor", group.key === "check:true" ? "DatabaseChecked" : "DatabaseUnchecked")} color={undefined} />
  }
  const option = group.key.startsWith("opt:") && property ? optionOf(property, group.key.slice(4)) : undefined
  if (option?.name) return <OptionPill name={option.name} color={option.color} />
  return <OptionPill name={t("NotesEditor", "DatabaseGroupNone")} color={undefined} />
}

function GroupRow({
  group,
  collapsed,
  property,
  width,
  onToggle,
}: {
  group: ViewGroupResult
  collapsed: boolean
  property: Property | undefined
  width: number
  onToggle: (key: string) => void
}) {
  const t = useT()
  return (
    <div
      role="row"
      data-group-key={group.key}
      style={{ height: GROUP_ROW, width }}
      className="flex border-b border-line hover:bg-frame-hover"
    >
      <div role="cell" className="flex items-center gap-1.5 pl-0.5">
      <IconButton
        icon={collapsed ? "chevron-right" : "chevron-down"}
        iconSize={14}
        label={t("NotesEditor", collapsed ? "DatabaseGroupExpand" : "DatabaseGroupCollapse")}
        aria-expanded={!collapsed}
        className="p-1"
        onClick={() => onToggle(group.key)}
      />
      <GroupLabel group={group} property={property} />
      <span className="text-[13px] tabular-nums text-ink-3">{group.rows.length}</span>
      </div>
    </div>
  )
}

export function TableGrid({
  schema,
  view,
  groups,
  label,
  columns,
  collapsed,
  onToggleGroup,
  locale,
}: {
  schema: DatabaseSchema
  view: View
  groups: readonly ViewGroupResult[]
  /** The accessible name of the table. */
  label: string
  columns: readonly Property[]
  collapsed: ReadonlySet<string>
  onToggleGroup: (groupKey: string) => void
  locale: string
}) {
  const bodyRef = useRef<HTMLDivElement>(null)
  const headRef = useRef<HTMLDivElement>(null)

  const widths = useMemo(() => columns.map((property) => columnWidth(view, property.id, property.type)), [columns, view])
  const total = useMemo(() => widths.reduce((sum, width) => sum + width, 0), [widths])
  const groupProperty = useMemo(() => groupPropertyOf(view, schema), [view, schema])
  const showIcon = view.showIcon !== false

  const entries = useMemo(() => entriesOf(groups, collapsed), [groups, collapsed])
  const { start, end } = useWindowedRows(entries.length, bodyRef)

  const onSideways = useCallback((event: { currentTarget: HTMLElement }) => {
    if (headRef.current) headRef.current.scrollLeft = event.currentTarget.scrollLeft
  }, [])

  const mounted = entries.slice(start, end)
  const spacer = (count: number): CSSProperties => ({ height: count * ROW_HEIGHT })

  return (
    <div role="table" aria-label={label} aria-rowcount={entries.length + 1} data-database-table className="relative">
      <div ref={headRef} role="rowgroup" className="sticky top-0 z-10 overflow-hidden bg-canvas">
        <div role="row" style={{ width: total }} className="flex">
          {columns.map((property, index) => (
            <HeaderCell key={property.id} property={property} width={widths[index]} last={index === columns.length - 1} />
          ))}
        </div>
      </div>
      <div className="scroll-thin overflow-x-auto" onScroll={onSideways}>
        <div ref={bodyRef} role="rowgroup" data-database-body style={{ width: total }}>
          <div aria-hidden style={spacer(start)} />
          {mounted.map((entry) =>
            entry.kind === "group" ? (
              <GroupRow
                key={entry.key}
                group={entry.group}
                collapsed={entry.collapsed}
                property={groupProperty}
                width={total}
                onToggle={onToggleGroup}
              />
            ) : (
              <Row key={entry.key} row={entry.row} columns={columns} widths={widths} locale={locale} showIcon={showIcon} />
            ),
          )}
          <div aria-hidden style={spacer(entries.length - end)} />
        </div>
      </div>
    </div>
  )
}
