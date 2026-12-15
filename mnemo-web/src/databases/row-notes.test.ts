// @vitest-environment jsdom

import { QueryClient } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { NoteDto, NoteSummaryDto } from "@/api/types"
import { libraryItemsKey } from "@/library/keys"
import type { LibraryItem } from "@/library/types"
import { noteKey, noteListKey } from "@/notes/api"

import { followRowNotes, supersedeRowNote } from "./row-notes"

const note = (id: string, title: string): NoteDto => ({
  id, sid: id, ver: 1, title, folderId: null, parentNoteId: "host", order: 0, isFavorite: false, createdAt: "", modifiedAt: "",
  emoji: null, cover: null, coverCrop: null, tags: [], databaseId: "db", content: "body", blocks: [],
})

let client: QueryClient
let answers: Map<string, (response: Response) => void>
let fetchMock: ReturnType<typeof vi.fn>

const answer = async (id: string, body: unknown, status = 200) => {
  await vi.waitFor(() => expect(answers.has(id)).toBe(true))
  answers.get(id)!(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }))
  await new Promise((resolve) => setTimeout(resolve, 0))
}
const listed = () => client.getQueryData<NoteSummaryDto[]>(noteListKey)?.map((entry) => `${entry.id}:${entry.title}`)
const items = () => client.getQueryData<LibraryItem[]>(libraryItemsKey)?.map((entry) => `${entry.kind}:${entry.id}:${entry.title}:${entry.databaseId ?? ""}`)

beforeEach(() => {
  client = new QueryClient()
  client.setQueryData(noteListKey, [note("a", "Old")], { updatedAt: 5 })
  client.setQueryData<LibraryItem[]>(libraryItemsKey, [{ id: "a", kind: "deck", title: "Deck", folderId: null, order: 0, parentNoteId: null }])
  answers = new Map()
  fetchMock = vi.fn((url: string) => new Promise((resolve) => answers.set(String(url).split("/").at(-1)!, resolve)))
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  client.clear()
  vi.unstubAllGlobals()
})

describe("followRowNotes", () => {
  it("puts a new row into the cached lists and reads nothing else", async () => {
    followRowNotes(client, ["n"])
    await answer("n", note("n", ""))
    expect(listed()).toEqual(["a:Old", "n:"])
    expect(items()).toEqual(["deck:a:Deck:", "note:n::db"])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(client.getQueryState(noteListKey)?.dataUpdatedAt).toBe(5)
    expect(client.getQueryData<object[]>(noteListKey)![1]).not.toHaveProperty("content")
  })

  it("renames a listed note and an open page without reading its body again", async () => {
    client.setQueryData(noteKey("a"), { ...note("a", "Old"), content: "open" })
    followRowNotes(client, ["a"])
    await answer("a", note("a", "New"))
    expect(listed()).toEqual(["a:New"])
    expect(client.getQueryData<NoteDto>(noteKey("a"))).toMatchObject({ title: "New", content: "open" })
  })

  it("leaves a stale list stale", async () => {
    void client.invalidateQueries({ queryKey: noteListKey })
    followRowNotes(client, ["n"])
    await answer("n", note("n", ""))
    expect(client.getQueryState(noteListKey)?.isInvalidated).toBe(true)
    expect(items()).toHaveLength(2)
  })

  it("drops an answer read before a newer write", async () => {
    followRowNotes(client, ["a"])
    supersedeRowNote("a")
    await answer("a", note("a", "Between"))
    expect(listed()).toEqual(["a:Old"])
  })

  it("falls back to the whole lists when the read fails or many rows changed", async () => {
    followRowNotes(client, ["n"])
    await answer("n", {}, 500)
    expect(client.getQueryState(noteListKey)?.isInvalidated).toBe(true)
    expect(client.getQueryState(libraryItemsKey)?.isInvalidated).toBe(true)

    fetchMock.mockClear()
    followRowNotes(client, Array.from({ length: 20 }, (_, i) => `n${String(i)}`))
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
