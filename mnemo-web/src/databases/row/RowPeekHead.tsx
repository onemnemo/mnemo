/** The top of a database row in the side peek: its icon, its title and its values, all editable but the icon. */

import { useRef } from "react"

import { useT } from "@/i18n/useT"
import { NoteTitle } from "@/notes/workspace/NoteTitle"

import { useRowTitle } from "../use-row-title"
import { RowProperties } from "./RowProperties"
import { useRow } from "./use-row"

export function RowPeekHead({ databaseId, noteId, title, emoji }: { databaseId: string; noteId: string; title: string; emoji: string | null }) {
  const t = useT()
  const row = useRow(databaseId, noteId)
  const rename = useRowTitle(databaseId)
  const element = useRef<HTMLHeadingElement>(null)
  const held = row.status === "ready" && row.row.held
  const shown = row.status === "ready" ? row.row.title : title
  const icon = row.status === "ready" ? row.row.emoji : emoji

  return (
    <div className="peek-rowhead">
      {icon ? <div className="peek-pagehead-icon">{icon}</div> : null}
      {held ? (
        <h1 className="peek-pagehead-title">{shown.trim() || t("Notes", "Untitled")}</h1>
      ) : (
        <NoteTitle
          title={shown}
          placeholder={t("Notes", "Untitled")}
          elementRef={element}
          onCommit={(next) => rename(noteId, shown, next)}
          // Return focus to the peek. The next row is then one key press away.
          onEnter={() => element.current?.closest<HTMLElement>("[data-peek]")?.focus({ preventScroll: true })}
          className="mt-3 text-[26px] leading-[1.2] tracking-[-0.015em] [overflow-wrap:anywhere]"
        />
      )}
      <div className="mt-3">
        <RowProperties databaseId={databaseId} noteId={noteId} editable />
      </div>
    </div>
  )
}
