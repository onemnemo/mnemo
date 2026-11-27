import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { dialog } from "@/stores/dialog"
import { toast } from "@/stores/toast"

import { useCheckboxDrag } from "@/components/ui/useCheckboxDrag"
import {
  purgeEntry as purgeRequest,
  resetUnfilteredTrashList,
  useEmptyTrashMutation,
  usePurgeMutation,
  useRestoreMutation,
  useTrashCountQuery,
  useTrashInvalidator,
  useTrashQuery,
} from "@/trash/api"
import { purgeMany } from "@/trash/purge-many"
import { DEFAULT_RETENTION_DAYS, retentionDays } from "@/trash/retention"
import type { TrashEntryDto, TrashRestoreResultDto } from "@/trash/types"
import { TrashArt } from "./TrashArt"
import { TrashHeader } from "./TrashHeader"
import { TrashRow } from "./TrashRow"
import { TrashSelectionBar } from "./TrashSelectionBar"
import { TrashSkeletonRows } from "./TrashSkeletonRows"
import { TrashTableHead } from "./TrashTableHead"
import { TrashChips } from "./TrashChips"

/** One request per pause in typing rather than one per keystroke. */
const SEARCH_DEBOUNCE_MS = 250

/**
 * The recovery surface: everything deleted that has not expired, and the two things that can be
 * done with each of them.
 *
 * It is one list across every module. Somebody who deleted the wrong thing an hour ago and
 * cannot remember which module it was in has one place to look, and the alternative, a trash per
 * module, makes that person search four.
 */
