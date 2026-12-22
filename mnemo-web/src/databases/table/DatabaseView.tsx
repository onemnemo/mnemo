/** A database drawn in a note: its title, a tab for each view and the view's grid. */

import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react"

import { ApiError } from "@/api/client"
import type { NoteSummaryDto } from "@/api/types"
import { navigateTo } from "@/app/router"
import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/ui/icon-button"
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu"
import { EmptyState } from "@/components/ui/empty-state"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs } from "@/components/ui/tabs"
import { intlLocale } from "@/i18n/intl-locale"
import { useI18nStore } from "@/i18n/store"
import { formatCount, tPlural } from "@/i18n/plural"
import { dialog } from "@/stores/dialog"
import { toast } from "@/stores/toast"
import { useT } from "@/i18n/useT"
import { saveBeforeLeaving } from "@/lib/leaving"
import { NoteEditableContext } from "@/lib/scroller-context"
import { noteListKey } from "@/notes/api"
import { DatabaseHeader } from "@/notes/editor/blocks/DatabaseBlock"
import { isMac } from "@/keybinds/chord"
import { openRowInPeek, usePeekStore } from "@/peek/store"

import { invalidateDatabase, useDatabaseQuery, useRenameDatabase } from "../api"
import { useDatabaseRows, useDatabaseSchema, useDatabaseView } from "../hooks"
import { exportViewCsv } from "../export/export-csv"
import { boardColumns, boardGroupProperty } from "../board/board-layout"
import type { RowMove } from "./row-drag"
import { groupPropertyOf, type ViewGroupResult } from "../view/engine"
import { BoardView } from "../board/BoardView"
import { isDrawn, LAYOUTS, layoutInfo } from "../layout/layouts"
import { ListView } from "../list/ListView"
import { liveProperties, orderedViews, visiblePropertiesOf, type Property, type View } from "../model/schema"
import { CellEditingContext, type CellEditing } from "./cell-editing"
import { readCollapsed, writeCollapsed } from "./collapsed-groups"
import { FilterBar, type OpenPill } from "./FilterBar"
import { itemsOf } from "./filter-model"
import { pruneSelection } from "./row-select"
import type { RowOps } from "./row-menu"
import { readOpenView, writeOpenView } from "./open-view"
import { planBulk, type BulkEdit } from "./bulk-edit"
import { BulkEditMenu } from "./BulkEditMenu"
import { BulkEditor } from "./BulkEditor"
import { SelectionBar } from "./SelectionBar"
import { TableGrid } from "./TableGrid"
import { attachToast, undo } from "../history"
import { groupLabelText } from "../layout/group-name"
import { useDatabaseHistory } from "../use-history"
import { useRowOrders } from "../row/row-order"
import { useRowTitle } from "../use-row-title"
import { blurAround, useHistoryClaim } from "./history-claim"
import { historyKey, isTextTarget, type HistoryKeyEvent } from "./history-keys"
import { writeClipboard } from "./clipboard"
import { planClear, rangeCopy, type PlanInput } from "./range-plan"
import { useCellWrites } from "./use-cell-writes"
import { useColumnActions } from "./use-column-actions"
import { useRowActions } from "./use-row-actions"
import { useRowNotices } from "./use-row-notices"
import { useTabActions } from "./use-tab-actions"
import { useAddView, useViewActions } from "./use-view-actions"
import { clearFresh, isFresh } from "../fresh"
import { ViewSettings } from "./ViewSettings"
import { ViewTabs } from "./ViewTabs"
import { ViewToolbar } from "./ViewToolbar"

const TABLE_LAYOUT = "table"
const LIST_LAYOUT = "list"
const BOARD_LAYOUT = "board"
const NO_KEYS: ReadonlySet<string> = new Set()

const OPEN_AS_PAGE = "page"

const NO_ROWS: ReadonlySet<string> = new Set()
const NO_GROUPS: readonly ViewGroupResult[] = []

/** The tool buttons show on hover, and stay while the search field or a panel of theirs is open. */
const toolsClass = (searchOpen: boolean) =>
  `flex items-center gap-0.5 transition-opacity duration-[var(--duration-fast)] focus-within:opacity-100 group-hover/database:opacity-100 has-[[data-state=open]]:opacity-100 ${searchOpen ? "opacity-100" : "opacity-0"}`

const isMissing = (error: unknown) => error instanceof ApiError && error.status === 404

