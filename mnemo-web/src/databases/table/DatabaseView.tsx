/** A database drawn in a note: its title, a tab for each view and the view's grid. */

import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useContext, useEffect, useId, useMemo, useState } from "react"

import { ApiError } from "@/api/client"
import { navigateTo } from "@/app/router"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { SplitButton } from "@/components/ui/split-button"
import { Tabs } from "@/components/ui/tabs"
import { intlLocale } from "@/i18n/intl-locale"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { NoteEditableContext } from "@/lib/scroller-context"
import { DatabaseHeader } from "@/notes/editor/blocks/DatabaseBlock"
import { openNoteInPeek } from "@/peek/store"

import { invalidateDatabase, useDatabaseQuery, useSetRowTitle } from "../api"
import { useDatabaseRows, useDatabaseSchema, useDatabaseView } from "../hooks"
import { orderedViews, visiblePropertiesOf, type View } from "../model/schema"
import { pruneSelection } from "./row-select"
import type { RowOps } from "./row-menu"
import { SelectionBar } from "./SelectionBar"
import { TableGrid } from "./TableGrid"
import { useColumnActions } from "./use-column-actions"
import { useRowActions } from "./use-row-actions"
import { useRowNotices } from "./use-row-notices"
import { ViewSettings } from "./ViewSettings"

const TABLE_LAYOUT = "table"
const BOARD_LAYOUT = "board"

const OPEN_AS_PAGE = "page"

const NO_ROWS: ReadonlySet<string> = new Set()

const isMissing = (error: unknown) => error instanceof ApiError && error.status === 404

