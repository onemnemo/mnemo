import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useContext, useId, useMemo, useRef, useState } from "react"

import { isMissing } from "@/api/client"
import type { NoteSummaryDto } from "@/api/types"
import { navigateTo } from "@/app/router"
import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs } from "@/components/ui/tabs"
import { intlLocale } from "@/i18n/intl-locale"
import { useI18nStore } from "@/i18n/store"
import { dialog } from "@/stores/dialog"
import { useT } from "@/i18n/useT"
import { saveBeforeLeaving } from "@/lib/leaving"
import { NoteEditableContext } from "@/lib/scroller-context"
import { noteListKey } from "@/notes/api"
import { DatabaseHeader } from "@/notes/editor/blocks/DatabaseBlock"
import { openRowInPeek } from "@/peek/store"

import { invalidateDatabase, useDatabaseQuery, useRenameDatabase } from "../api"
import { useDatabaseRows, useDatabaseSchema, useDatabaseView } from "../hooks"
import { exportViewCsv } from "../export/export-csv"
import { boardColumns } from "../board/board-layout"
import { groupPropertyOf, type ViewGroupResult } from "../view/engine"
import { END_VAR } from "../reach"
import { BoardView } from "../board/BoardView"
import { isDrawn, layoutInfo, type Layout } from "../layout/layouts"
import { ListView } from "../list/ListView"
import { liveProperties, orderedViews, visiblePropertiesOf, type View } from "../model/schema"
import { CellEditingContext, type CellEditing } from "./cell-editing"
import { FilterBar } from "./FilterBar"
import type { RowOps } from "./row-menu"
import { readOpenView, writeOpenView } from "./open-view"
import { AddViewMenu } from "./AddViewMenu"
import { BulkEditMenu } from "./BulkEditMenu"
import { BulkEditor } from "./BulkEditor"
import { NoResults } from "./NoResults"
import { SelectionBar } from "./SelectionBar"
import { TableGrid } from "./TableGrid"
import { useDatabaseHistory } from "../use-history"
import { useRowTitle } from "../use-row-title"
import { blurAround } from "./history-claim"
import { useBulkEdit } from "./use-bulk-edit"
import { useCellWrites } from "./use-cell-writes"
import { useCollapsedGroups } from "./use-collapsed-groups"
import { useColumnActions } from "./use-column-actions"
import { useFilterBar } from "./use-filter-bar"
import { useNewRow } from "./use-new-row"
import { usePeekOrder } from "./use-peek-order"
import { useRowActions } from "./use-row-actions"
import { useRowMove } from "./use-row-move"
import { useRowNotices } from "./use-row-notices"
import { useSelectedRows } from "./use-selected-rows"
import { useTabActions } from "./use-tab-actions"
import { useTickedClipboard } from "./use-ticked-clipboard"
import { useAddView, useViewActions } from "./use-view-actions"
import { useViewKeys } from "./use-view-keys"
import { clearFresh, isFresh } from "../fresh"
import { ViewSettings } from "./ViewSettings"
import { ViewTabs } from "./ViewTabs"
import { ViewToolbar } from "./ViewToolbar"

const OPEN_AS_PAGE = "page"

const NO_GROUPS: readonly ViewGroupResult[] = []

