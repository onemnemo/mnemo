// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { GlobalSearchResponseDto } from "@/api/types"

import { searchHost } from "./host"
import { HOST_DEBOUNCE_MS, useHostSearch, type HostSearch } from "./useHostSearch"

vi.mock("./host", () => ({ searchHost: vi.fn() }))

const search = vi.mocked(searchHost)

function answerWith(title: string): GlobalSearchResponseDto {
  return {
    bestMatches: [],
    groups: [
      {
        groupKey: "notes",
        groupDisplayName: "Notes",
        groupOrder: 1,
        resultType: "note",
        totalMatched: 1,
        hasMore: false,
        items: [
          {
            id: title,
            type: "note",
            providerId: "notes",
            title,
            subtitle: null,
            preview: null,
            groupName: "Notes",
            groupId: null,
            score: 1,
            href: null,
            flashcard: null,
            folderId: null,
            deckId: null,
            modifiedAt: null,
          },
        ],
      },
    ],
  }
}

function deferred() {
  let resolve!: (value: GlobalSearchResponseDto) => void
  const promise = new Promise<GlobalSearchResponseDto>((r) => (resolve = r))
  return { promise, resolve }
}

let root: Root
let seen: HostSearch

function Probe({ query }: { query: string }) {
  seen = useHostSearch(query)
  return null
}

function show(query: string): void {
  act(() => root.render(<Probe query={query} />))
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  search.mockReset()
  root = createRoot(document.createElement("div"))
})

afterEach(() => {
  act(() => root.unmount())
  vi.useRealTimers()
})

describe("useHostSearch", () => {
  it("does not ask for fewer than two characters", async () => {
    show("a")
    await advance(HOST_DEBOUNCE_MS * 2)
    expect(search).not.toHaveBeenCalled()
    expect(seen.pending).toBe(false)
  })

  it("waits for typing to pause, then asks once", async () => {
    search.mockResolvedValue(answerWith("Cells"))
    show("ce")
    await advance(HOST_DEBOUNCE_MS - 10)
    show("cel")
    await advance(HOST_DEBOUNCE_MS - 10)
    expect(search).not.toHaveBeenCalled()
    expect(seen.pending).toBe(true)
    await advance(20)

    expect(search).toHaveBeenCalledTimes(1)
    expect(search.mock.calls[0][0]).toBe("cel")
    expect(seen.answer?.hits.map((hit) => hit.id)).toEqual(["note:Cells"])
    expect(seen.pending).toBe(false)
  })

  it("drops a slow answer that arrives after a newer query", async () => {
    const slow = deferred()
    const fast = deferred()
    search.mockReturnValueOnce(slow.promise).mockReturnValueOnce(fast.promise)
    show("ce")
    await advance(HOST_DEBOUNCE_MS)
    show("cell")
    await advance(HOST_DEBOUNCE_MS)

    await act(async () => fast.resolve(answerWith("Fast")))
    await act(async () => slow.resolve(answerWith("Slow")))

    expect(seen.answer?.query).toBe("cell")
    expect(seen.answer?.hits.map((hit) => hit.id)).toEqual(["note:Fast"])
  })

  it("aborts the request a newer query replaces", async () => {
    search.mockReturnValue(new Promise(() => undefined))
    show("ce")
    await advance(HOST_DEBOUNCE_MS)
    const first = search.mock.calls[0][1]
    show("cell")
    expect(first?.aborted).toBe(true)
  })

  it("keeps the previous answer on screen while the next one is pending", async () => {
    search.mockResolvedValueOnce(answerWith("Cells")).mockReturnValueOnce(new Promise(() => undefined))
    show("ce")
    await advance(HOST_DEBOUNCE_MS)
    show("cel")
    await advance(HOST_DEBOUNCE_MS)
    expect(seen.pending).toBe(true)
    expect(seen.answer?.hits.map((hit) => hit.id)).toEqual(["note:Cells"])
  })

  it("has no answer, and is not waiting, when the Host fails", async () => {
    search.mockRejectedValue(new Error("down"))
    show("cell")
    await advance(HOST_DEBOUNCE_MS)
    expect(seen.answer).toBeNull()
    expect(seen.pending).toBe(false)
  })
})
