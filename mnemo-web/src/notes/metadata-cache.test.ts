import { QueryClient, onlineManager } from "@tanstack/react-query"
import { describe, expect, it } from "vitest"

import type { NoteDto, NoteSummaryDto } from "@/api/types"

import { movesNote, syncNoteEmptiness, syncNoteMetadata } from "./metadata-cache"

const summary = (patch: Partial<NoteSummaryDto> = {}): NoteSummaryDto => ({
  id: "n1",
  sid: "s1",
  ver: 4,
  title: "Title",
  folderId: null,
  parentNoteId: null,
  order: 2,
  isFavorite: false,
  createdAt: "2026-01-01T00:00:00Z",
  modifiedAt: "2026-01-02T00:00:00Z",
  emoji: null,
  cover: null,
  coverCrop: null,
  tags: [],
  ...patch,
})

const write = (patch: Record<string, unknown> = {}) => ({
  title: "Title",
  folderId: null,
  parentNoteId: null,
  order: 2,
  isFavorite: false,
  emoji: null,
  cover: null,
  coverCrop: null,
  ...patch,
})

describe("movesNote", () => {
  it("is false for a rename, a star, an icon or a cover", () => {
    const cached = summary()
    expect(movesNote(cached, write({ title: "New", isFavorite: true, emoji: "x" }))).toBe(false)
  })

  it("is true when the folder, the parent or the position changes", () => {
    const cached = summary()
    expect(movesNote(cached, write({ folderId: "f1" }))).toBe(true)
    expect(movesNote(cached, write({ parentNoteId: "p1" }))).toBe(true)
    expect(movesNote(cached, write({ order: 3 }))).toBe(true)
  })

  it("is true when the note is not in the cached list, so nothing is assumed", () => {
    expect(movesNote(undefined, write())).toBe(true)
  })
})

describe("syncNoteEmptiness", () => {
  const listKey = ["notes", "list"] as const
  const text = (value: string) => ({ type: "Text", spans: [{ kind: "text", text: value }] })
  const sync = (isEmpty: boolean, blocks: unknown[]) => {
    const client = new QueryClient()
    client.setQueryData(listKey, [summary({ isEmpty })])
    const changed = syncNoteEmptiness(client, listKey, "n1", blocks)
    return [changed, client.getQueryData<NoteSummaryDto[]>(listKey)![0].isEmpty]
  }

  it("marks a page as written once its blank line holds text, and empty again once cleared", () => {
    expect(sync(true, [text("Hi")])).toEqual([true, false])
    expect(sync(false, [text(" ")])).toEqual([true, true])
  })

  it("leaves the list alone while the answer stays the same", () => {
    expect(sync(false, [text("Hi"), text("")])).toEqual([false, false])
    expect(sync(true, [text("")])).toEqual([false, true])
  })

  it("counts a block without text as content", () => {
    expect(sync(true, [{ type: "Divider", spans: [] }])).toEqual([true, false])
    expect(sync(true, [{ type: "Text", spans: [{ kind: "equation", latex: "x" }] }])).toEqual([true, false])
  })
})

describe("syncNoteMetadata", () => {
  const listKey = ["notes", "list"] as const
  const noteKey = ["notes", "note", "n1"] as const

  function client(list: NoteSummaryDto[] | undefined, open: NoteDto | undefined): QueryClient {
    const queries = new QueryClient()
    if (list) queries.setQueryData(listKey, list)
    if (open) queries.setQueryData(noteKey, open)
    return queries
  }

  const open = (): NoteDto => ({ ...summary({ ver: 9 }), content: "plain", blocks: [{ id: "b" }] })

  it("copies the metadata and keeps the body, version and ids", () => {
    const queries = client([summary({ title: "Renamed", tags: ["a"], isFavorite: true, ver: 4 })], open())

    expect(syncNoteMetadata(queries, listKey, noteKey, "n1")).toBe(true)

    expect(queries.getQueryData<NoteDto>(noteKey)).toMatchObject({
      title: "Renamed",
      tags: ["a"],
      isFavorite: true,
      ver: 9,
      sid: "s1",
      content: "plain",
      blocks: [{ id: "b" }],
    })
  })

  it("reports failure when the list is still marked stale, as when nothing watches it", () => {
    const queries = client([summary({ title: "Old rows" })], open())
    void queries.invalidateQueries({ queryKey: listKey, refetchType: "none" })

    expect(syncNoteMetadata(queries, listKey, noteKey, "n1")).toBe(false)
    expect(queries.getQueryData<NoteDto>(noteKey)?.title).toBe("Title")
  })

  it("reports failure while a read of the body is in flight, so it is restarted instead", () => {
    const queries = client([summary({ title: "Renamed" })], open())
    void queries.fetchQuery({ queryKey: noteKey, queryFn: () => new Promise<NoteDto>(() => {}), staleTime: 0 })

    expect(syncNoteMetadata(queries, listKey, noteKey, "n1")).toBe(false)
    expect(queries.getQueryData<NoteDto>(noteKey)?.title).toBe("Title")
  })

  it("reports failure while the first read of the body is on its way, so it is read again", () => {
    const queries = client([summary({ title: "Renamed" })], undefined)
    void queries.fetchQuery({ queryKey: noteKey, queryFn: () => new Promise<NoteDto>(() => {}), staleTime: 0 })

    expect(syncNoteMetadata(queries, listKey, noteKey, "n1")).toBe(false)
  })

  it("reports failure while a read of the body is paused, as when the window is offline", () => {
    const queries = client([summary({ title: "Renamed" })], undefined)
    onlineManager.setOnline(false)
    try {
      void queries.fetchQuery({ queryKey: noteKey, queryFn: () => Promise.resolve(open()), staleTime: 0 })
      expect(queries.getQueryState(noteKey)?.fetchStatus).toBe("paused")

      expect(syncNoteMetadata(queries, listKey, noteKey, "n1")).toBe(false)
    } finally {
      onlineManager.setOnline(true)
    }
  })

  it("has nothing to do when the note is not cached", () => {
    expect(syncNoteMetadata(client([summary()], undefined), listKey, noteKey, "n1")).toBe(true)
  })

  it("reports failure when the list does not hold the note or was never read", () => {
    expect(syncNoteMetadata(client([summary({ id: "other" })], open()), listKey, noteKey, "n1")).toBe(false)
    expect(syncNoteMetadata(client(undefined, open()), listKey, noteKey, "n1")).toBe(false)
  })

  it("leaves a body that an earlier write marked stale for a fresh read", () => {
    const queries = client([summary({ title: "Renamed" })], open())
    void queries.invalidateQueries({ queryKey: noteKey, refetchType: "none" })

    expect(syncNoteMetadata(queries, listKey, noteKey, "n1")).toBe(false)
    expect(queries.getQueryState(noteKey)?.isInvalidated).toBe(true)
  })

  it("keeps the body's read time, so the copy does not make it look newly read", () => {
    const queries = client([summary({ title: "Renamed" })], undefined)
    queries.setQueryData(noteKey, open(), { updatedAt: 1000 })

    syncNoteMetadata(queries, listKey, noteKey, "n1")

    expect(queries.getQueryState(noteKey)?.dataUpdatedAt).toBe(1000)
  })
})