export function TrashPage() {
  const t = useT()

  const [typed, setTyped] = useState("")
  const [query, setQuery] = useState("")
  const [kind, setKind] = useState<string | null>(null)
  // Entries whose restore came back with nowhere to put them. Held per session rather than
  // fetched: the server only reports it in answer to an attempt, so nothing is known until one
  // has been made.
  const [needsDestination, setNeedsDestination] = useState<readonly string[]>([])
  const [picked, setPicked] = useState<readonly string[]>([])
  const [bulkBusy, setBulkBusy] = useState(false)
  const pageRef = useRef<HTMLDivElement>(null)
  const tableRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [typed])

  const trash = useTrashQuery({ kind: kind ?? undefined, query })
  const restore = useRestoreMutation()
  const purge = usePurgeMutation()
  const empty = useEmptyTrashMutation()
  const counts = useTrashCountQuery()
  const invalidate = useTrashInvalidator()

  const reportError = () => toast.warning(t("Common", "Error"))
  const confirmForever = (title: string, message: string, confirmLabel: string) =>
    dialog.confirm({
      title,
      message,
      destructive: true,
      initialFocus: "cancel",
      confirmLabel,
      cancelLabel: t("Common", "Cancel"),
    })

  const entries = useMemo(() => trash.data?.pages.flatMap((page) => page.entries) ?? [], [trash.data])
  const busy = restore.isPending || purge.isPending || empty.isPending || bulkBusy
  const pickedSet = useMemo(() => new Set(picked), [picked])
  const needsSet = useMemo(() => new Set(needsDestination), [needsDestination])
  const selected = useMemo(() => entries.filter((entry) => pickedSet.has(entry.id)), [entries, pickedSet])
  const selectedNote = selected.length > 0 ? tPlural(t, "Trash", "Selected", selected.length) : ""
  const allSelected = entries.length > 0 && selected.length === entries.length
  // Rounded up to the minute so memoized rows keep still and a fresh entry never reads 31 days left.
  const now = Math.ceil(Date.now() / 60_000) * 60_000
  const filtering = query.trim().length > 0 || kind !== null
  const keepDays = entries[0] ? retentionDays(entries[0]) : DEFAULT_RETENTION_DAYS
  const nothingHere = trash.isSuccess && entries.length === 0 && !filtering

  // Falls back to All once a filter that had entries runs out, so the list is not left blank.
  const seenKind = useRef<string | null>(null)
  const client = useQueryClient()
  useLayoutEffect(() => {
    if (kind === null || !trash.isSuccess || trash.isFetching) return
    if (entries.length > 0) seenKind.current = kind
    else if (seenKind.current === kind && query.trim() === "") {
      // The cached All list still holds what was just restored, so drop it before showing it.
      void resetUnfilteredTrashList(client)
      seenKind.current = null
      setKind(null)
    }
  }, [client, kind, query, entries.length, trash.isSuccess, trash.isFetching])

  useEffect(() => {
    if (selected.length === 0) return
    const clear = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return
      const target = event.target
      if (target instanceof Node && target !== document.body && !pageRef.current?.contains(target)) return
      clearSelection()
    }
    document.addEventListener("keydown", clear)
    return () => document.removeEventListener("keydown", clear)
  }, [selected.length])

  // The bar that held focus is about to unmount, so focus moves to the table rather than the page.
  function clearSelection() {
    setPicked([])
    tableRef.current?.focus()
  }

  const startCheckDrag = useCheckboxDrag(
    entries.map((entry) => entry.id),
    pickedSet,
    (next) => setPicked([...next]),
    "data-entry-id",
  )

  const toggle = useCallback((id: string) => {
    setPicked((current) => (current.includes(id) ? current.filter((other) => other !== id) : [...current, id]))
  }, [])

  function changeKind(next: string | null) {
    seenKind.current = null
    setKind(next)
  }

  /**
   * The title of the one entry holding this one back, when the list happens to have it loaded.
   *
   * Only ever one. A run of titles would have to be read into a sentence written for a single name,
   * and past one the count is the more useful thing to say anyway.
   */
  function blockerTitle(ids: readonly string[]): string {
    if (ids.length !== 1) return ""
    return entries.find((entry) => entry.id === ids[0])?.title ?? ""
  }

  async function restoreEntry(entry: TrashEntryDto, destinationId?: string) {
    let result: TrashRestoreResultDto | undefined
    try {
      result = (await restore.mutateAsync({ entryIds: [entry.id], destinationId })).results[0]
    } catch {
      reportError()
      return
    }
    if (!result) return

    if (result.outcome === "destination_required") {
      setNeedsDestination((current) => (current.includes(entry.id) ? current : [...current, entry.id]))
    }
    reportRestore(result, t)
  }

  /** Resolves to whether the person confirmed, whatever the request then did. */
  async function purgeEntry(entry: TrashEntryDto): Promise<boolean> {
    const confirmed = await confirmForever(
      t("Trash", "DeleteForeverTitle"),
      t("Trash", "DeleteForeverConfirmFormat", { 0: entry.title }),
      t("Trash", "DeleteForever"),
    )
    if (!confirmed) return false

    try {
      const result = await purge.mutateAsync(entry.id)
      if (result.purged) {
        toast.success(t("Trash", "PurgedFormat", { 0: entry.title }))
        return true
      }
      const holding = blockerTitle(result.blockingEntryIds)
      toast.warning(
        holding
          ? t("Trash", "PurgeBlockedByFormat", { 0: holding })
          : tPlural(t, "Trash", "PurgeBlocked", result.blockingEntryIds.length),
      )
    } catch {
      reportError()
    }
    return true
  }

  async function restoreSelected() {
    const chosen = selected
    clearSelection()
    if (chosen.length === 1) {
      await restoreEntry(chosen[0]!)
      return
    }

    let results: TrashRestoreResultDto[]
    try {
      results = (await restore.mutateAsync({ entryIds: chosen.map((entry) => entry.id) })).results
    } catch {
      reportError()
      return
    }

    const asking = results.filter((result) => result.outcome === "destination_required").map((result) => result.entryId)
    if (asking.length > 0) setNeedsDestination((current) => [...current, ...asking.filter((id) => !current.includes(id))])

    const back = results.filter((result) => result.outcome === "restored" || result.outcome === "rooted").length
    if (back === chosen.length) toast.success(tPlural(t, "Trash", "BulkRestored", back))
    else if (back === 0) toast.warning(t("Trash", "BulkRestoredNone"))
    else toast.warning(tPlural(t, "Trash", "BulkRestoredSome", chosen.length, { restored: back }))
  }

  async function purgeSelected() {
    const chosen = selected
    if (chosen.length === 1) {
      const confirmed = await purgeEntry(chosen[0]!)
      if (confirmed) clearSelection()
      return
    }

    const confirmed = await confirmForever(
      t("Trash", "DeleteForeverTitle"),
      tPlural(t, "Trash", "DeleteSelectedConfirm", chosen.length),
      t("Trash", "DeleteForever"),
    )
    if (!confirmed) return

    clearSelection()
    setBulkBusy(true)
    const { purged, blocked, failed } = await purgeMany(
      chosen.map((entry) => entry.id),
      purgeRequest,
    ).finally(() => {
      setBulkBusy(false)
      invalidate()
    })

    if (purged > 0) toast.success(tPlural(t, "Trash", "EmptyDone", purged))
    if (blocked > 0) toast.warning(tPlural(t, "Trash", "EmptyBlocked", blocked))
    if (failed) reportError()
  }

  async function emptyEverything() {
    const confirmed = await confirmForever(
      t("Trash", "EmptyTrashTitle"),
      t("Trash", "EmptyTrashConfirm"),
      t("Trash", "EmptyTrash"),
    )
    if (!confirmed) return

    try {
      const result = await empty.mutateAsync()
      if (result.blocked.length > 0) toast.warning(tPlural(t, "Trash", "EmptyBlocked", result.blocked.length))
      else toast.success(tPlural(t, "Trash", "EmptyDone", result.purgedCount))
    } catch {
      reportError()
    }
  }

  // Stable identities so a selection change re-renders only the rows whose box changed.
  const latest = useRef({ restoreEntry, purgeEntry })
  latest.current = { restoreEntry, purgeEntry }
  const onRestore = useCallback(
    (entry: TrashEntryDto, destinationId?: string) => void latest.current.restoreEntry(entry, destinationId),
    [],
  )
  const onPurge = useCallback((entry: TrashEntryDto) => void latest.current.purgeEntry(entry), [])

  return (
    <div ref={pageRef}>
      <div aria-live="polite" className="sr-only">
        {selectedNote}
      </div>
      <TrashHeader
        keepDays={keepDays}
        query={typed}
        onQueryChange={setTyped}
        hasEntries={!nothingHere}
        onEmpty={() => void emptyEverything()}
        // Empty destroys the whole trash, not the filtered view, so it is only offered when
        // the list on screen is the whole trash and the button cannot mean two things.
        emptyDisabled={busy || filtering || entries.length === 0}
      />

      {nothingHere ? null : selected.length > 0 ? (
        <TrashSelectionBar
          count={selected.length}
          busy={busy}
          onRestore={() => void restoreSelected()}
          onPurge={() => void purgeSelected()}
          onClear={clearSelection}
        />
      ) : (
        <div className="mt-6 flex min-h-10 items-center">
          <TrashChips
            kind={kind}
            onChange={changeKind}
            counts={counts.data?.byKind}
            total={counts.data?.count}
            loading={counts.isPending}
          />
        </div>
      )}

      {trash.isPending || entries.length > 0 || (trash.isSuccess && filtering) ? (
        <div
          ref={tableRef}
          tabIndex={-1}
          role="table"
          onPointerDown={startCheckDrag}
          aria-label={t("Trash", "Title")}
          className={cn("mt-3 text-[14px] outline-none", entries.length > 0 || trash.isPending ? "border-b border-line" : "")}
        >
          <TrashTableHead
            hasEntries={entries.length > 0}
            checked={allSelected ? true : selected.length > 0 ? "indeterminate" : false}
            anySelected={selected.length > 0}
            onToggleAll={() => (allSelected ? clearSelection() : setPicked(entries.map((entry) => entry.id)))}
          />
          {trash.isPending ? <TrashSkeletonRows /> : null}
          {entries.map((entry) => (
            <TrashRow
              key={entry.id}
              entry={entry}
              now={now}
              busy={busy}
              needsDestination={needsSet.has(entry.id)}
              selected={pickedSet.has(entry.id)}
              anySelected={selected.length > 0}
              onToggle={toggle}
              onRestore={onRestore}
              onPurge={onPurge}
            />
          ))}
        </div>
      ) : null}

      {trash.hasNextPage ? (
        <div className="mt-4 flex justify-center">
          <Button
            variant="ghost"
            size="md"
            loading={trash.isFetchingNextPage}
            onClick={() => void trash.fetchNextPage()}
          >
            {t("Trash", "LoadMore")}
          </Button>
        </div>
      ) : null}

      <div aria-live="polite">
        {trash.isSuccess && entries.length === 0 ? (
          filtering ? (
            <p className="flex min-h-[37px] items-center border-y border-line px-2.5 text-ink-3">{t("Trash", "NoMatches")}</p>
          ) : (
            <EmptyState
              className="pt-24"
              art={<TrashArt />}
              title={t("Trash", "EmptyTitle")}
              description={tPlural(t, "Trash", "EmptyKeep", keepDays)}
            />
          )
        ) : null}
      </div>

      {trash.isError ? (
        <div role="alert" className="mt-8 flex items-start gap-2.5 rounded-lg bg-danger-wash px-3 py-2.5">
          <AppIcon name="triangle-alert" size={16} strokeWidth={1.8} className="mt-px shrink-0 text-danger" />
          <p className="flex-1 text-[12.5px] leading-snug text-ink-2">{t("Trash", "Unavailable")}</p>
          <Button variant="ghost" size="sm" loading={trash.isFetching} onClick={() => void trash.refetch()}>
            {t("Common", "Retry")}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

/**
 * Says what happened to one entry.
 *
 * Every outcome is reported, including the ones that worked: the row leaves the list either way,
 * so without this a restore that went somewhere other than where it came from looks exactly like
 * one that went home.
 */
function reportRestore(result: TrashRestoreResultDto, t: ReturnType<typeof useT>) {
  switch (result.outcome) {
    case "restored":
      toast.success(t("Trash", "RestoredFormat", { 0: result.title }))
      return
    case "rooted":
      toast.info(t("Trash", "RestoredToRootFormat", { 0: result.title }))
      return
    case "container_held":
      toast.warning(t("Trash", "RestoreContainerHeld"))
      return
    case "destination_required":
      toast.warning(t("Trash", "RestoreNeedsDestination"))
      return
    case "no_longer_generated":
      toast.warning(t("Trash", "RestoreNoLongerGenerated"))
      return
    case "missing":
      toast.warning(t("Trash", "RestoreMissing"))
  }
}
