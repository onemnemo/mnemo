// @vitest-environment jsdom

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { NoteSummaryDto } from "@/api/types"

import { navigate } from "@/app/router"

import { holdNote } from "@/notes/edit/note-places"

import { setPeekStudy } from "./renderers/deck-study"
import { usePeekStore, type PeekItem } from "./store"
import { usePeekSubject } from "./usePeekSubject"

vi.mock("@/app/router", () => ({ navigate: vi.fn() }))

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string) => key,
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const NOTE_LIST_KEY = ["notes", "list"]

function summary(id: string, title: string): NoteSummaryDto {
  return { id, title } as NoteSummaryDto
}

let container: HTMLElement
let root: Root
let fetchSpy: ReturnType<typeof vi.fn>

function Probe({ item }: { item: PeekItem }) {
  const subject = usePeekSubject(item)
  return <div data-testid="probe" onClick={subject.openFull} data-title={subject.title} data-head={JSON.stringify(subject.head ?? null)} />
}

async function render(client: QueryClient, item: PeekItem): Promise<void> {
  await act(async () => {
    root.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <Probe item={item} />
        </QueryClientProvider>
      </StrictMode>,
    )
  })
}

function title(): string | null {
  return container.querySelector('[data-testid="probe"]')?.getAttribute("data-title") ?? null
}

beforeEach(() => {
  fetchSpy = vi.fn(() => new Promise(() => undefined))
  vi.stubGlobal("fetch", fetchSpy)
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

describe("usePeekSubject and the library list", () => {
  it("hands the page head from the list, so a rename or an icon change shows", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(NOTE_LIST_KEY, [{ id: "n1", title: " Renamed ", emoji: "\u{1F319}" }])

    await render(client, { kind: "note", id: "n1" })

    const head = container.querySelector('[data-testid="probe"]')?.getAttribute("data-head")
    expect(JSON.parse(head ?? "null")).toEqual({ title: "Renamed", emoji: "\u{1F319}" })
  })

  it("reads a warm list without fetching it again", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(NOTE_LIST_KEY, [summary("n1", "Mitochondria")])

    await render(client, { kind: "note", id: "n1" })

    expect(title()).toBe("Mitochondria")
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("asks once when nothing is cached", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    await render(client, { kind: "note", id: "n1" })

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(String(fetchSpy.mock.calls[0][0])).toContain("/notes")
  })

  it("asks the list once about a note it does not hold before calling it gone", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(NOTE_LIST_KEY, [summary("n1", "Mitochondria")])
    const closePeek = vi.fn()
    usePeekStore.setState({ closePeek })
    fetchSpy.mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify([summary("n1", "Mitochondria"), summary("n2", "Ribosome")]), {
        headers: { "Content-Type": "application/json" },
      })),
    )

    await render(client, { kind: "note", id: "n2" })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(title()).toBe("Ribosome")
    expect(closePeek).not.toHaveBeenCalled()
  })

  it("closes on a note the refreshed list still does not hold", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(NOTE_LIST_KEY, [summary("n1", "Mitochondria")])
    const closePeek = vi.fn()
    usePeekStore.setState({ closePeek, item: { kind: "note", id: "gone" }, back: [] })
    fetchSpy.mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify([summary("n1", "Mitochondria")]), {
        headers: { "Content-Type": "application/json" },
      })),
    )

    await render(client, { kind: "note", id: "gone" })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(closePeek).toHaveBeenCalledTimes(1)
  })

  it("closes at once on a list refreshed since it opened", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(NOTE_LIST_KEY, [summary("n1", "Mitochondria")])
    const closePeek = vi.fn()
    usePeekStore.setState({ closePeek, item: { kind: "note", id: "n1" }, back: [] })
    fetchSpy.mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify([]), { headers: { "Content-Type": "application/json" } })),
    )

    await render(client, { kind: "note", id: "n1" })
    expect(fetchSpy).not.toHaveBeenCalled()

    await act(async () => {
      await client.invalidateQueries({ queryKey: ["notes"] })
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(closePeek).toHaveBeenCalledTimes(1)
  })

  it("stays open on a note that leaves the list while it is edited in the peek", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(NOTE_LIST_KEY, [summary("n1", "Mitochondria")])
    const closePeek = vi.fn()
    usePeekStore.setState({ closePeek, item: { kind: "note", id: "n1" }, back: [] })
    fetchSpy.mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify([]), { headers: { "Content-Type": "application/json" } })),
    )
    const release = holdNote("peek", "n1")
    await render(client, { kind: "note", id: "n1" })

    await act(async () => {
      await client.invalidateQueries({ queryKey: ["notes"] })
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    expect(title()).toBe("Mitochondria")
    expect(closePeek).not.toHaveBeenCalled()

    await act(async () => release())
    expect(closePeek).toHaveBeenCalledTimes(1)
  })

  it("follows a rename the list receives", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(NOTE_LIST_KEY, [summary("n1", "Mitochondria")])
    await render(client, { kind: "note", id: "n1" })

    await act(async () => {
      client.setQueryData(NOTE_LIST_KEY, [summary("n1", "The mitochondrion")])
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    expect(title()).toBe("The mitochondrion")
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("titles a map from the map the renderer reads", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(["mindmap", "map", "m1"], { id: "m1", title: "Memory" })
    await render(client, { kind: "map", id: "m1" })
    expect(title()).toBe("Memory")
  })
})

describe("usePeekSubject for a deck", () => {
  it("names the peek after the deck and does not read the notes list", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(["flashcards", "deck", "d1", "summary"], { id: "d1", name: "Organic Macromolecules" })

    await render(client, { kind: "deck", id: "d1" })

    expect(title()).toBe("Organic Macromolecules")
    expect(fetchSpy.mock.calls.some((call) => String(call[0]).includes("/notes"))).toBe(false)
  })

  it("opens the deck page in full, and the session once one is running in the peek", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    await render(client, { kind: "deck", id: "d1" })
    const probe = container.querySelector('[data-testid="probe"]') as HTMLElement

    act(() => probe.click())
    expect(vi.mocked(navigate)).toHaveBeenLastCalledWith("flashcard-deck", "d1")

    await act(async () => setPeekStudy("d1"))
    act(() => probe.click())
    expect(vi.mocked(navigate)).toHaveBeenLastCalledWith("flashcard-session", "d1", "review", "due")
    setPeekStudy(null)
  })
})