export function DatabaseView({ databaseId, editable: hostEditable }: { databaseId: string; editable: boolean }) {
  // The note surface knows when a note turns read only; other hosts rely on the prop.
  const surfaceEditable = useContext(NoteEditableContext)
  const editable = surfaceEditable ?? hostEditable
  const t = useT()
  const client = useQueryClient()
  const language = useI18nStore((state) => state.language)
  const panelId = useId()
  const [chosenViewId, setChosenViewId] = useState<string | null>(() => readOpenView(databaseId))
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => readCollapsed(databaseId))
  const [rowSelection, setRowSelection] = useState<ReadonlySet<string>>(NO_ROWS)
  const [pendingEdit, setPendingEdit] = useState<string | null>(null)
  const [awaitingRow, setAwaitingRow] = useState(false)
  // Search is not saved with the view.
  const [search, setSearch] = useState("")
  const [searchOpen, setSearchOpen] = useState(false)
  const [openPill, setOpenPill] = useState<OpenPill | null>(null)
  const [barHidden, setBarHidden] = useState(false)
  // A database made a moment ago starts with the caret in its title, so typing names it.
  const [focusTitle, setFocusTitle] = useState(() => isFresh(databaseId))
  const titleFocused = useCallback(() => {
    clearFresh(databaseId)
    setFocusTitle(false)
  }, [databaseId])
  // The property being edited on the ticked rows, which are fixed when its editor opens.
  const [bulk, setBulk] = useState<{ propertyId: string; rowIds: readonly string[]; collapsed: number; anchorId: string } | null>(null)

  const database = useDatabaseQuery(databaseId)
  const schemaQuery = useDatabaseSchema(databaseId)
  const { rows } = useDatabaseRows(databaseId)
  useRowNotices(databaseId, rows)
  const history = useDatabaseHistory(databaseId)
  // The history keys stop here with or without something to undo, so they never change the note around the table.
  const runHistoryKey = useCallback(
    (event: HistoryKeyEvent) => {
      if (event.defaultPrevented) return
      const direction = historyKey(event)
      if (direction === null) return
      event.preventDefault()
      event.stopPropagation()
      if (!editable) return
      if (direction === "undo" ? history.canUndo : history.canRedo) void (direction === "undo" ? history.undo() : history.redo())
    },
    [editable, history],
  )
  const viewRef = useRef<HTMLDivElement>(null)
  const onPress = () => {
    keys.claim()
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
  const calcs = useMemo(() => (selected?.calcs), [selected])
  const isBoard = selected?.layout === BOARD_LAYOUT
  // An empty board column is where a card goes, so a board shows them unless the view says not to.
  const state = useDatabaseView(databaseId, selected?.id, { search, calcs, hideEmptyDefault: !isBoard })

  const actions = useColumnActions(databaseId, schema, selected)
  const viewActions = useViewActions(databaseId, schema, selected, editable)
  const tabActions = useTabActions(databaseId, schema, editable)
  const addView = useAddView(databaseId, schema, selected?.id)
  const filterCount = itemsOf(selected?.filters).length
  const sortCount = itemsOf(selected?.sorts).length
  const hasBarContent = filterCount > 0 || sortCount > 0
  const inactiveFilterIds = useMemo(() => new Set(state.result?.inactiveFilterIds), [state.result])
  const inactiveSortIds = useMemo(() => new Set(state.result?.inactiveSortIds), [state.result])
  // The bar comes back with the next filter or sort once it was hidden, and when nothing is left to show.
  const barCount = filterCount + sortCount
  const lastBarCount = useRef(barCount)
  useEffect(() => {
    if (barCount === 0 || barCount > lastBarCount.current) setBarHidden(false)
    lastBarCount.current = barCount
  }, [barCount])
  const showPill = useCallback((pill: OpenPill | null) => {
    if (pill) setBarHidden(false)
    setOpenPill(pill)
  }, [])
  const filterColumn = useCallback(
    (property: Property) => {
      const existing = itemsOf(selected?.filters).find((filter) => filter.propertyId === property.id)
      if (existing) {
        showPill({ kind: "filter", id: existing.id })
        return
      }
      void viewActions?.addFilter(property).then((id) => {
        if (id !== null) showPill({ kind: "filter", id })
      })
    },
    [selected, viewActions, showPill],
  )
  const toggleSearch = useCallback((open: boolean) => {
    setSearchOpen(open)
    if (!open) setSearch("")
  }, [])
  const result = state.result
  const switchView = useCallback((viewId: string) => {
    // An open cell editor hears of the press that switches only after the click, when it is gone.
    saveBeforeLeaving()
    setChosenViewId(viewId)
    writeOpenView(databaseId, viewId)
    setRowSelection(NO_ROWS)
    setBulk(null)
    setOpenPill(null)
    setBarHidden(false)
  }, [databaseId])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const openSettings = (viewId: string) => {
    // The bar for ticked rows stands where the settings button is.
    if (viewId === selected?.id) setRowSelection(NO_ROWS)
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
  const clearFilters = useCallback(() => viewActions?.clearFilters(), [viewActions])
  // A sort the engine skips (its property is gone) leaves the stored order showing.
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
  useEffect(() => {
    writeCollapsed(databaseId, collapsed)
  }, [databaseId, collapsed])
  // Collapsed groups are kept per view id; a board has no collapsed columns, whatever a table of the same view kept.
  const collapsedHere = useMemo(() => {
    if (isBoard) return NO_KEYS
    const prefix = `${selected?.id ?? ""}:`
    const keys = new Set<string>()
    for (const key of collapsed) if (key.startsWith(prefix)) keys.add(key.slice(prefix.length))
    return keys
  }, [collapsed, selected?.id, isBoard])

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

  // Rows that left the view (filtered out, trashed, gone, in a hidden board column) are no longer ticked.
  const hiddenColumns = useMemo(() => new Set(isBoard ? (selected?.group?.hidden ?? []) : []), [isBoard, selected?.group?.hidden])
  const shownIds = useMemo(
    () => new Set(result?.groups.flatMap((group) => (hiddenColumns.has(group.key) ? [] : group.rows.map((row) => row.noteId)))),
    [result, hiddenColumns],
  )
  useEffect(() => {
    setRowSelection((current) => pruneSelection(current, shownIds))
  }, [shownIds])
  // A card dropped in a column the filter then hides leaves the board; a toast says where it went.
  const [movedAway, setMovedAway] = useState<{ rowId: string; entryId: number; groupKey: string } | null>(null)
  const moveRow = useCallback(
    (move: RowMove) => {
      void rowActions?.move(move).then((entryId) => {
        if (isBoard && entryId !== null && move.place.groupKey !== move.sourceGroupKey) setMovedAway({ rowId: move.rowId, entryId, groupKey: move.place.groupKey })
      })
    },
    [rowActions, isBoard],
  )
  useEffect(() => {
    if (movedAway === null) return
    setMovedAway(null)
    if (shownIds.has(movedAway.rowId) || !rows?.some((row) => row.noteId === movedAway.rowId) || !schema || !selected) return
    const property = groupPropertyOf(selected, schema)
    const group = { key: movedAway.groupKey, value: null, rows: [], calcs: {} }
    const text = t("NotesEditor", "DatabaseCardMovedHidden", { column: groupLabelText(group, property, t) })
    const toastId = toast.action(text, { primary: { label: t("Common", "Undo"), onClick: () => void undo(databaseId, movedAway.entryId) } })
    attachToast(databaseId, movedAway.entryId, toastId)
  }, [movedAway, shownIds, rows, schema, selected, t, databaseId])

  // A new row that a filter hides has nothing to start editing, so a toast opens it instead.
  const createdEntry = useRef<{ rowId: string; entryId: number } | null>(null)
  useEffect(() => {
    if (pendingEdit === null || shownIds.has(pendingEdit) || !rows?.some((row) => row.noteId === pendingEdit)) return
    setPendingEdit(null)
    const made = createdEntry.current
    if (made?.rowId !== pendingEdit) return
    createdEntry.current = null
    const toastId = toast.action(t("NotesEditor", "DatabaseRowCreatedHidden"), { primary: { label: t("NotesEditor", "DatabaseRowOpen"), onClick: () => openRow(made.rowId) } })
    attachToast(databaseId, made.entryId, toastId)
  }, [pendingEdit, rows, shownIds, t, openRow, databaseId])

  const createAndEdit = useCallback(
    (groupKey: string, afterRowId?: string, beforeRowId?: string) => {
      if (collapsedHere.has(groupKey)) toggleGroup(groupKey)
      if (!rowActions) return
      setAwaitingRow(true)
      void rowActions.create(groupKey, afterRowId, beforeRowId).then((made) => {
        setAwaitingRow(false)
        if (made === null) return
        createdEntry.current = made
        // An empty row matches no search, so the search ends to show it.
        toggleSearch(false)
        setPendingEdit(made.rowId)
      })
    },
    [rowActions, collapsedHere, toggleGroup, toggleSearch],
  )
  const editStarted = useCallback(() => setPendingEdit(null), [])
  const openRowOther = useCallback(
    (noteId: string) => (openInPage ? openRowInPeek(noteId, databaseId, panelId) : navigateTo(`#/notes/${noteId}`)),
    [openInPage, databaseId, panelId],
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
  // The ticked rows that can be seen, in the order shown. A row in a collapsed group is not copied or edited.
  const openTicked = useMemo(() => {
    if (rowSelection.size === 0) return []
    const ids = new Set<string>()
    for (const group of result?.groups ?? []) {
      if (group.key !== "all" && collapsedHere.has(group.key)) continue
      for (const row of group.rows) if (rowSelection.has(row.noteId)) ids.add(row.noteId)
    }
    return [...ids]
  }, [rowSelection, result, collapsedHere])

  // Read by writes that answer after the editor has closed, as a created option does.
  const rowsRef = useRef(rows)
  rowsRef.current = rows
  const rowsOf = (ids: readonly string[]) => {
    const byId = new Map((rowsRef.current ?? []).map((row) => [row.noteId, row]))
    return ids.flatMap((id) => byId.get(id) ?? [])
  }
  const applyBulk = (property: Property, rowIds: readonly string[], hidden: number, edit: BulkEdit) => {
    const plan = planBulk(rowsOf(rowIds), property, edit)
    void writes.applyPlan({ ...plan, counts: { ...plan.counts, collapsed: hidden } }, "edit")
  }
  const pickBulk = (property: Property, anchorId: string) => {
    const hidden = rowSelection.size - openTicked.length
    if (property.type === "check") applyBulk(property, openTicked, hidden, { kind: "check" })
    else setBulk({ propertyId: property.id, rowIds: openTicked, collapsed: hidden, anchorId })
  }

  const duplicateTicked = () => {
    const hidden = rowSelection.size - openTicked.length
    if (hidden > 0) toast.info(tPlural(t, "NotesEditor", "DatabaseBulkCollapsed", hidden))
    void rowActions?.duplicateMany(openTicked)
  }

  // Ctrl+D with rows ticked copies each of them, wherever in the view the focus is.
  const onDuplicateKey = (event: HistoryKeyEvent) => {
    const primary = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
    if (!primary || event.shiftKey || event.altKey || event.defaultPrevented || event.key.toLowerCase() !== "d") return
    if (!editable || !rowActions || openTicked.length === 0 || isTextTarget(event.target)) return
    event.preventDefault()
    event.stopPropagation()
    duplicateTicked()
  }
  // Delete with rows ticked moves them to the Trash, as in the selection bar. Keys of an open menu bubble here too and are not for the rows.
  const onTrashKey = (event: HistoryKeyEvent) => {
    if ((event.key !== "Delete" && event.key !== "Backspace") || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    if (event.defaultPrevented || !editable || !rowActions || rowSelection.size === 0 || isTextTarget(event.target)) return
    const target = event.target instanceof Element ? event.target : null
    const onRows = target?.closest('[role="tabpanel"], [data-selection-bar]')
    if (target !== document.body && !(onRows && viewRef.current?.contains(onRows))) return
    event.preventDefault()
    event.stopPropagation()
    trashRows([...rowSelection])
  }
  const onViewKey = (event: HistoryKeyEvent) => {
    onDuplicateKey(event)
    onTrashKey(event)
    runHistoryKey(event)
  }
  const keys = useHistoryClaim(onViewKey)

  // Copy and cut take the ticked rows while there are any, from the grid, the selection bar or the body.
  const copyTicked = useRef<(event: ClipboardEvent) => void>(() => undefined)
  copyTicked.current = (event) => {
    const target = event.target
    if (openTicked.length === 0 || event.defaultPrevented || !event.clipboardData || !keys.held() || isTextTarget(target)) return
    // Text marked in the view, as in its title, is what was meant.
    const marked = window.getSelection()
    if (marked && !marked.isCollapsed && marked.anchorNode && viewRef.current?.contains(marked.anchorNode)) return
    if (target !== document.body && !(target instanceof Node && viewRef.current?.contains(target))) return
    const shown = schema && selected ? visiblePropertiesOf(selected, schema) : []
    const byId = new Map((rows ?? []).map((row) => [row.noteId, row]))
    const input: PlanInput = {
      databaseId,
      checkWords: { yes: t("NotesEditor", "DatabaseCheckYes"), no: t("NotesEditor", "DatabaseCheckNo") },
      rowIds: openTicked,
      columnIds: shown.map((property) => property.id),
      rowOf: (id) => byId.get(id),
      propertyOf: (id) => shown.find((property) => property.id === id),
      locale: intlLocale(language),
    }
    const range = { rowFrom: 0, rowTo: openTicked.length - 1, columnFrom: 0, columnTo: shown.length - 1 }
    event.preventDefault()
    writeClipboard(event.clipboardData, rangeCopy(range, input))
    if (event.type === "cut" && editable) void writes.applyPlan(planClear(range, input, shown.find((property) => property.type === "title")?.id ?? null), "cut")
  }
  useEffect(() => {
    const onClipboard = (event: ClipboardEvent) => copyTicked.current(event)
    document.addEventListener("copy", onClipboard)
    document.addEventListener("cut", onClipboard)
    return () => {
      document.removeEventListener("copy", onClipboard)
      document.removeEventListener("cut", onClipboard)
    }
  }, [])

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
  const known = isDrawn(selected?.layout)
  const columns = useMemo(() => {
    if (!schema || !selected) return []
    const shown = visiblePropertiesOf(selected, schema)
    return known ? shown : shown.filter((property) => property.type === "title")
  }, [schema, selected, known])
  // A table edits the columns it shows; a list or a board can edit any property, shown or not.
  const editableColumns = useMemo(
    () => (!schema || !selected ? [] : selected.layout === TABLE_LAYOUT || !known ? columns : liveProperties(schema)),
    [schema, selected, known, columns],
  )

  // A card shows the visible properties under its title, but not the one its column already says.
  const boardProperty = schema && selected && isBoard ? boardGroupProperty(selected, schema) : undefined
  const lineProperties = useMemo(() => columns.filter((property) => property.type !== "title"), [columns])
  const cardProperties = useMemo(() => columns.filter((property) => property.type !== "title" && property.id !== boardProperty?.id), [columns, boardProperty])
  // New adds to the first column that takes cards, which on a board need not be the first group.
  const newRowGroup = (): string | null => {
    if (!result) return null
    if (!isBoard) return result.groups[0]?.key ?? "all"
    return boardProperty ? (boardColumns(result.groups, boardProperty, new Set(selected?.group?.hidden)).find((column) => column.takesCards)?.key ?? null) : null
  }

  // The row open in the peek, when it was opened from here. The peek steps through the rows as this view shows them.
  const peeked = usePeekStore((store) => (store.item?.kind === "note" && store.item.row?.source === panelId ? store.item.id : null))
  const peeking = peeked !== null
  const peekOrder = useMemo(() => {
    if (!peeking || !result) return null
    const groups = isBoard
      ? boardProperty ? boardColumns(result.groups, boardProperty, hiddenColumns).map((column) => column.group) : []
      : result.groups.filter((group) => group.key === "all" || !collapsedHere.has(group.key))
    return [...new Set(groups.flatMap((group) => group.rows.map((row) => row.noteId)))]
  }, [peeking, result, isBoard, boardProperty, hiddenColumns, collapsedHere])
  useEffect(() => {
    if (peekOrder) useRowOrders.getState().publish(panelId, peekOrder)
  }, [panelId, peekOrder])
  useEffect(() => {
    if (peeking) return () => useRowOrders.getState().withdraw(panelId)
  }, [panelId, peeking])

  const bulkProperty = bulk ? editableColumns.find((property) => property.id === bulk.propertyId) : undefined
  const bulkRows = bulk ? rowsOf(bulk.rowIds) : []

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
  const layout = selected?.layout ?? ""
  const selectedLabel = selected ? viewLabel(selected) : ""
  const title = database.data.placement === "page" ? null : database.data.title
  const exportCsv = () => {
    if (!selected || !rows) return
    // A page database is named by its page.
    const fileTitle = title ?? client.getQueryData<NoteSummaryDto[]>(noteListKey)?.find((note) => note.id === database.data?.hostNoteId)?.title ?? ""
    void exportViewCsv({ schema, view: selected, rows, title: fileTitle, language }, t)
  }
  const selectionBar = (buttonId: string, announce: boolean) =>
    editable && actions && viewActions && rowSelection.size > 0 && ops ? (
      <SelectionBar count={rowSelection.size} announce={announce} onDuplicate={openTicked.length > 0 ? duplicateTicked : null} onDelete={() => ops.trash([...rowSelection])} onClear={() => setRowSelection(NO_ROWS)}>
        <BulkEditMenu
          id={buttonId}
          properties={editableColumns.filter((property) => property.type !== "title")}
          disabled={openTicked.length === 0}
          onPick={pickBulk}
        />
      </SelectionBar>
    ) : null

  return (
    <div data-database-state="ready" data-database-layout={layout} data-database-editable={editable ? "" : undefined} className="group/database" ref={viewRef} onKeyDown={onViewKey} onPointerDownCapture={onPress} onFocusCapture={keys.claim}>
      {title !== null || selected ? (
        <div data-database-band className="@container">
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
                    <span className={toolsClass(searchOpen)}>
                      <ViewToolbar
                        schema={schema}
                        actions={editable ? viewActions : null}
                        filterCount={filterCount}
                        sortCount={sortCount}
                        searchOpen={searchOpen}
                        search={search}
                        onToggleBar={() => setBarHidden((hidden) => !hidden)}
                        onOpenPill={showPill}
                        onSearchOpen={toggleSearch}
                        onSearch={setSearch}
                      />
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
                    {result ? (
                      <span data-row-count className="mx-1.5 text-[12.5px] whitespace-nowrap text-ink-3 tabular-nums @max-[480px]:hidden">
                        {result.shown === result.total
                          ? tPlural(t, "NotesEditor", "DatabaseCount", result.total)
                          : tPlural(t, "NotesEditor", "DatabaseCountOf", result.total, { shown: formatCount(result.shown, language) })}
                      </span>
                    ) : null}
                    {editable && actions && viewActions ? (
                      <Button
                        size="sm"
                        variant="solid"
                        icon={<AppIcon name="plus" size={13} />}
                        // A board with no column to add to says what it needs in its place.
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
                  {editable && addView ? (
                    <Menu>
                      <MenuTrigger asChild>
                        <IconButton icon="plus" iconSize={14} label={t("NotesEditor", "DatabaseAddView")} className="shrink-0" />
                      </MenuTrigger>
                      <MenuContent align="start">
                        {LAYOUTS.map((info) => (
                          <MenuItem
                            key={info.id}
                            icon={info.icon}
                            onSelect={() => {
                              void addView(info.id, t("NotesEditor", info.viewKey)).then((id) => {
                                if (id !== null) switchView(id)
                              })
                            }}
                          >
                            {t("NotesEditor", info.layoutKey)}
                          </MenuItem>
                        ))}
                      </MenuContent>
                    </Menu>
                  ) : null}
                </div>
              )
            }
          />
        </div>
      ) : null}
      {selected && hasBarContent && !barHidden ? (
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
        {selected && result && layout === LIST_LAYOUT ? (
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
        {selected && result && layout === BOARD_LAYOUT ? (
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
        {selected && result && layout !== LIST_LAYOUT && layout !== BOARD_LAYOUT ? (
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
              setBulk(null)
              // A key hands focus back to the button; a press elsewhere has taken it already.
              if (how !== "outside-grid" && how !== "outside-cell") (document.getElementById(bulk.anchorId) ?? document.getElementById(`${panelId}-bulk`))?.focus({ preventScroll: true })
            }}
          />
        ) : null}
        {selected && result && result.total > 0 && result.shown === 0 ? (
          <EmptyState
            title={t("NotesEditor", "DatabaseNoResults")}
            description={t("NotesEditor", "DatabaseNoResultsBody")}
            action={
              (viewActions && filterCount > 0) || search !== "" ? (
                <div className="flex flex-wrap justify-center gap-2">
                  {viewActions && filterCount > 0 ? (
                    <Button variant="outline" size="sm" onClick={clearFilters}>
                      {t("NotesEditor", "DatabaseClearFilters")}
                    </Button>
                  ) : null}
                  {search !== "" ? (
                    <Button variant="outline" size="sm" onClick={() => toggleSearch(false)}>
                      {t("NotesEditor", "DatabaseClearSearch")}
                    </Button>
                  ) : null}
                </div>
              ) : undefined
            }
            className="gap-1.5 py-4 [&_h2]:text-[15px] [&_h2]:font-semibold"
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