export function DatabaseView({ databaseId, editable: hostEditable }: { databaseId: string; editable: boolean }) {
  // The note surface knows when a note turns read only; other hosts rely on the prop.
  const surfaceEditable = useContext(NoteEditableContext)
  const editable = surfaceEditable ?? hostEditable
  const t = useT()
  const client = useQueryClient()
  const language = useI18nStore((state) => state.language)
  const panelId = useId()
  const [chosenViewId, setChosenViewId] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set())
  const [rowSelection, setRowSelection] = useState<ReadonlySet<string>>(NO_ROWS)
  const [pendingEdit, setPendingEdit] = useState<string | null>(null)

  const database = useDatabaseQuery(databaseId)
  const schemaQuery = useDatabaseSchema(databaseId)
  const { rows } = useDatabaseRows(databaseId)
  useRowNotices(databaseId, rows)

  const schema = schemaQuery.data
  const views = useMemo(() => (schema ? orderedViews(schema) : []), [schema])
  const selected = views.find((view) => view.id === chosenViewId) ?? views[0]
  const calcs = useMemo(() => (selected?.calcs), [selected])
  const state = useDatabaseView(databaseId, selected?.id, { search: "", calcs, hideEmptyDefault: false })

  const actions = useColumnActions(databaseId, schema, selected)
  const result = state.result
  // A sort the engine skips (its property is gone) leaves the stored order showing.
  const sorted = selected !== undefined && result !== undefined && (selected.sorts?.length ?? 0) > result.inactiveSortIds.length
  const rowActions = useRowActions(databaseId, schema, selected, sorted)
  const setTitle = useSetRowTitle().mutate
  const setRowTitle = useCallback((noteId: string, title: string) => setTitle({ databaseId, noteId, title }), [setTitle, databaseId])
  const openInPage = selected?.openIn === OPEN_AS_PAGE
  const openRow = useCallback(
    (noteId: string) => (openInPage ? navigateTo(`#/notes/${noteId}`) : openNoteInPeek(noteId)),
    [openInPage],
  )

  const toggleGroup = useCallback(
    (groupKey: string) => {
      const key = `${selected?.id ?? ""}:${groupKey}`
      setCollapsed((current) => {
        const next = new Set(current)
        if (!next.delete(key)) next.add(key)
        return next
      })
    },
    [selected?.id],
  )
  const collapsedHere = useMemo(() => {
    const prefix = `${selected?.id ?? ""}:`
    const keys = new Set<string>()
    for (const key of collapsed) if (key.startsWith(prefix)) keys.add(key.slice(prefix.length))
    return keys
  }, [collapsed, selected?.id])

  const setAllGroups = useCallback(
    (collapse: boolean) => {
      const prefix = `${selected?.id ?? ""}:`
      setCollapsed((current) => {
        const next = new Set(current)
        for (const group of result?.groups ?? []) {
          if (group.key === "all") continue
          if (collapse) next.add(prefix + group.key)
          else next.delete(prefix + group.key)
        }
        return next
      })
    },
    [selected?.id, result],
  )

  // Rows that left the view (filtered out, trashed, gone) are no longer ticked.
  const shownIds = useMemo(() => new Set(result?.groups.flatMap((group) => group.rows.map((row) => row.noteId))), [result])
  useEffect(() => {
    setRowSelection((current) => pruneSelection(current, shownIds))
  }, [shownIds])
  // A new row that the view does not show has nothing to start editing.
  useEffect(() => {
    if (pendingEdit !== null && rows?.some((row) => row.noteId === pendingEdit) && !shownIds.has(pendingEdit)) setPendingEdit(null)
  }, [pendingEdit, rows, shownIds])

  const createAndEdit = useCallback(
    (groupKey: string, afterRowId?: string) => {
      if (collapsedHere.has(groupKey)) toggleGroup(groupKey)
      void rowActions?.create(groupKey, afterRowId).then((id) => {
        if (id !== null) setPendingEdit(id)
      })
    },
    [rowActions, collapsedHere, toggleGroup],
  )
  const editStarted = useCallback(() => setPendingEdit(null), [])
  const openRowOther = useCallback(
    (noteId: string) => (openInPage ? openNoteInPeek(noteId) : navigateTo(`#/notes/${noteId}`)),
    [openInPage],
  )
  const trashRows = useCallback(
    (ids: readonly string[]) => {
      setRowSelection((current) => {
        const next = new Set(current)
        for (const id of ids) next.delete(id)
        return next
      })
      void rowActions?.trash(ids)
    },
    [rowActions],
  )
  const ops = useMemo<RowOps | null>(
    () =>
      editable && rowActions
        ? {
            openInPage,
            open: openRow,
            openOther: openRowOther,
            duplicate: rowActions.duplicate,
            trash: trashRows,
            insertBelow: (rowId, groupKey) => createAndEdit(groupKey, rowId),
          }
        : null,
    [editable, rowActions, openInPage, openRow, openRowOther, trashRows, createAndEdit],
  )

  // A layout this build does not draw shows the Name column and a note.
  const columns = useMemo(() => {
    if (!schema || !selected) return []
    const shown = visiblePropertiesOf(selected, schema)
    return selected.layout === TABLE_LAYOUT ? shown : shown.filter((property) => property.type === "title")
  }, [schema, selected])

  if (isMissing(database.error) || isMissing(schemaQuery.error)) {
    return (
      <p data-database-state="missing" className="py-2 text-[13px] text-ink-3">
        {t("NotesEditor", "DatabaseMissing")}
      </p>
    )
  }
  if (database.isLoadingError || state.status === "error") {
    return (
      <div data-database-state="error" className="flex items-center gap-3 py-1">
        <p className="text-[13px] text-ink-3">{t("NotesEditor", "DatabaseLoadFailed")}</p>
        <Button size="sm" variant="outline" onClick={() => void invalidateDatabase(client, databaseId)}>
          {t("NotesEditor", "DatabaseRetry")}
        </Button>
      </div>
    )
  }
  if (state.status !== "success" || !database.data || !schema) {
    return (
      <div data-database-state="loading" role="status" aria-busy="true" aria-label={t("NotesEditor", "DatabaseLoading")}>
        <Skeleton className="mb-2 h-5 w-40" />
        <Skeleton data-database-tabs-placeholder className="mb-2.5 h-9 w-56" />
        <Skeleton className="h-6 w-full" />
        <Skeleton className="mt-1.5 h-6 w-full" />
        <Skeleton className="mt-1.5 h-6 w-full" />
      </div>
    )
  }

  const viewLabel = (view: View): string => {
    if ((view.name ?? "").trim() !== "") return view.name ?? ""
    return t(
      "NotesEditor",
      view.layout === TABLE_LAYOUT ? "DatabaseViewTable" : view.layout === BOARD_LAYOUT ? "DatabaseViewBoard" : "DatabaseViewUntitled",
    )
  }
  const layout = selected?.layout ?? ""
  const selectedLabel = selected ? viewLabel(selected) : ""
  const title = database.data.placement === "page" ? null : database.data.title

  return (
    <div data-database-state="ready" data-database-layout={layout} data-database-editable={editable ? "" : undefined} className="group/database">
      {title !== null || selected ? (
        <div data-database-band>
          <DatabaseHeader
            title={title}
            tools={
              editable && selected && actions ? (
                rowSelection.size > 0 && ops ? (
                  <SelectionBar
                    count={rowSelection.size}
                    onDelete={() => ops.trash([...rowSelection])}
                    onClear={() => setRowSelection(NO_ROWS)}
                  />
                ) : (
                  <>
                    <SplitButton
                      size="sm"
                      icon="plus"
                      iconSize={13}
                      label={t("NotesEditor", "DatabaseNewRow")}
                      onClick={() => createAndEdit(result?.groups[0]?.key ?? "all")}
                    />
                    <span className="opacity-0 transition-opacity duration-[var(--duration-fast)] focus-within:opacity-100 group-hover/database:opacity-100 has-[[data-state=open]]:opacity-100">
                      <ViewSettings schema={schema} view={selected} actions={actions} />
                    </span>
                  </>
                )
              ) : undefined
            }
            viewTabs={
              selected && (
                <Tabs
                  className={editable ? "pr-28" : undefined}
                  label={t("NotesEditor", "DatabaseViews")}
                  value={selected.id}
                  onChange={(id) => {
                    setChosenViewId(id)
                    setRowSelection(NO_ROWS)
                  }}
                  panelId={panelId}
                  items={views.map((view) => ({
                    value: view.id,
                    label: viewLabel(view),
                    icon: view.layout === TABLE_LAYOUT ? "notes/table" : view.layout === BOARD_LAYOUT ? "notes/database-board" : undefined,
                  }))}
                />
              )
            }
          />
        </div>
      ) : null}
      <div {...(selected ? { role: "tabpanel", id: panelId, "aria-label": selectedLabel } : {})}>
        {selected && result ? (
          <TableGrid
            schema={schema}
            view={selected}
            groups={result.groups}
            label={selectedLabel}
            columns={columns}
            collapsed={collapsedHere}
            onToggleGroup={toggleGroup}
            onSetAllGroups={setAllGroups}
            locale={intlLocale(language)}
            editable={editable}
            onSetTitle={setRowTitle}
            onOpenRow={openRow}
            headerEditing={editable && actions ? { view: selected, rows: rows ?? [], actions } : null}
            ops={ops}
            selection={rowSelection}
            onSelectionChange={setRowSelection}
            onMoveRow={(move) => void rowActions?.move(move)}
            onCreateRow={createAndEdit}
            pendingEdit={pendingEdit}
            onEditStarted={editStarted}
          />
        ) : null}
        {layout !== TABLE_LAYOUT && selected ? (
          <p data-database-layout-note className="pt-1.5 text-[13px] text-ink-3">
            {t("NotesEditor", "DatabaseLayoutNote")}
          </p>
        ) : null}
      </div>
    </div>
  )
}
