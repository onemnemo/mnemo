import { useState } from "react"

import { navigate, useHashRoute } from "@/app/router"
import { AppIcon } from "@/components/icon/AppIcon"
import { middleClickOpens, NewTabMenu } from "@/components/shell/sidebar/OpenInNewTab"
import { NoteMark } from "@/library/tree/NoteMark"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { selectionFromHash } from "@/library/selection"
import { useNotesQuery, useUpdateNoteMetadata } from "@/notes/api"
import { metadataUpdateOf } from "@/notes/note-metadata"
import type { NoteSummaryDto } from "@/api/types"

/** How many favourites show before the list folds behind a "show more" row. */
const SHOWN = 4

/** Favourite pages, newest edit first. Pages are the only favourite kind for now. */
export function favouritePages(notes: readonly NoteSummaryDto[]): NoteSummaryDto[] {
  return notes.filter((note) => note.isFavorite).sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))
}

/** The pinned list above the library tree. It draws nothing until there is a favourite. */
export function FavouritesSection() {
  const t = useT()
  const nt = (key: string, params?: Record<string, string | number>) => t("Notes", key, params)
  const notes = useNotesQuery()
  const update = useUpdateNoteMetadata()
  const [all, setAll] = useState(false)
  const selection = selectionFromHash(useHashRoute())

  const favourites = favouritePages(notes.data ?? [])
  if (favourites.length === 0) return null

  const shown = all ? favourites : favourites.slice(0, SHOWN)
  const hidden = favourites.length - shown.length

  return (
    <div role="group" aria-label={nt("Favourites")} className="mt-[18px] first:mt-0">
      <div className="mb-1 flex h-5 items-center px-2 text-[12px] font-medium text-ink-3">{nt("Favourites")}</div>
      <div className="flex flex-col gap-px">
        {shown.map((note) => {
          const current = selection?.kind === "note" && selection.id === note.id
          return (
            <div
              key={note.id}
              className={cn(
                "group flex h-[30px] items-center rounded-md pl-2 pr-1 text-[14px] font-medium transition-colors duration-[var(--duration-instant)]",
                current ? "bg-frame-active text-ink" : "text-ink-2 hover:bg-frame-hover",
              )}
            >
              <NewTabMenu route={`notes/${note.id}`}>
                <button
                  type="button"
                  onClick={() => navigate("notes", note.id)}
                  {...middleClickOpens(`notes/${note.id}`)}
                  aria-current={current ? "page" : undefined}
                  className="flex h-full min-w-0 flex-1 items-center gap-[9px] rounded-md text-left outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-accent"
                >
                  <span className="grid size-4 shrink-0 place-items-center text-ink-3">
                    <NoteMark icon={note.emoji} />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{note.title.trim() || nt("Untitled")}</span>
                </button>
              </NewTabMenu>
              <button
                type="button"
                aria-label={nt("Unfavourite")}
                title={nt("Unfavourite")}
                onClick={() => void update.mutateAsync(metadataUpdateOf(note, { isFavorite: false }))}
                className="invisible grid size-5 shrink-0 place-items-center rounded text-ink-2 hover:bg-frame-active group-focus-within:visible group-hover:visible"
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
            className="flex h-7 w-full items-center rounded-md pl-[33px] text-left text-[13px] text-ink-3 outline-none transition-colors duration-[var(--duration-instant)] hover:bg-frame-hover hover:text-ink-2 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-accent"
          >
            {all ? nt("ShowLess") : nt("ShowMoreCount", { 0: hidden })}
          </button>
        ) : null}
      </div>
    </div>
  )
}
