import { useEffect, useMemo, useRef } from "react"

import { describeError } from "@/api/error-copy"
import { navigate } from "@/app/router"
import { AppIcon } from "@/components/icon/AppIcon"
import { ModuleHomePage } from "@/components/module-home/ModuleHomePage"
import { ModuleHomeSection } from "@/components/module-home/ModuleHomeSection"
import { ModuleHomeHeader } from "@/components/module-home/ModuleHomeHeader"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { Skeleton } from "@/components/ui/skeleton"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { useApplyLibraryMove, useCreateLibraryFolder, useLibraryData } from "@/library/api"
import { useRemoveFolder } from "@/library/folder-removal"
import { planAppendMove, planLibraryMove } from "@/library/plan"
import type { TreeDragHandle } from "@/library/tree/geometry"
import { deckDropTarget } from "./deckDropTarget"
import { TreeDragLayer } from "@/library/tree/TreeDragLayer"
import { foldersForFilter } from "@/library/tree-model"
import { useLibraryDrag } from "@/library/useLibraryDrag"
import { exportFolderOf, importIntoFolder } from "@/library/transfer"
import { dialog } from "@/stores/dialog"
import { toast } from "@/stores/toast"

import { useAggregateDueQuery, useCreateDeck, useDecksQuery, useDeckForecastsQuery } from "../api"
import { aheadOptions } from "./ahead-target"
import { studyDueRoute } from "../session/run"
import { DeckGrid } from "./components/DeckGrid"
import { DuePanel } from "./components/DuePanel"
import { LibraryToolbar } from "./components/LibraryToolbar"
import { LibraryTree } from "./components/LibraryTree"
import { useTransfer } from "../transfer/store"
import { useLibraryView } from "./store"
import { buildLibrary, decksInScope, sortDecks, type FolderRowModel } from "./tree"

