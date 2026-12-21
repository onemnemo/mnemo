import { useState, type ReactNode } from "react"

import { navigate, useHashRoute } from "@/app/router"
import { middleClickOpens } from "@/app/tabs/middle-click"
import { useWarmOnHover } from "@/app/useWarmOnHover"
import { AppIcon } from "@/components/icon/AppIcon"
import { NewTabMenu } from "@/components/shell/sidebar/NewTabMenu"
import { SidebarSection } from "@/components/shell/sidebar/SidebarParts"
import { NoteMark } from "@/library/tree/NoteMark"
import { useT } from "@/i18n/useT"
import { FOCUS_INSET } from "@/components/ui/interaction"
import { cn } from "@/lib/utils"
import { routeOfItem, selectionFromHash } from "@/library/selection"
import { KIND_ICON, type LibraryKind } from "@/library/types"
import { useDatabasePlaces, type DatabasePlaces } from "@/databases/places"
import { useMindmapListQuery, useSetMapFavourite } from "@/mindmap/api"
import type { MindmapDocumentSummary } from "@/mindmap/model/document"
import { useNotesQuery, useUpdateNoteMetadata } from "@/notes/api"
import { metadataUpdateOf } from "@/notes/note-metadata"
import type { NoteSummaryDto } from "@/api/types"

const SHOWN = 4

interface Favourite {
  kind: "note" | "map"
  id: string
  title: string
  modifiedAt: string
  mark: ReactNode
  /** The database a row is in. */
  context?: string
  unfavourite: () => void
}

function favouriteEntries(
  notes: readonly NoteSummaryDto[],
  maps: readonly MindmapDocumentSummary[],
  kinds: readonly LibraryKind[],
  places: DatabasePlaces,
  on: { note: (note: NoteSummaryDto) => void; map: (id: string) => void },
): Favourite[] {
  const entries: Favourite[] = []
  if (kinds.includes("note")) {
    for (const note of notes) {
      if (!note.isFavorite || places.hides(note)) continue
      entries.push({
        kind: "note",
        id: note.id,
        title: note.title,
        modifiedAt: note.modifiedAt,
        mark: <NoteMark icon={note.emoji} empty={note.isEmpty} database={Boolean(note.pageDatabaseId)} />,
        context: places.nameFor(note),
        unfavourite: () => on.note(note),
      })
    }
  }
  if (kinds.includes("map")) {
    for (const map of maps) {
      if (!map.isFavorite) continue
      entries.push({
        kind: "map",
        id: map.id,
        title: map.title,
        modifiedAt: map.modifiedAt ?? "",
        mark: <AppIcon name={KIND_ICON.map} size={16} className="text-ink-3" />,
        unfavourite: () => on.map(map.id),
      })
    }
  }
  return entries.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))
}

export function FavouritesSection({ kinds }: { kinds: readonly LibraryKind[] }) {
  const t = useT()
  const nt = (key: string, params?: Record<string, string | number>) => t("Notes", key, params)
  const notes = useNotesQuery()
  const maps = useMindmapListQuery()
  const updateNote = useUpdateNoteMetadata()
  const setMapFavourite = useSetMapFavourite()
  const [all, setAll] = useState(false)
  const selection = selectionFromHash(useHashRoute())

  const places = useDatabasePlaces(notes.data, notes.data?.some((note) => note.isFavorite && note.databaseId))
  const favourites = favouriteEntries(notes.data ?? [], maps.data ?? [], kinds, places, {
    note: (note) => void updateNote.mutateAsync(metadataUpdateOf(note, { isFavorite: false })),
    map: (id) => setMapFavourite.mutate({ id, isFavorite: false }),
  })
  if (favourites.length === 0) return null

  const shown = all ? favourites : favourites.slice(0, SHOWN)
  const hidden = favourites.length - shown.length

  return (
    <SidebarSection label={nt("Favourites")}>
      <div className="flex flex-col gap-px">
        {shown.map((entry) => {
          const current = selection?.kind === entry.kind && selection.id === entry.id
          const untitled = entry.kind === "map" ? t("Mindmap", "UntitledMap") : nt("Untitled")
          return (
            <div
              key={`${entry.kind}:${entry.id}`}
              className={cn(
                "group flex h-[30px] items-center rounded-md pl-2 pr-1 text-[14px] transition-colors duration-[var(--duration-instant)] hover:bg-frame-hover",
                current ? "text-ink" : "text-ink-2",
              )}
            >
              <FavouriteOpen entry={entry} current={current} label={entry.title.trim() || untitled} />
              <button
                type="button"
                aria-label={nt("Unfavourite")}
                title={nt("Unfavourite")}
                onClick={entry.unfavourite}
                className="invisible grid size-5 shrink-0 place-items-center rounded-md text-ink-2 hover:bg-frame-active group-focus-within:visible group-hover:visible"
              >
                <AppIcon name="common/star-filled" size={13} preserveColors={false} />
              </button>
            </div>
          )
        })}
        {hidden > 0 || all ? (
          <button
            type="button"
            onClick={() => setAll((value) => !value)}
            className={cn(
              "flex h-7 w-full items-center rounded-md pl-[33px] text-left text-[13px] text-ink-3 transition-colors duration-[var(--duration-instant)] hover:bg-frame-hover hover:text-ink-2",
              FOCUS_INSET,
            )}
          >
            {all ? nt("ShowLess") : nt("ShowMoreCount", { 0: hidden })}
          </button>
        ) : null}
      </div>
    </SidebarSection>
  )
}

// A separate component so each row gets its own warm-up hook.
function FavouriteOpen({ entry, current, label }: { entry: Favourite; current: boolean; label: string }) {
  const [base, id] = routeOfItem(entry.kind, entry.id)
  const route = `${base}/${id}`
  const warm = useWarmOnHover(route)

  return (
    <NewTabMenu route={route}>
      <button
        type="button"
        onClick={() => navigate(base, id)}
        {...warm}
        {...middleClickOpens(route)}
        aria-current={current ? "page" : undefined}
        className={cn("flex h-full min-w-0 flex-1 items-center gap-[9px] rounded-md text-left", FOCUS_INSET)}
      >
        <span className="grid size-4 shrink-0 place-items-center text-ink-3">{entry.mark}</span>
        <span className="min-w-0 flex-1 truncate">
          {label}
          {entry.context ? <span className="ml-1.5 text-[12.5px] font-normal text-ink-3">{entry.context}</span> : null}
        </span>
      </button>
    </NewTabMenu>
  )
}
