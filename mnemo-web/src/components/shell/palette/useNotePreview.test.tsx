// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { apiFetch } from "@/api/client"
import { noteKey } from "@/notes/api"

import { NOTE_DEBOUNCE_MS, useNotePreview, type NotePreview } from "./useNotePreview"

vi.mock("@/api/client", async (original) => ({ ...(await original<object>()), apiFetch: vi.fn() }))

const fetchNote = vi.mocked(apiFetch)

let root: Root
let seen: NotePreview

function Probe({ id }: { id: string | null }) {
  seen = useNotePreview(id)
  return null
}

function show(id: string | null): void {
  act(() =>
    root.render(
      <QueryClientProvider client={shared}>
        <Probe id={id} />
      </QueryClientProvider>,
    ),
  )
}

let shared: QueryClient

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  fetchNote.mockReset()
  fetchNote.mockImplementation(async (path: string) => ({ blocks: [{ id: path, type: "Paragraph", spans: [{ kind: "text", text: path }], children: null }] }) as never)
  shared = new QueryClient()
  root = createRoot(document.createElement("div"))
})

afterEach(() => {
  act(() => root.unmount())
  vi.useRealTimers()
})

describe("useNotePreview", () => {
  it("fetches once after arrowing across five notes", async () => {
    for (const id of ["n1", "n2", "n3", "n4", "n5"]) {
      show(id)
      await advance(20)
    }
    expect(fetchNote).not.toHaveBeenCalled()
    await advance(NOTE_DEBOUNCE_MS)

    expect(fetchNote).toHaveBeenCalledTimes(1)
    expect(fetchNote.mock.calls[0][0]).toBe("/notes/n5")
    await advance(10)
    expect(seen).toEqual({ status: "ready", text: "/notes/n5" })
  })

  it("waits for the delay even for the first note", async () => {
    show("n1")
    await advance(NOTE_DEBOUNCE_MS - 10)
    expect(fetchNote).not.toHaveBeenCalled()
    expect(seen.status).toBe("loading")
  })

  it("reads a cached note without fetching it again", async () => {
    const blocks = [{ id: "b", type: "Paragraph", spans: [{ kind: "text", text: "cached" }], children: null }]
    shared.setQueryData(noteKey("n1"), { blocks }, { updatedAt: Date.now() - 10 * 60_000 })
    show("n1")
    await advance(NOTE_DEBOUNCE_MS + 10)
    expect(fetchNote).not.toHaveBeenCalled()
    expect(seen).toEqual({ status: "ready", text: "cached" })
  })
})
