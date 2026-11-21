import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react"

import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { Skeleton } from "@/components/ui/skeleton"
import { useT } from "@/i18n/useT"
import { parseBlocks } from "@/notes/model/wire"
import { ReadOnlyEditor } from "@/notes/page/ReadOnlyEditor"
import { buildNoteReadState } from "@/notes/read/build-state"

import { installPeekLinkGuard } from "../read-only-links"
import { closePeekForItem } from "../store"
import { openFullFromPeek } from "../usePeekSubject"
import { watchNoteVersion } from "./keep-fresh"
import { usePeekNoteQuery } from "./note-query"
import { peekNoteServices } from "./note-services"

/** Past this many top-level blocks the peek shows a notice and offers the full page. */
export const PEEK_MAX_BLOCKS = 2000

/** The page icon and title from the library list, which a rename updates before the note's version moves. */
export interface PeekPageHead {
  readonly title: string
  readonly emoji: string | null
}

/** A note in the peek, read only. It never creates an authority, session or autosave. */
export function NotePeek({ noteId, refresh, head }: { noteId: string; refresh: number; head?: PeekPageHead }) {
  const t = useT()
  const nt = (key: string) => t("Notes", key)
  const query = usePeekNoteQuery(noteId, refresh)
  const note = query.data
  const root = useRef<HTMLDivElement | null>(null)

  // Attached as the element arrives: the document only renders once the note has loaded.
  const guarded = useRef<(() => void) | null>(null)
  const attachGuard = useCallback((element: HTMLDivElement | null) => {
    root.current = element
    guarded.current?.()
    guarded.current = element ? installPeekLinkGuard(element) : null
  }, [])
  useEffect(() => () => guarded.current?.(), [])

  // Only a 404 counts as gone: a read that failed for any other reason keeps its retry
  // rather than treating a dropped connection as a deletion.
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

  // Parsed again only when the note or its version changes.
  const loaded = useMemo(() => {
    const current = latest.current
    if (!current) return null
    const blocks = parseBlocks(current.blocks ?? [])
    const legacyOnly = blocks.length === 0 && current.content.trim().length > 0
    return {
      count: blocks.length,
      legacyOnly,
      read: legacyOnly || blocks.length > PEEK_MAX_BLOCKS ? null : buildNoteReadState(blocks),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note?.id, note?.ver])

  if (query.isPending) {
    return (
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

  if (loaded.count > PEEK_MAX_BLOCKS) {
    return (
      <EmptyState
        className="mt-10"
        icon="common/file-text"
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

  // Written before the block editor existed: plain content and no blocks, shown as the
  // text it is rather than as an empty document.
  if (loaded.legacyOnly) {
    return (
      <div className="peek-doc" ref={attachGuard}>
        <PageHead emoji={head ? head.emoji : note.emoji} title={head ? head.title : note.title} fallback={nt("Untitled")} />
        <p className="text-body-medium whitespace-pre-wrap text-text-primary">{note.content}</p>
      </div>
    )
  }

  // The schema cannot represent this note. Held intact and named as such, the way the
  // editor holds it, rather than degraded into something that reads as empty.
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

  return (
    <div className="peek-doc" ref={attachGuard}>
      <PageHead emoji={head ? head.emoji : note.emoji} title={head ? head.title : note.title} fallback={nt("Untitled")} />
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
