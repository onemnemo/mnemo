import type { ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"

import { Body, Dash, Head, ItemCard, ItemRow, Stat, useWidgetTitle } from "../../parts"
import { STRIP_CARDS, stripFrameless } from "../card-strip"
import { CardStrip } from "../CardStrip"
import type { WidgetProps } from "../registry"
import { WidgetError, WidgetLoading } from "../states"
import type { RecentNoteRow } from "./rows"
import { useRecentNotes } from "./useRecentNotes"

const glyph = (row: RecentNoteRow, size: number): ReactNode =>
  row.emoji ?? <AppIcon name={row.isDatabase ? "notes/database" : "notes/page"} size={size} strokeWidth={1.6} />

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
          <ItemCard key={row.noteId} glyph={glyph(row, 20)} title={row.title} context={row.context} meta={row.date} href={`#/notes/${row.noteId}`} />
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
              glyph={glyph(row, 16)}
              title={row.title}
              context={row.context}
              meta={renderColumns >= 2 && tall ? row.meta : row.date}
              href={`#/notes/${row.noteId}`}
            />
          ))}
        </div>
      )}
    </Body>
  )
}
