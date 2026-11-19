import type { ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Skeleton } from "@/components/ui/skeleton"
import { useT } from "@/i18n/useT"

import { Body, CardRow, Empty, Head, ItemCard, ItemRow, useWidgetTitle } from "../../parts"
import type { WidgetProps } from "../registry"
import { WidgetError, WidgetLoading } from "../states"
import { RECENT_NOTES_CARDS, recentNotesFrameless } from "./layout"
import { useRecentNotes } from "./useRecentNotes"

/** A page's own emoji, or the neutral page glyph. */
const glyph = (emoji: string | null, size: number): ReactNode =>
  emoji ?? <AppIcon name="file-text" size={size} strokeWidth={1.6} />

/**
 * Recently touched notes, each opening the note.
 *
 * A four wide short tile lays them out as cards, as Pick up where you left off does. Every other
 * size is a list: four rows when one tall, as many as the setting allows when taller. The folder
 * path shows only where there is a wide row to put it in.
 */
export function RecentNotesWidget({ instance, manifest, renderColumns }: WidgetProps) {
  const t = useT()
  const title = useWidgetTitle(manifest)
  const notes = useRecentNotes(instance, manifest)

  const cards = recentNotesFrameless(instance.size, renderColumns)
  const tall = instance.size.rows >= 2

  if (cards) {
    const panel = (content: ReactNode) => <div className="flex min-h-0 flex-1 flex-col rounded-xl bg-frame px-4 py-3.5">{content}</div>
    return (
      <div className="flex h-full w-full flex-col">
        <Head title={title} icon="notebook-text" className="ml-1" />
        {notes.state === "loading" ? (
          <CardRow columns={RECENT_NOTES_CARDS}>
            {Array.from({ length: RECENT_NOTES_CARDS }, (_, index) => (
              <Skeleton key={index} className="rounded-xl" />
            ))}
          </CardRow>
        ) : notes.state === "error" ? (
          panel(<WidgetError onRetry={notes.retry} />)
        ) : notes.state === "empty" ? (
          panel(<Empty>{t("RecentNotes", "EmptyWindow")}</Empty>)
        ) : (
          <CardRow columns={RECENT_NOTES_CARDS}>
            {notes.rows.slice(0, RECENT_NOTES_CARDS).map((row) => (
              <ItemCard key={row.noteId} glyph={glyph(row.emoji, 20)} title={row.title} meta={row.date} href={`#/notes/${row.noteId}`} />
            ))}
          </CardRow>
        )}
      </div>
    )
  }

  const rows = notes.rows.slice(0, tall ? 10 : 4)

  return (
    <Body>
      <Head title={title} icon="notebook-text" />

      {notes.state === "loading" ? (
        <WidgetLoading rows={4} />
      ) : notes.state === "error" ? (
        <WidgetError onRetry={notes.retry} />
      ) : notes.state === "empty" ? (
        <Empty>{t("RecentNotes", "EmptyWindow")}</Empty>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {rows.map((row) => (
            <ItemRow
              key={row.noteId}
              glyph={glyph(row.emoji, 16)}
              title={row.title}
              meta={renderColumns >= 2 && tall ? row.meta : row.date}
              href={`#/notes/${row.noteId}`}
            />
          ))}
        </div>
      )}
    </Body>
  )
}
