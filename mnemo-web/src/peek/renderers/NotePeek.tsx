import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { FOCUS } from "@/components/ui/interaction"
import { Skeleton } from "@/components/ui/skeleton"
import { RowPeekHead } from "@/databases/row/RowPeekHead"
import { useRow } from "@/databases/row/use-row"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { useNoteHeld } from "@/notes/edit/note-places"
import type { Block } from "@/notes/model/types"
import { parseBlocks } from "@/notes/model/wire"
import { ReadOnlyEditor } from "@/notes/page/ReadOnlyEditor"
import { buildNoteReadState } from "@/notes/read/build-state"

import { installPeekLinkGuard } from "../read-only-links"
import { closePeekForItem } from "../store"
import { openFullFromPeek } from "../usePeekSubject"
import { watchNoteVersion } from "./keep-fresh"
import { usePeekNoteQuery } from "./note-query"
import { peekNoteServices } from "./note-services"
import { RowPageEditor } from "./RowPageEditor"

export const PEEK_MAX_BLOCKS = 2000

// A rename updates the library list before the note version moves.
export interface PeekPageHead {
  readonly title: string
  readonly emoji: string | null
}

/** How long a row's page waits to load after a step. Stepping quickly through rows loads only the last one. */
const STEP_SETTLE_MS = 120

