// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode, type ReactNode } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { NoteDto, NoteSummaryDto } from "@/api/types"

const api = vi.hoisted(() => ({ apiFetch: vi.fn(), apiSend: vi.fn() }))
vi.mock("@/api/client", async (importOriginal) => ({ ...(await importOriginal<object>()), ...api }))

const { noteKey, noteListKey, useEditNoteTags, useNoteQuery, useNotesQuery, useRenameNoteTag, useUpdateNoteMetadata } = await import("./api")

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const summary = (patch: Partial<NoteSummaryDto> = {}): NoteSummaryDto => ({
  id: "n1", sid: "s1", ver: 4, title: "Old", folderId: null, parentNoteId: null, order: 1, isFavorite: false,
  createdAt: "c", modifiedAt: "m1", emoji: null, cover: null, coverCrop: null, tags: [], ...patch,
})

let calls: string[]

function setup(serverNote: NoteSummaryDto) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const body: NoteDto = { ...summary({ ver: 7 }), content: "", blocks: [{ id: "b" }] }
  client.setQueryData(noteListKey, [summary()])
  client.setQueryData(noteKey("n1"), body)
  calls = []
  api.apiSend.mockResolvedValue(undefined)
  api.apiFetch.mockImplementation((path: string) => {
    calls.push(path)
    if (path === "/notes") return Promise.resolve([serverNote])
    return Promise.resolve([])
  })
  return client
}

async function run(
  client: QueryClient,
  use: () => (args: never) => Promise<unknown>,
  args: unknown,
  { watchList = true, open = false } = {},
) {
  let mutate: (args: never) => Promise<unknown>
  function Probe(): ReactNode {
    // The sidebar watches the list so that a refresh refetches it.
    useNotesQuery(watchList)
    useNoteQuery(open ? "n1" : undefined)
    mutate = use()
    return null
  }
  const root = createRoot(document.createElement("div"))
  act(() => root.render(<StrictMode><QueryClientProvider client={client}><Probe /></QueryClientProvider></StrictMode>))
  await act(async () => {
    await mutate(args as never)
  })
  act(() => root.unmount())
}

afterEach(() => vi.clearAllMocks())

describe("note metadata writes", () => {
  it("rename refreshes the lists and the open header without fetching the body", async () => {
    const client = setup(summary({ title: "New", modifiedAt: "m2" }))
    const write = { id: "n1", title: "New", folderId: null, parentNoteId: null, order: 1, isFavorite: false, emoji: null, cover: null, coverCrop: null }

    await run(client, () => { const m = useUpdateNoteMetadata(); return m.mutateAsync as never }, write)

    expect(calls).toContain("/notes")
    expect(calls).not.toContain("/notes/n1")
    expect(client.getQueryData<NoteDto>(noteKey("n1"))).toMatchObject({ title: "New", modifiedAt: "m2", ver: 7, blocks: [{ id: "b" }] })
  })

  it("a move still refreshes the whole notes tree, the body included", async () => {
    const client = setup(summary({ folderId: "f1" }))
    const write = { id: "n1", title: "Old", folderId: "f1", parentNoteId: null, order: 1, isFavorite: false, emoji: null, cover: null, coverCrop: null }

    await run(client, () => { const m = useUpdateNoteMetadata(); return m.mutateAsync as never }, write)

    expect(client.getQueryState(noteKey("n1"))?.isInvalidated).toBe(true)
  })

  it("tag edits update the open tags without fetching the body", async () => {
    const client = setup(summary({ tags: ["a"], modifiedAt: "m2" }))

    await run(client, () => { const m = useEditNoteTags(); return m.mutateAsync as never }, { id: "n1", add: ["a"] })

    expect(calls).not.toContain("/notes/n1")
    expect(client.getQueryData<NoteDto>(noteKey("n1"))?.tags).toEqual(["a"])
  })

  it("a tag rename updates the open tags without fetching the body", async () => {
    const client = setup(summary({ tags: ["b"], modifiedAt: "m2" }))

    await run(client, () => { const m = useRenameNoteTag(); return m.mutateAsync as never }, { id: "n1", from: "a", to: "b" })

    expect(calls).not.toContain("/notes/n1")
    expect(client.getQueryData<NoteDto>(noteKey("n1"))?.tags).toEqual(["b"])
  })

  it("with nothing watching the list, the body is left for a fresh read rather than patched from old rows", async () => {
    const client = setup(summary({ title: "New" }))
    const write = { id: "n1", title: "New", folderId: null, parentNoteId: null, order: 1, isFavorite: false, emoji: null, cover: null, coverCrop: null }

    await run(client, () => { const m = useUpdateNoteMetadata(); return m.mutateAsync as never }, write, { watchList: false })

    expect(client.getQueryData<NoteDto>(noteKey("n1"))?.title).toBe("Old")
    expect(client.getQueryState(noteKey("n1"))?.isInvalidated).toBe(true)
  })

  it("rename, star and tag with the note open read the list once each and never the body", async () => {
    const write = (patch: object) => ({ id: "n1", title: "Old", folderId: null, parentNoteId: null, order: 1, isFavorite: false, emoji: null, cover: null, coverCrop: null, ...patch })
    const writes: Array<[() => (args: never) => Promise<unknown>, unknown]> = [
      [() => { const m = useUpdateNoteMetadata(); return m.mutateAsync as never }, write({ title: "New" })],
      [() => { const m = useUpdateNoteMetadata(); return m.mutateAsync as never }, write({ isFavorite: true })],
      [() => { const m = useEditNoteTags(); return m.mutateAsync as never }, { id: "n1", add: ["a"] }],
    ]
    for (const [use, args] of writes) {
      const client = setup(summary({ title: "New", isFavorite: true, tags: ["a"] }))
      // The open page's body read is already cached and fresh.
      await run(client, use, args, { open: true })

      expect(calls.filter((call) => call === "/notes")).toHaveLength(1)
      expect(calls).not.toContain("/notes/n1")
    }
  })
})