export function DatabaseView({ databaseId, editable: hostEditable }: { databaseId: string; editable: boolean }) {
  // A note reports read only through this context. Other hosts pass the prop.
  const surfaceEditable = useContext(NoteEditableContext)
  const editable = surfaceEditable ?? hostEditable
  const t = useT()
  const client = useQueryClient()
  const language = useI18nStore((state) => state.language)
  const panelId = useId()
  const [chosenViewId, setChosenViewId] = useState<string | null>(() => readOpenView(databaseId))
  // Search is not saved with the view.
  const [search, setSearch] = useState("")
  const [searchOpen, setSearchOpen] = useState(false)
  // Focus the title of a new database for naming.
  const [focusTitle, setFocusTitle] = useState(() => isFresh(databaseId))
  const titleFocused = useCallback(() => {
    clearFresh(databaseId)
    setFocusTitle(false)
  }, [databaseId])

  const database = useDatabaseQuery(databaseId)
  const schemaQuery = useDatabaseSchema(databaseId)
  const { rows } = useDatabaseRows(databaseId)
  useRowNotices(databaseId, rows)
  const history = useDatabaseHistory(databaseId)
  const viewRef = useRef<HTMLDivElement>(null)
  const onPress = () => {
    claim()
    if (viewRef.current) blurAround(viewRef.current)
  }

  const schema = schemaQuery.data
  const views = useMemo(() => (schema ? orderedViews(schema) : []), [schema])
  const selected = views.find((view) => view.id === chosenViewId) ?? views[0]
  const writes = useCellWrites(databaseId, rows, selected?.id)
  const cellEditing = useMemo<CellEditing | null>(
    () => (editable && rows ? { databaseId, writes, rows } : null),
    [editable, rows, databaseId, writes],
  )
  const calcs = selected?.calcs
  const isBoard = selected?.layout === "board"
  // Boards show empty columns by default because cards can be dropped there.
  const state = useDatabaseView(databaseId, selected?.id, { search, calcs, hideEmptyDefault: !isBoard })

  const actions = useColumnActions(databaseId, schema, selected)
  const viewActions = useViewActions(databaseId, schema, selected, editable)
  const tabActions = useTabActions(databaseId, schema, editable)
  const addView = useAddView(databaseId, schema, selected?.id)
  const { filters, sorts, hasBarContent, inactiveFilterIds, inactiveSortIds, openPill, setOpenPill, barOpen, setBarOpen, showPill, filterColumn, closeBar } =
    useFilterBar(selected, state.result, viewActions)
  const toggleSearch = useCallback((open: boolean) => {
    setSearchOpen(open)
    if (!open) setSearch("")
  }, [])
  const result = state.result
  const clearFilters = useCallback(() => viewActions?.clearFilters(), [viewActions])
  // A sort on a removed property is skipped. Rows count as sorted only if some sort is not skipped.
  const sorted = selected !== undefined && result !== undefined && (selected.sorts?.length ?? 0) > result.inactiveSortIds.length
  const rowActions = useRowActions(databaseId, schema, selected, sorted)
  const renameRow = useRowTitle(databaseId)
  const renameDatabase = useRenameDatabase().mutate
  const setRowTitle = useCallback(
    (noteId: string, title: string) => renameRow(noteId, rows?.find((row) => row.noteId === noteId)?.title, title),
    [renameRow, rows],
  )
  const openInPage = selected?.openIn === OPEN_AS_PAGE
  const openRow = useCallback(
    (noteId: string) => (openInPage ? navigateTo(`#/notes/${noteId}`) : openRowInPeek(noteId, databaseId, panelId)),
    [openInPage, databaseId, panelId],
  )

  const { collapsedHere, toggleGroup, setAllGroups } = useCollapsedGroups(databaseId, selected?.id, result, isBoard)
  const hiddenColumns = useMemo(() => new Set(isBoard ? (selected?.group?.hidden ?? []) : []), [isBoard, selected?.group?.hidden])
  const shownIds = useMemo(
    () => new Set(result?.groups.flatMap((group) => (hiddenColumns.has(group.key) ? [] : group.rows.map((row) => row.noteId)))),
    [result, hiddenColumns],
  )
  const { rowSelection, setRowSelection, clearSelection, openTicked, hiddenTicked, trashRows, duplicateTicked } = useSelectedRows({
    result,
    shownIds,
    collapsedHere,
    rowActions,
  })
  const moveRow = useRowMove({ databaseId, schema, view: selected, rows, shownIds, isBoard, rowActions })
  const { pendingEdit, awaitingRow, createAndEdit, editStarted } = useNewRow({
    databaseId,
    rows,
    shownIds,
    collapsedHere,
    rowActions,
    openRow,
    toggleGroup,
    toggleSearch,
  })
  const openRowOther = useCallback(
    (noteId: string) => (openInPage ? openRowInPeek(noteId, databaseId, panelId) : navigateTo(`#/notes/${noteId}`)),
    [openInPage, databaseId, panelId],
  )
  const { bulk, bulkRows, closeBulk, applyBulk, pickBulk } = useBulkEdit({ rows, openTicked, hiddenTicked, writes })
  const { onViewKey, claim, held } = useViewKeys({ viewRef, history, editable, rowActions, rowSelection, openTicked, duplicateTicked, trashRows })
  useTickedClipboard({ databaseId, viewRef, held, schema, view: selected, rows, openTicked, writes, editable })

  const switchView = useCallback((viewId: string) => {
    // Save first because the click that switches views can remove an open cell editor before it saves.
    saveBeforeLeaving()
    setChosenViewId(viewId)
    writeOpenView(databaseId, viewId)
    clearSelection()
    closeBulk()
    closeBar()
  }, [databaseId, clearSelection, closeBulk, closeBar])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const openSettings = (viewId: string) => {
    // The selection bar replaces the settings button. Clear the selection to show the button.
    if (viewId === selected?.id) clearSelection()
    else switchView(viewId)
    setSettingsOpen(true)
  }
  const deleteView = (viewId: string) => {
    void dialog
      .confirm({
        title: t("NotesEditor", "DatabaseDeleteViewTitle"),
        message: t("NotesEditor", "DatabaseDeleteViewBody"),
        confirmLabel: t("NotesEditor", "DatabaseDeleteViewConfirm"),
        cancelLabel: t("Common", "Cancel"),
        destructive: true,
      })
      .then((ok) => {
        if (ok) tabActions?.remove(viewId)
      })
  }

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

  // An unknown layout only shows the Name column and a message.
  const known = isDrawn(selected?.layout)
  const columns = useMemo(() => {
    if (!schema || !selected) return []
    const shown = visiblePropertiesOf(selected, schema)
    return known ? shown : shown.filter((property) => property.type === "title")
  }, [schema, selected, known])
  // A list or board can edit any property, even hidden ones.
  const editableColumns = useMemo(
    () => (!schema || !selected ? [] : selected.layout === "table" || !known ? columns : liveProperties(schema)),
    [schema, selected, known, columns],
  )

  // Cards leave out the property the board is grouped by.
  const boardProperty = schema && selected && isBoard ? groupPropertyOf(selected, schema) : undefined
  const lineProperties = useMemo(() => columns.filter((property) => property.type !== "title"), [columns])
  const cardProperties = useMemo(() => columns.filter((property) => property.type !== "title" && property.id !== boardProperty?.id), [columns, boardProperty])
  // New adds to the first board column that accepts cards. This may not be the first group.
  const newRowGroup = (): string | null => {
    if (!result) return null
    if (!isBoard) return result.groups[0]?.key ?? "all"
    return boardProperty ? (boardColumns(result.groups, boardProperty, new Set(selected?.group?.hidden)).find((column) => column.takesCards)?.key ?? null) : null
  }

  const noPages = result?.total === 0 && !hasBarContent && !searchOpen
  const peeked = usePeekOrder({ panelId, result, isBoard, boardProperty, hiddenColumns, collapsedHere })

  const bulkProperty = bulk ? editableColumns.find((property) => property.id === bulk.propertyId) : undefined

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
        <Skeleton className="mb-3 h-6 w-40" />
        <Skeleton data-database-tabs-placeholder className="mb-2.5 h-9 w-56" />
        <Skeleton className="h-6 w-full" />
        <Skeleton className="mt-1.5 h-6 w-full" />
        <Skeleton className="mt-1.5 h-6 w-full" />
      </div>
    )
  }

  const viewLabel = (view: View): string => {
    if ((view.name ?? "").trim() !== "") return view.name ?? ""
    return t("NotesEditor", layoutInfo(view.layout)?.viewKey ?? "DatabaseViewUntitled")
  }
  const layout: Layout = isDrawn(selected?.layout) ? selected.layout : "table"
  const selectedLabel = selected ? viewLabel(selected) : ""
  const title = database.data.placement === "page" ? null : database.data.title
  const exportCsv = () => {
    if (!selected || !rows) return
    // A page database uses the page title.
    const fileTitle = title ?? client.getQueryData<NoteSummaryDto[]>(noteListKey)?.find((note) => note.id === database.data?.hostNoteId)?.title ?? ""
    void exportViewCsv({ schema, view: selected, rows, title: fileTitle, language }, t)
  }
  const selectionBar = (buttonId: string, announce: boolean) =>
    editable && actions && viewActions && rowSelection.size > 0 && ops ? (
      <SelectionBar
        count={rowSelection.size}
        announce={announce}
        onDuplicate={openTicked.length > 0 ? duplicateTicked : null}
        onDelete={() => ops.trash([...rowSelection])}
        onClear={clearSelection}
      >
        <BulkEditMenu
          id={buttonId}
          properties={editableColumns.filter((property) => property.type !== "title")}
          disabled={openTicked.length === 0}
          onPick={pickBulk}
        />
      </SelectionBar>
    ) : null

  return (
    <div
      ref={viewRef}
      data-database-state="ready"
      data-database-layout={selected?.layout ?? ""}
      data-database-editable={editable ? "" : undefined}
      onKeyDown={onViewKey}
      onPointerDownCapture={onPress}
      onFocusCapture={claim}
      className="group/database"
    >
      {title !== null || selected ? (
        <div data-database-band style={{ marginRight: `calc(-1 * var(${END_VAR}, 0px))` }} className="@container">
          <DatabaseHeader
            title={title}
            onRename={editable && title !== null ? (next) => renameDatabase({ databaseId, title: next }) : undefined}
            focusTitle={focusTitle && editable}
            onTitleFocused={titleFocused}
            tools={
              selected ? (
                editable && actions && viewActions && rowSelection.size > 0 && ops ? (
                  selectionBar(`${panelId}-bulk`, true)
                ) : (
                  <>
                    <span className="mr-1.5 flex items-center gap-0.5">
                      {noPages ? null : (
                        <ViewToolbar
                          schema={schema}
                          actions={editable ? viewActions : null}
                          filters={filters}
                          sorts={sorts}
                          searchOpen={searchOpen}
                          search={search}
                          barOpen={barOpen}
                          onToggleBar={() => setBarOpen((open) => !open)}
                          onOpenPill={showPill}
                          onSearchOpen={toggleSearch}
                          onSearch={setSearch}
                        />
                      )}
                      {editable && actions && viewActions && tabActions ? (
                        <ViewSettings
                          schema={schema}
                          view={selected}
                          groups={result?.groups ?? NO_GROUPS}
                          actions={actions}
                          viewActions={viewActions}
                          tabActions={tabActions}
                          viewCount={views.length}
                          open={settingsOpen}
                          onOpenChange={setSettingsOpen}
                          onSwitchView={switchView}
                          onDelete={deleteView}
                          onExportCsv={exportCsv}
                        />
                      ) : null}
                    </span>
                    {editable && actions && viewActions ? (
                      <Button
                        size="sm"
                        variant="solid"
                        icon={<AppIcon name="plus" size={13} />}
                        disabled={newRowGroup() === null}
                        onClick={() => {
                          const groupKey = newRowGroup()
                          if (groupKey !== null) createAndEdit(groupKey)
                        }}
                      >
                        {t("NotesEditor", "DatabaseNewRow")}
                      </Button>
                    ) : null}
                  </>
                )
              ) : undefined
            }
            viewTabs={
              selected && (
                <div className="flex min-w-0 flex-1 items-center gap-0.5">
                  {tabActions ? (
                    <ViewTabs
                      label={t("NotesEditor", "DatabaseViews")}
                      value={selected.id}
                      onChange={switchView}
                      panelId={panelId}
                      views={views.map((view) => ({ id: view.id, name: view.name ?? "", label: viewLabel(view), icon: layoutInfo(view.layout)?.icon }))}
                      actions={tabActions}
                      onSettings={openSettings}
                      onDelete={deleteView}
                    />
                  ) : (
                    <Tabs
                      className="min-w-0 shrink"
                      label={t("NotesEditor", "DatabaseViews")}
                      value={selected.id}
                      onChange={switchView}
                      panelId={panelId}
                      variant="pill"
                      items={views.map((view) => ({ value: view.id, label: viewLabel(view), icon: layoutInfo(view.layout)?.icon }))}
                    />
                  )}
                  {editable && addView ? <AddViewMenu addView={addView} onAdded={switchView} /> : null}
                </div>
              )
            }
          />
        </div>
      ) : null}
      {selected && hasBarContent && barOpen ? (
        <FilterBar
          schema={schema}
          view={selected}
          inactiveFilterIds={inactiveFilterIds}
          inactiveSortIds={inactiveSortIds}
          editable={editable}
          actions={viewActions}
          openPill={openPill}
          onOpenPill={setOpenPill}
        />
      ) : null}
      <div {...(selected ? { role: "tabpanel", id: panelId, "aria-label": selectedLabel } : {})}>
        {selected && result && layout === "list" ? (
          <CellEditingContext value={cellEditing}>
            <ListView
              schema={schema}
              view={selected}
              groups={result.groups}
              label={selectedLabel}
              properties={lineProperties}
              allProperties={editableColumns}
              collapsed={collapsedHere}
              onToggleGroup={toggleGroup}
              onSetAllGroups={setAllGroups}
              locale={intlLocale(language)}
              editable={editable}
              onSetTitle={setRowTitle}
              onOpenRow={openRow}
              peeked={peeked}
              ops={ops}
              selection={rowSelection}
              onSelectionChange={setRowSelection}
              onMoveRow={moveRow}
              onCreateRow={createAndEdit}
              pendingEdit={pendingEdit}
              onEditStarted={editStarted}
            />
          </CellEditingContext>
        ) : null}
        {selected && result && layout === "board" ? (
          <CellEditingContext value={cellEditing}>
            <BoardView
              schema={schema}
              view={selected}
              groups={result.groups}
              label={selectedLabel}
              properties={cardProperties}
              allProperties={editableColumns}
              locale={intlLocale(language)}
              editable={editable}
              onSetTitle={setRowTitle}
              onOpenRow={openRow}
              peeked={peeked}
              ops={ops}
              selection={rowSelection}
              onSelectionChange={setRowSelection}
              onCreateRow={createAndEdit}
              onMoveRow={moveRow}
              onAddStatus={viewActions ? viewActions.addStatusGroup : null}
              onSetColumnHidden={viewActions ? viewActions.setColumnHidden : null}
              pendingEdit={pendingEdit}
              onEditStarted={editStarted}
            />
          </CellEditingContext>
        ) : null}
        {selected && result && layout === "table" ? (
          <CellEditingContext value={cellEditing}>
            <TableGrid
              databaseId={databaseId}
              schema={schema}
              view={selected}
              groups={result.groups}
              noMatches={result.total > 0 && result.shown === 0}
              label={selectedLabel}
              columns={columns}
              collapsed={collapsedHere}
              onToggleGroup={toggleGroup}
              onSetAllGroups={setAllGroups}
              locale={intlLocale(language)}
              editable={editable}
              onSetTitle={setRowTitle}
              onOpenRow={openRow}
              peeked={peeked}
              headerEditing={editable && actions ? { view: selected, rows: rows ?? [], actions, onFilter: filterColumn, onGroup: viewActions?.setGroup } : null}
              ops={ops}
              selection={rowSelection}
              onSelectionChange={setRowSelection}
              onMoveRow={moveRow}
              onCreateRow={createAndEdit}
              pendingEdit={pendingEdit}
              awaitingRow={awaitingRow}
              onEditStarted={editStarted}
              floatingBar={selectionBar(`${panelId}-bulk-float`, false)}
            />
          </CellEditingContext>
        ) : null}
        {cellEditing && bulk && bulkProperty && bulkRows.length > 0 ? (
          <BulkEditor
            key={`${bulk.propertyId} ${bulk.anchorId}`}
            editing={cellEditing}
            anchorId={bulk.anchorId}
            property={bulkProperty}
            rows={bulkRows}
            locale={intlLocale(language)}
            onEdit={(edit) => applyBulk(bulkProperty, bulk.rowIds, bulk.collapsed, edit)}
            onClose={(how) => {
              closeBulk()
              // Return focus to the button after a keyboard close. A click outside has already moved focus.
              if (how !== "outside-grid" && how !== "outside-cell") (document.getElementById(bulk.anchorId) ?? document.getElementById(`${panelId}-bulk`))?.focus({ preventScroll: true })
            }}
          />
        ) : null}
        {selected && result && result.total > 0 && result.shown === 0 ? (
          <NoResults
            onClearFilters={viewActions && filters.length > 0 ? clearFilters : null}
            onClearSearch={search !== "" ? () => toggleSearch(false) : null}
          />
        ) : null}
        {!known && selected ? (
          <p data-database-layout-note className="pt-1.5 text-[13px] text-ink-3">
            {t("NotesEditor", "DatabaseLayoutNote")}
          </p>
        ) : null}
      </div>
    </div>
  )
}
