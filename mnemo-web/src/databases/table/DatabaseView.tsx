/** A database drawn in a note: its title, a tab for each view and the view's grid. */

import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useContext, useId, useMemo, useState } from "react"

import { ApiError } from "@/api/client"
import { navigateTo } from "@/app/router"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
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
import { TableGrid } from "./TableGrid"
import { useColumnActions } from "./use-column-actions"
import { useRowNotices } from "./use-row-notices"
import { ViewSettings } from "./ViewSettings"

const TABLE_LAYOUT = "table"
const BOARD_LAYOUT = "board"

const OPEN_AS_PAGE = "page"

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
  const result = state.result
  const title = database.data.placement === "page" ? null : database.data.title

  return (
    <div data-database-state="ready" data-database-layout={layout} data-database-editable={editable ? "" : undefined} className="group/database">
      {title !== null || selected ? (
        <div data-database-band>
          <DatabaseHeader
            title={title}
            tools={
              editable && selected && actions ? (
                <span className="opacity-0 transition-opacity duration-[var(--duration-fast)] focus-within:opacity-100 group-hover/database:opacity-100 has-[[data-state=open]]:opacity-100">
                  <ViewSettings schema={schema} view={selected} actions={actions} />
                </span>
              ) : undefined
            }
            viewTabs={
              selected && (
                <Tabs
                  className={editable ? "pr-9" : undefined}
                  label={t("NotesEditor", "DatabaseViews")}
                  value={selected.id}
                  onChange={setChosenViewId}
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
            locale={intlLocale(language)}
            editable={editable}
            onSetTitle={setRowTitle}
            onOpenRow={openRow}
            headerEditing={editable && actions ? { view: selected, rows: rows ?? [], actions } : null}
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
