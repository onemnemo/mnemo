import { useState } from "react"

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
import { selectionFromHash } from "@/library/selection"
import { useNotesQuery, useUpdateNoteMetadata } from "@/notes/api"
import { metadataUpdateOf } from "@/notes/note-metadata"
import type { NoteSummaryDto } from "@/api/types"

const SHOWN = 4

function favouritePages(notes: readonly NoteSummaryDto[]): NoteSummaryDto[] {
  return notes.filter((note) => note.isFavorite).sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))
}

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
    <SidebarSection label={nt("Favourites")}>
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
              <FavouriteOpen note={note} current={current} label={note.title.trim() || nt("Untitled")} />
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
function FavouriteOpen({ note, current, label }: { note: NoteSummaryDto; current: boolean; label: string }) {
  const route = `notes/${note.id}`
  const warm = useWarmOnHover(route)

  return (
    <NewTabMenu route={route}>
      <button
        type="button"
        onClick={() => navigate("notes", note.id)}
        {...warm}
        {...middleClickOpens(route)}
        aria-current={current ? "page" : undefined}
        className={cn("flex h-full min-w-0 flex-1 items-center gap-[9px] rounded-md text-left", FOCUS_INSET)}
      >
        <span className="grid size-4 shrink-0 place-items-center text-ink-3">
          <NoteMark icon={note.emoji} />
        </span>
        <span className="min-w-0 flex-1 truncate">{label}</span>
      </button>
    </NewTabMenu>
  )
}