export function NotePeek({
  noteId,
  refresh,
  head,
  databaseId,
  stepped = false,
}: {
  noteId: string
  refresh: number
  head?: PeekPageHead
  databaseId?: string
  stepped?: boolean
}) {
  const [settled, setSettled] = useState(!stepped)
  useEffect(() => {
    if (settled) return
    const timer = setTimeout(() => setSettled(true), STEP_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [settled])

  return (
    <>
      {databaseId ? <RowPeekHead databaseId={databaseId} noteId={noteId} title={head?.title ?? ""} emoji={head?.emoji ?? null} /> : null}
      {settled && databaseId !== undefined ? <RowBody databaseId={databaseId} noteId={noteId} refresh={refresh} head={head} /> : null}
      {settled && databaseId === undefined ? <NoteBody noteId={noteId} refresh={refresh} head={head} isRow={false} /> : null}
    </>
  )
}

// Editable unless its page is open behind the peek, or it is in the trash.
function RowBody({ databaseId, noteId, refresh, head }: { databaseId: string; noteId: string; refresh: number; head?: PeekPageHead }) {
  const onPage = useNoteHeld("page", noteId)
  const editing = useNoteHeld("peek", noteId)
  const row = useRow(databaseId, noteId)
  const readOnly = <NoteBody noteId={noteId} refresh={refresh} head={head} isRow />
  if (onPage) return readOnly
  // An open editor stays when its row is trashed elsewhere because it can hold text that is not saved yet.
  if (!editing) {
    if (row.status === "loading") return null
    if (row.status !== "ready" || row.row.held) return readOnly
  }
  return <RowPageEditor noteId={noteId} maxBlocks={PEEK_MAX_BLOCKS} readOnly={readOnly} />
}

// Read only. It never starts an authority or autosave. A row has its title and values above it.
function NoteBody({ noteId, refresh, head, isRow }: { noteId: string; refresh: number; head?: PeekPageHead; isRow: boolean }) {
  const t = useT()
  const nt = (key: string) => t("Notes", key)
  const query = usePeekNoteQuery(noteId, refresh)
  const note = query.data
  const root = useRef<HTMLDivElement | null>(null)

  // Attached when the element arrives because the document renders after the note loads.
  const guarded = useRef<(() => void) | null>(null)
  const attachGuard = useCallback((element: HTMLDivElement | null) => {
    root.current = element
    guarded.current?.()
    guarded.current = element ? installPeekLinkGuard(element) : null
  }, [])
  useEffect(() => () => guarded.current?.(), [])

  // Only a 404 counts as gone so a dropped connection is never treated as a deletion.
  const gone = query.error?.status === 404
  useEffect(() => {
    if (gone) closePeekForItem("note", noteId)
  }, [gone, noteId])

  const latest = useRef(note)
  latest.current = note

  const client = useQueryClient()
  const keptTop = useRef<{ top: number; from: number | undefined } | null>(null)
  const { refetch } = query
  useEffect(
    () =>
      watchNoteVersion(
        client,
        noteId,
        () => latest.current?.ver,
        () => {
          const from = latest.current?.ver
          keptTop.current = { top: scrollerOf(root.current)?.scrollTop ?? 0, from }
          void refetch().then((result) => {
            if (result.isError || result.data?.ver === from) keptTop.current = null
          })
        },
      ),
    [client, noteId, refetch],
  )

  const ver = note?.ver
  useLayoutEffect(() => {
    const kept = keptTop.current
    if (kept === null || kept.from === ver) return
    keptTop.current = null
    const top = kept.top
    let frames = 0
    let frame = requestAnimationFrame(function restore() {
      const scroller = scrollerOf(root.current)
      if (scroller) scroller.scrollTop = top
      if (scroller && Math.abs(scroller.scrollTop - top) > 1 && frames++ < 30) frame = requestAnimationFrame(restore)
    })
    return () => cancelAnimationFrame(frame)
  }, [ver])

  const loaded = useMemo(() => {
    const current = latest.current
    if (!current) return null
    const blocks = parseBlocks(current.blocks ?? [])
    const legacyOnly = blocks.length === 0 && current.content.trim().length > 0
    return {
      count: blocks.length,
      empty: !legacyOnly && blocks.every(isEmptyText),
      legacyOnly,
      read: legacyOnly || blocks.length > PEEK_MAX_BLOCKS ? null : buildNoteReadState(blocks),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note?.id, note?.ver])

  if (query.isPending) {
    // The title and the values are already shown. A short wait for the rest shows nothing.
    return isRow ? null : (
      <div className="peek-doc">
        <Skeleton className="h-7 w-1/2" />
        <Skeleton className="mt-4 h-4 w-full" />
        <Skeleton className="mt-2 h-4 w-11/12" />
        <Skeleton className="mt-2 h-4 w-4/5" />
      </div>
    )
  }

  if (!note || !loaded) {
    return (
      <EmptyState
        className="mt-10"
        icon="common/triangle-alert"
        title={nt("LoadFailedTitle")}
        description={nt("LoadFailedDescription")}
        action={
          <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
            {nt("Retry")}
          </Button>
        }
      />
    )
  }

  const pageHead = isRow ? null : <PageHead emoji={head ? head.emoji : note.emoji} title={head ? head.title : note.title} fallback={nt("Untitled")} />

  if (loaded.count > PEEK_MAX_BLOCKS) {
    return (
      <EmptyState
        className="mt-10"
        icon="notes/page"
        title={t("App", "PeekTooLongTitle")}
        description={t("App", "PeekTooLongDescription")}
        action={
          <Button size="sm" variant="outline" onClick={() => openFullFromPeek("notes", noteId)}>
            {t("App", "PeekOpenFull")}
          </Button>
        }
      />
    )
  }

  // Written before the block editor existed so it is shown as plain text.
  if (loaded.legacyOnly) {
    return (
      <div className="peek-doc" ref={attachGuard}>
        {pageHead}
        <p className="text-body-medium whitespace-pre-wrap text-ink">{note.content}</p>
      </div>
    )
  }

  // The schema cannot represent this note so it is named rather than shown as empty.
  if (!loaded.read?.ok) {
    return (
      <EmptyState
        className="mt-10"
        icon="common/square-rounded-x"
        title={nt("QuarantineTitle")}
        description={nt("QuarantineDescription")}
      />
    )
  }

  if (isRow && loaded.empty) {
    return (
      <div className="peek-rowempty">
        <button
          type="button"
          onClick={() => openFullFromPeek("notes", noteId)}
          className={cn("-mx-2 rounded-md px-2 py-1.5 text-left text-[14px] text-ink-3 transition-colors duration-[var(--duration-fast)] hover:bg-frame-hover hover:text-ink", FOCUS)}
        >
          {t("NotesEditor", "DatabaseRowEmptyPeek")}
        </button>
      </div>
    )
  }

  return (
    <div className="peek-doc" ref={attachGuard}>
      {pageHead}
      <ReadOnlyEditor
        followState
        noteId={noteId}
        state={loaded.read.state}
        registry={loaded.read.registry}
        services={peekNoteServices}
      />
    </div>
  )
}

const isEmptyText = (block: Block): boolean =>
  block.type === "Text" && (block.children?.length ?? 0) === 0 && block.spans.every((span) => span.kind === "text" && span.text === "")

function scrollerOf(node: HTMLElement | null): HTMLElement | null {
  return node?.closest<HTMLElement>("[data-peek-scroll]") ?? null
}

function PageHead({ emoji, title, fallback }: { emoji: string | null; title: string; fallback: string }) {
  return (
    <div className="peek-pagehead">
      {emoji ? <div className="peek-pagehead-icon">{emoji}</div> : null}
      <h1 className="peek-pagehead-title">{title.trim() || fallback}</h1>
    </div>
  )
}
