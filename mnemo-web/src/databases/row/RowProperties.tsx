/** The values of a database row on its own page, one property to a line, edited with the table's cell editors. */

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { IconButton } from "@/components/ui/icon-button"
import { FOCUS } from "@/components/ui/interaction"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { intlLocale } from "@/i18n/intl-locale"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { isComposingKey } from "@/lib/composing"
import { openExternally } from "@/lib/external"
import { cn } from "@/lib/utils"

import { useAddDatabaseProperty, type DatabaseRow } from "../api"
import { read } from "../model/registry"
import { decodeSchema, liveProperties, type DatabaseSchema, type Property } from "../model/schema"
import { AddPropertyPanel } from "../table/AddPropertyPanel"
import { CellEditingContext, type CellEditing, type EditorClose, type EditorCommit } from "../table/cell-editing"
import { cellKeyAction, editKindOf, keyInputOf } from "../table/cell-keys"
import { CellEditor } from "../table/CellEditor"
import { propertyLabel } from "../table/column-edits"
import { useHistoryClaim } from "../table/history-claim"
import { historyKey, type HistoryKeyEvent } from "../table/history-keys"
import { lastViewId } from "../table/open-view"
import { defaultStatusOptions } from "../table/status-options"
import { useCellWrites } from "../table/use-cell-writes"
import { usePropertyActions } from "../table/use-property-actions"
import { useRowNotices } from "../table/use-row-notices"
import { useDatabaseHistory } from "../use-history"
import { PropertyLabel } from "./PropertyLabel"
import { rowLink, RowValue } from "./RowValue"
import { useRow } from "./use-row"

const CONTROL = "[data-value-control]"

/** A checkbox is inside the element that names its property; every other control is that element. */
const focusControl = (control: HTMLElement | null | undefined) =>
  (control instanceof HTMLButtonElement ? control : control?.querySelector("button"))?.focus()
const VALUE = "flex min-h-[34px] w-full min-w-0 items-center rounded-md px-2 py-[7px] text-left text-[15px] leading-5 text-ink"

export function RowProperties({ databaseId, noteId, editable }: { databaseId: string; noteId: string; editable: boolean }) {
  const t = useT()
  const state = useRow(databaseId, noteId)

  if (state.status === "missing") {
    return state.what === "row" ? null : (
      <p data-row-properties="missing" className="py-2 text-[13px] text-ink-3">
        {t("NotesEditor", "DatabaseMissing")}
      </p>
    )
  }
  if (state.status === "error") {
    return (
      <div data-row-properties="error" className="flex items-center gap-3 py-1">
        <p className="text-[13px] text-ink-3">{t("NotesEditor", "DatabaseRowPropertiesFailed")}</p>
        <Button size="sm" variant="outline" onClick={state.retry}>
          {t("NotesEditor", "DatabaseRetry")}
        </Button>
      </div>
    )
  }
  if (state.status === "loading") {
    return (
      <div data-row-properties="loading" role="status" aria-busy="true" aria-label={t("NotesEditor", "DatabaseRowPropertiesLoading")} className="flex flex-col gap-3 py-2">
        <Skeleton className="h-4 w-64" />
        <Skeleton className="h-4 w-56" />
        <Skeleton className="h-4 w-60" />
      </div>
    )
  }
  // A row in the trash keeps its values, but takes no edits.
  return <PropertyList databaseId={databaseId} row={state.row} schema={state.schema} editable={editable && !state.row.held} />
}

