import type { ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"

import { Body, Dash, Head, ItemCard, ItemRow, Stat, useWidgetTitle } from "../../parts"
import { STRIP_CARDS, stripFrameless } from "../card-strip"
import { CardStrip } from "../CardStrip"
import type { WidgetProps } from "../registry"
import { WidgetError, WidgetLoading } from "../states"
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
  const title = useWidgetTitle(manifest)
  const notes = useRecentNotes(instance, manifest)

  const cards = stripFrameless(instance.size, renderColumns)
  const tall = instance.size.rows >= 2

  if (cards) {
    return (
      <CardStrip
        title={title}
        icon="notebook-text"
        state={notes.state}
        retry={notes.retry}
        empty={<Stat faint value={<Dash />} />}
        framedEmpty
      >
        {notes.rows.slice(0, STRIP_CARDS).map((row) => (
          <ItemCard key={row.noteId} glyph={glyph(row.emoji, 20)} title={row.title} meta={row.date} href={`#/notes/${row.noteId}`} />
        ))}
      </CardStrip>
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
        <Stat faint value={<Dash />} />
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