export function LibraryPage() {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)

  const decks = useDecksQuery()
  const shared = useLibraryData()
  const folders = useMemo(
    () => foldersForFilter(shared.folders, shared.items, "deck"),
    [shared.folders, shared.items],
  )
  const aggregateDue = useAggregateDueQuery()
  const caughtUp = aggregateDue.data?.total === 0
  const forecasts = useDeckForecastsQuery(8, caughtUp)
  const ahead = useMemo(
    () => (caughtUp && forecasts.data && decks.data ? aheadOptions(forecasts.data, decks.data) : null),
    [caughtUp, forecasts.data, decks.data],
  )
  useEffect(() => {
    if (forecasts.isError) toast.warning(t("Flashcards", "StudyAheadErrorTitle"), { description: describeError(t, forecasts.error) })
  }, [forecasts.isError, forecasts.error, t])

  const createDeck = useCreateDeck()
  const createFolder = useCreateLibraryFolder()

  const search = useLibraryView((s) => s.search)
  const sort = useLibraryView((s) => s.sort)
  const layout = useLibraryView((s) => s.layout)
  const collapsed = useLibraryView((s) => s.collapsed)
  const toggleFolder = useLibraryView((s) => s.toggleFolder)
  const toggleAll = useLibraryView((s) => s.toggleAll)

  const model = useMemo(
    () => buildLibrary({ folders, decks: decks.data ?? [], search, sort, collapsed }),
    [folders, decks.data, search, sort, collapsed],
  )

  // The grid is flat, so it takes everything the search leaves in scope rather than
  // the rows: a collapsed folder is a list idea and must not hide a card.
  const gridDecks = useMemo(
    () => sortDecks(decksInScope(decks.data ?? [], search), sort),
    [decks.data, search, sort],
  )
  const folderNames = useMemo(
    () => new Map(shared.folders.map((folder) => [folder.id, folder.name])),
    [shared.folders],
  )

  const loaded = decks.isSuccess && !shared.loading && !shared.failed
  const isError = decks.isError || shared.failed
  const deckCount = decks.data?.length ?? 0
  const shownCount = layout === "grid" ? gridDecks.length : model.rows.length
  const showEmpty = loaded && deckCount === 0
  const showNoResults = loaded && deckCount > 0 && shownCount === 0
  const due = aggregateDue.data
  const cardCount = (decks.data ?? []).reduce((sum, deck) => sum + deck.totalCards, 0)
  const totals = [
    tPlural(t, "Flashcards", { one: "DeckCountOne", many: "DeckCountMany" }, deckCount),
    tPlural(t, "Flashcards", { one: "DeckCardCountOne", many: "DeckCardCountMany" }, cardCount),
  ]

  // With nothing due, Study ahead reviews the first deck in the due sort.
  const studyTarget = useMemo(() => sortDecks(decks.data ?? [], "due")[0] ?? null, [decks.data])

  const onCreateDeck = async () => {
    const value = await dialog.prompt({
      title: fc("NewDeck"),
      defaultValue: fc("DefaultDeckName"),
      placeholder: fc("DeckNamePlaceholder"),
      confirmLabel: t("Common", "Create"),
      cancelLabel: t("Common", "Cancel"),
    })
    const name = value?.trim()
    if (!name) return
    const deck = await createDeck.mutateAsync({ name, folderId: null, presetId: null })
    if (deck && typeof deck === "object" && "id" in deck) navigate("flashcard-deck", String(deck.id))
  }

  // No prompt: the folder lands named "New folder" and is renamed inline from the row.
  const onCreateFolder = async () => {
    await createFolder.mutateAsync({ name: t("Library", "NewFolder"), parentId: null })
  }

  const folderIds = useMemo(() => folders.map((f) => f.id), [folders])

  const surfaceRef = useRef<HTMLDivElement>(null)
  const applyMove = useApplyLibraryMove()
  const removeFolder = useRemoveFolder({ filter: "deck", folders: shared.folders, items: shared.items })

  const drag = useLibraryDrag({
    surfaceRef,
    scrollRef: surfaceRef,
    folders: shared.folders,
    retarget: deckDropTarget,
    // Planned from the data in hand: while a move settles there is nothing to plan against.
    plan: (handle: TreeDragHandle, target) => {
      if (applyMove.isPending) return null
      const data = { folders: shared.folders, items: shared.items }
      // The table sorts decks by due or name, so a deck drop files last rather than reordering siblings.
      const planned = handle.kind === "folder" ? planLibraryMove(handle, target, data) : planAppendMove(handle, target, data)
      return planned.folderWrites.length === 0 && planned.itemMoves.length === 0 ? null : planned
    },
    onDrop: (planned) =>
      applyMove.mutate(planned, {
        onError: () =>
          toast.warning(t("Library", "MoveErrorTitle"), { description: t("Library", "MoveErrorMessage") }),
      }),
  })

  // Import and export reach everything under the folder, collapsed or not.
  const importHere = (row: FolderRowModel) => importIntoFolder("deck", row.folder, shared.folders)
  const exportFolder = (row: FolderRowModel) =>
    exportFolderOf("deck", row.folder, shared.folders, shared.items)

  const openTransfer = () =>
    useTransfer.getState().open({
      direction: "both",
      scope: {
        label: fc("TransferScopeAllDecks"),
        deckIds: decksInScope(decks.data ?? [], search).map((deck) => deck.id),
        // Only an unfiltered library is the whole collection, and only the whole collection is a
        // backup. A search narrows what goes into the file, so what comes out is an export.
        wholeCollection: search.trim().length === 0,
      },
    })

  return (
    <ModuleHomePage>
      <ModuleHomeHeader
        title={fc("Title")}
        secondary={
          <Button
            variant="ghost"
            icon={<AppIcon name="table" size={14} />}
            onClick={() => navigate("flashcard-browse")}
          >
            {fc("BrowseTitle")}
          </Button>
        }
        menuLabel={fc("MoreActions")}
        menuItems={[
          { id: "import", label: fc("Import"), icon: "common/download", opensDialog: true, onSelect: openTransfer },
          {
            id: "new-folder",
            label: t("Library", "NewFolder"),
            icon: "common/folder",
            onSelect: () => void onCreateFolder(),
          },
        ]}
        menuFooter={loaded ? totals : null}
        primary={{ label: fc("NewDeck"), onSelect: () => void onCreateDeck() }}
      />

      {isError ? (
        <div className="mx-auto flex max-w-[360px] flex-col items-center gap-3 py-16 text-center">
          <div className="grid size-14 place-items-center rounded-xl bg-canvas text-ink-icon shadow-[0_0_0_1px_var(--line)]">
            <AppIcon name="triangle-alert" size={22} strokeWidth={1.5} />
          </div>
          <div>
            <h2 className="text-[14px] font-medium text-ink">{fc("LibraryLoadFailedTitle")}</h2>
            <p className="mt-0.5 text-[12.5px] text-ink-3">{fc("LibraryLoadFailedHint")}</p>
          </div>
          <Button
            variant="outline"
            className="mt-1"
            onClick={() => {
              void decks.refetch()
              shared.retry()
            }}
          >
            {fc("Retry")}
          </Button>
        </div>
      ) : !loaded ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-11 w-full rounded-lg" />
          ))}
        </div>
      ) : (
        <>
          {due && !showEmpty ? (
            <DuePanel
              due={due}
              ahead={ahead}
              onStudy={() => {
                const route = due.total > 0 ? studyDueRoute(decks.data ?? []) : null
                if (route) navigate("flashcard-session", ...route)
                else if (studyTarget) navigate("flashcard-session", studyTarget.id, "review", "all")
              }}
              onAhead={(deckId, days) => navigate("flashcard-session", deckId, "ahead", String(days))}
            />
          ) : null}

          {!showEmpty ? (
            <ModuleHomeSection>
            <LibraryToolbar onToggleAll={() => toggleAll(folderIds)} />
            {layout === "grid" ? (
              gridDecks.length > 0 ? (
                <DeckGrid
                  decks={gridDecks}
                  folderNames={folderNames}
                  onOpenDeck={(id) => navigate("flashcard-deck", id)}
                />
              ) : null
            ) : model.rows.length > 0 ? (
              <LibraryTree
                rows={model.rows}
                onOpenDeck={(id) => navigate("flashcard-deck", id)}
                onToggleFolder={toggleFolder}
                onImportFolder={importHere}
                onExportFolder={exportFolder}
                onDeleteFolder={(row) => void removeFolder(row.folder)}
                drag={drag}
                surfaceRef={surfaceRef}
              />
            ) : null}
            </ModuleHomeSection>
          ) : null}

          <TreeDragLayer {...drag} />

          {showEmpty ? (
            <EmptyState
              className="mt-12"
              icon="common/book"
              title={fc("LibraryEmptyTitle")}
              description={fc("LibraryEmptyDescription")}
              action={
                <Button size="sm" onClick={() => void onCreateDeck()}>
                  {fc("NewDeck")}
                </Button>
              }
            />
          ) : null}

          {showNoResults ? (
            <EmptyState
              className="mt-12"
              icon="common/search"
              title={fc("NoResultsTitle")}
              description={fc("NoResultsDescription")}
            />
          ) : null}
        </>
      )}
    </ModuleHomePage>
  )
}