function PropertyList({ databaseId, row, schema, editable }: { databaseId: string; row: DatabaseRow; schema: DatabaseSchema; editable: boolean }) {
  const t = useT()
  const locale = intlLocale(useI18nStore((state) => state.language))
  const id = useId()
  const list = useRef<HTMLDivElement>(null)
  const rows = useMemo(() => [row], [row])
  useRowNotices(databaseId, rows)
  const writes = useCellWrites(databaseId, rows)
  const actions = usePropertyActions(databaseId, schema)
  const history = useDatabaseHistory(databaseId)
  const editing = useMemo<CellEditing | null>(() => (editable ? { databaseId, writes, rows } : null), [editable, databaseId, writes, rows])
  const properties = useMemo(() => liveProperties(schema).filter((property) => property.type !== "title"), [schema])

  const [open, setOpen] = useState<{ propertyId: string; seed: string | null } | null>(null)
  const commit = useRef<EditorCommit>({ current: null }).current
  const openProperty = open && editable ? properties.find((property) => property.id === open.propertyId) : undefined
  // Otherwise the editor would open again when the property comes back.
  if (open && !openProperty) setOpen(null)

  const controls = () => [...(list.current?.querySelectorAll<HTMLElement>(CONTROL) ?? [])]
  const controlOf = (propertyId: string) => controls().find((control) => control.dataset.valueControl === propertyId)
  const step = (propertyId: string, by: 1 | -1): boolean => {
    const all = controls()
    const next = all[all.findIndex((control) => control.dataset.valueControl === propertyId) + by]
    focusControl(next)
    return next !== undefined
  }

  const close = (how: EditorClose) => {
    // A press outside can be followed by the focus leaving too.
    if (!open) return
    commit.current?.()
    commit.current = null
    setOpen(null)
    if (how === "outside-grid" || how === "outside-cell") return
    const moved = how === "tab" ? step(open.propertyId, 1) : how === "shift-tab" ? step(open.propertyId, -1) : false
    if (!moved) focusControl(controlOf(open.propertyId))
  }

  // The history keys stop here with or without something to undo, so they never change the note below.
  const onHistoryKey = (event: HistoryKeyEvent) => {
    if (event.defaultPrevented) return
    const direction = historyKey(event)
    if (direction === null) return
    event.preventDefault()
    event.stopPropagation()
    if (!editable) return
    if (direction === "undo" ? history.canUndo : history.canRedo) void history[direction]()
  }
  const keys = useHistoryClaim(onHistoryKey)

  const follow = (property: Property) => {
    const target = rowLink(row, property)
    if (target) openExternally(target)
  }

  const onValueKey = (event: KeyboardEvent<HTMLElement>, property: Property) => {
    if (isComposingKey(event)) return
    // The peek steps on these, and Option makes them type a character on a Mac.
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && (event.code === "KeyJ" || event.code === "KeyK") && list.current?.closest("[data-peek]")) return
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault()
      step(property.id, event.key === "ArrowDown" ? 1 : -1)
      return
    }
    const action = cellKeyAction(property, keyInputOf(event), editable)
    // A checkbox ticks on its own click, which Space makes.
    if (!action || (action.kind === "toggle" && event.key === " ")) return
    event.preventDefault()
    event.stopPropagation()
    if (action.kind === "edit") setOpen({ propertyId: property.id, seed: action.seed })
    else if (action.kind === "toggle") writes.toggle(row.noteId, property.id)
    else if (action.kind === "clear") writes.clear(row.noteId, property.id)
    else follow(property)
  }

  // The value of a property just added takes the focus once it is in the list.
  const [added, setAdded] = useState<string | null>(null)
  useEffect(() => {
    if (added === null || !properties.some((property) => property.id === added)) return
    setAdded(null)
    focusControl([...(list.current?.querySelectorAll<HTMLElement>(CONTROL) ?? [])].find((control) => control.dataset.valueControl === added))
  }, [added, properties])

  return (
    <CellEditingContext value={editing}>
      <section
        ref={list}
        aria-label={t("NotesEditor", "DatabaseRowProperties")}
        data-row-properties="ready"
        data-grid-id={id}
        onKeyDown={onHistoryKey}
        onPointerDownCapture={keys.claim}
        onFocusCapture={keys.claim}
        className="-mx-2"
      >
        {properties.map((property) => {
          const labelId = `${id}-label-${property.id}`
          const valueId = `${id}-value-${property.id}`
          const kind = editable ? editKindOf(property) : "none"
          const link = rowLink(row, property)
          const value = <RowValue row={row} property={property} locale={locale} links={kind !== "none"} />
          return (
            <div key={property.id} data-row-property={property.id} className="group/property flex items-start">
              <div className="w-40 shrink-0 max-[480px]:w-28">
                <PropertyLabel id={labelId} databaseId={databaseId} schema={schema} property={property} actions={editable ? actions : null} />
              </div>
              <div id={valueId} className="relative flex min-w-0 flex-1 items-start">
                {/* A field opens over the first line and grows down from there, however tall the value is. */}
                <span id={`${valueId}-line`} aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[34px]" />
                {property.type === "check" ? (
                  <span className="flex h-[34px] items-center px-2">
                    <CheckValue row={row} property={property} disabled={!editable} onToggle={() => writes.toggle(row.noteId, property.id)} onKeyDown={(event) => onValueKey(event, property)} />
                  </span>
                ) : kind === "none" ? (
                  <div className={VALUE}>{value}</div>
                ) : (
                  <button
                    type="button"
                    data-value-control={property.id}
                    aria-labelledby={`${labelId} ${valueId}-text`}
                    aria-haspopup="dialog"
                    aria-expanded={open?.propertyId === property.id}
                    onKeyDown={(event) => onValueKey(event, property)}
                    onClick={(event) => {
                      if (event.target instanceof Element && event.target.closest("[data-cell-link]")) follow(property)
                      else setOpen({ propertyId: property.id, seed: null })
                    }}
                    className={cn(VALUE, "transition-colors duration-[var(--duration-fast)] hover:bg-frame-hover", FOCUS)}
                  >
                    <span id={`${valueId}-text`} className="flex min-w-0 max-w-full">
                      {value}
                    </span>
                  </button>
                )}
                {link ? (
                  <IconButton
                    icon="external-link"
                    iconSize={14}
                    label={t("NotesEditor", "LinkOpen")}
                    onClick={() => follow(property)}
                    className="mt-[3px] ml-1 opacity-0 group-hover/property:opacity-100 focus-visible:opacity-100"
                  />
                ) : null}
              </div>
            </div>
          )
        })}
        {editable ? <AddProperty databaseId={databaseId} schema={schema} onAdded={setAdded} /> : null}
        {open && openProperty ? (
          <CellEditor
            key={openProperty.id}
            gridId={id}
            cellDomId={`${id}-value-${openProperty.id}${editKindOf(openProperty) === "field" ? "-line" : ""}`}
            row={row}
            property={openProperty}
            locale={locale}
            seed={open.seed}
            wide
            commit={commit}
            onClose={close}
          />
        ) : null}
      </section>
    </CellEditingContext>
  )
}

function CheckValue({
  row,
  property,
  disabled,
  onToggle,
  onKeyDown,
}: {
  row: DatabaseRow
  property: Property
  disabled: boolean
  onToggle: () => void
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
}) {
  const t = useT()
  const cell = read(row, property)
  return (
    <span data-value-control={property.id} onKeyDown={onKeyDown} className="flex">
      <Checkbox checked={cell?.kind === "check" && cell.value} disabled={disabled} onToggle={onToggle} label={propertyLabel(property, t)} />
    </span>
  )
}

function AddProperty({ databaseId, schema, onAdded }: { databaseId: string; schema: DatabaseSchema; onAdded: (propertyId: string) => void }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const addProperty = useAddDatabaseProperty().mutateAsync
  const trigger = useRef<HTMLButtonElement>(null)
  // The new value takes the focus, and it can be there before the popover has faded out.
  const adding = useRef(false)

  const create = (name: string, type: string) => {
    adding.current = true
    setOpen(false)
    const before = new Set(liveProperties(schema).map((property) => property.id))
    addProperty({ databaseId, name, type, viewId: lastViewId(databaseId, schema), ...(type === "status" ? { options: defaultStatusOptions(t) } : {}) })
      .then((database) => {
        const made = liveProperties(decodeSchema(database)).find((property) => !before.has(property.id))
        if (made) onAdded(made.id)
      })
      .catch(() => trigger.current?.focus())
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          ref={trigger}
          type="button"
          className={cn("flex h-[34px] items-center gap-2 rounded-md px-2 text-[14px] text-ink-3 transition-colors duration-[var(--duration-fast)] hover:bg-frame-hover hover:text-ink data-[state=open]:bg-frame-hover", FOCUS)}
        >
          <AppIcon name="plus" size={15} className="shrink-0" />
          {t("NotesEditor", "DatabaseAddProperty")}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        label={t("NotesEditor", "DatabaseAddProperty")}
        className="scroll-thin overflow-y-auto"
        onCloseAutoFocus={(event) => {
          if (adding.current) event.preventDefault()
          adding.current = false
        }}
      >
        <AddPropertyPanel onCreate={create} />
      </PopoverContent>
    </Popover>
  )
}
