// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { StrictMode, act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { dialog } from "@/stores/dialog"
import { toast } from "@/stores/toast"

import { typeInto } from "@/test/type-into"
import type { TrashEntryDto, TrashPageDto } from "@/trash/types"
import { TrashPage } from "./TrashPage"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const api = vi.hoisted(() => ({ fetch: vi.fn(), expecting: vi.fn() }))

vi.mock("@/api/client", async (original) => ({
  ...(await original<object>()),
  apiFetch: api.fetch,
  apiFetchExpecting: api.expecting,
}))

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string, params?: Record<string, unknown>) =>
    params ? `${key} ${Object.values(params).join(" ")}` : /_(one|other)$/.test(key) ? `${key}.` : key,
}))

const DAY = 24 * 60 * 60 * 1000

function entry(over: Partial<TrashEntryDto> = {}): TrashEntryDto {
  return {
    id: "e1",
    kind: "note",
    itemId: "n1",
    title: "Cell biology",
    origin: "Biology 101",
    containedCount: 0,
    batchId: "b1",
    deletedAt: new Date(Date.now() - 2 * DAY).toISOString(),
    expiresAt: new Date(Date.now() + 6 * DAY + 3600_000).toISOString(),
    sourceAvailable: true,
    ...over,
  }
}

function page(entries: TrashEntryDto[], nextCursor: string | null = null): TrashPageDto {
  return { entries, nextCursor }
}

let root: Root
let host: HTMLDivElement
let listResponse: () => Promise<TrashPageDto>
const answered = new WeakSet<Promise<unknown>>()
const watched = new WeakSet<Promise<unknown>>()

/** True once every request the page made has answered. */
function requestsAnswered(): boolean {
  const requests = api.fetch.mock.results.map((result) => result.value).filter((value) => value instanceof Promise)
  for (const request of requests) {
    if (watched.has(request)) continue
    watched.add(request)
    request.then(
      () => answered.add(request),
      () => answered.add(request),
    )
  }
  return requests.length > 0 && requests.every((request) => answered.has(request))
}

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })
}

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  host = document.createElement("div")
  document.body.appendChild(host)
  root = createRoot(host)
  act(() =>
    root.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <TrashPage />
        </QueryClientProvider>
      </StrictMode>,
    ),
  )
  // Waits for the page's requests instead of a fixed time. A busy machine then does not test the loading state.
  // A request that never answers stops the wait after a few rounds.
  for (let round = 0; round < 20; round++) {
    await flush()
    if (requestsAnswered()) break
  }
  await flush()
}

function button(label: string): HTMLButtonElement {
  const found = [...host.querySelectorAll("button")].find(
    (el) => el.textContent?.trim() === label || el.getAttribute("aria-label") === label,
  )
  if (!found) throw new Error(`no button ${label}`)
  return found
}

async function click(el: HTMLElement) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }))
  })
  await flush()
}

async function type(value: string) {
  const input = host.querySelector("input") as HTMLInputElement
  await act(async () => {
    typeInto(input, value)
    await new Promise((resolve) => setTimeout(resolve, 320))
  })
  await flush()
}

beforeEach(() => {
  api.fetch.mockReset()
  api.expecting.mockReset()
  api.fetch.mockImplementation(answer)
  listResponse = () => Promise.resolve(page([entry()]))
})

function answer(path: string): Promise<unknown> {
  if (path.startsWith("/trash/restore")) {
    return Promise.resolve({
      results: [{ entryId: "e1", kind: "note", itemId: "n1", title: "Cell biology", outcome: "restored", destinationId: null, destinationName: null }],
      restoredCount: 1,
      pendingCount: 0,
    })
  }
  return listResponse()
}

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

describe("TrashPage", () => {
  it("draws a row with its kind, origin, deleted time and expiry in their columns", async () => {
    await mount()

    const row = host.querySelectorAll('[role="row"]')[1] as HTMLElement
    const cells = Array.from(row.querySelectorAll('[role="cell"]'), (c) => c.textContent)
    expect(cells[1]).toContain("Cell biology")
    expect(cells[2]).toBe("Biology 101")
    expect(cells[3]).toMatch(/^[A-Z][a-z]{2} \d{1,2}$/)
    expect(cells[4]).toContain("ExpiresDays")
    expect(host.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe("KindNote")
  })

  it("turns Today into Yesterday on a page left open past midnight", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], now: new Date(2026, 5, 10, 23, 59, 30) })
    try {
      listResponse = () => Promise.resolve(page([entry({ deletedAt: new Date(2026, 5, 10, 20, 0).toISOString() })]))
      await mount()
      const deleted = () => host.querySelectorAll('[role="row"]')[1]?.querySelectorAll('[role="cell"]')[3]?.textContent
      expect(deleted()).toMatch(/^Today \d/)
      act(() => void vi.advanceTimersByTime(60_000))
      expect(deleted()).toBe("Yesterday")
    } finally {
      vi.useRealTimers()
    }
  })

  it("writes Today with the time for something deleted today and Yesterday for the day before", async () => {
    const hour = 3600_000
    listResponse = () =>
      Promise.resolve(
        page([
          entry({ id: "e1", deletedAt: new Date(Date.now() - 1000).toISOString() }),
          entry({ id: "e2", deletedAt: new Date(Date.now() - 30 * hour).toISOString() }),
        ]),
      )
    await mount()

    const rows = [...host.querySelectorAll('[role="row"]')].slice(1)
    const deleted = rows.map((row) => row.querySelectorAll('[role="cell"]')[3]?.textContent ?? "")
    expect(deleted[0]).toMatch(/^Today \d/)
    expect(deleted[1]).toMatch(/^Yesterday$|^[A-Z][a-z]{2} \d{1,2}$/)
  })

  it("writes Today for something deleted in the last minute before midnight", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    try {
      vi.setSystemTime(new Date(2026, 11, 15, 23, 59, 30))
      listResponse = () => Promise.resolve(page([entry({ id: "e1", deletedAt: new Date(Date.now() - 10_000).toISOString() })]))
      await mount()

      const row = [...host.querySelectorAll('[role="row"]')][1]
      expect(row?.querySelectorAll('[role="cell"]')[3]?.textContent).toMatch(/^Today \d/)
    } finally {
      vi.useRealTimers()
    }
  })

  it("gives a row deleted a moment ago its full retention", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    try {
      vi.setSystemTime(new Date(2026, 11, 15, 12, 0, 30))
      const deletedAt = Date.now() - 5_000
      listResponse = () =>
        Promise.resolve(page([entry({ id: "e1", deletedAt: new Date(deletedAt).toISOString(), expiresAt: new Date(deletedAt + 30 * DAY).toISOString() })]))
      await mount()

      const row = [...host.querySelectorAll('[role="row"]')][1]
      expect(row?.querySelectorAll('[role="cell"]')[4]?.textContent).toBe("ExpiresDays 30")
    } finally {
      vi.useRealTimers()
    }
  })

  it("draws the time left in red from three days down and quietly above", async () => {
    listResponse = () =>
      Promise.resolve(
        page([
          entry({ id: "e1", expiresAt: new Date(Date.now() + 2 * DAY).toISOString() }),
          entry({ id: "e2", expiresAt: new Date(Date.now() + 6 * DAY).toISOString() }),
        ]),
      )
    await mount()

    const left = [...host.querySelectorAll('[role="row"]')].slice(1).map((row) => row.querySelectorAll('[role="cell"]')[4] as HTMLElement)
    expect(left[0]?.className).toContain("text-danger")
    expect(left[1]?.className).not.toContain("text-danger")
  })

  it("names the columns and says top level where an entry has no origin", async () => {
    listResponse = () => Promise.resolve(page([entry({ origin: null })]))
    await mount()

    const heads = [...host.querySelectorAll('[role="columnheader"]')].map((c) => c.textContent)
    expect(heads).toEqual(["", "ColName", "ColFrom", "ColDeleted", "ColLeft", "ColActions"])
    expect(host.querySelector('[role="row"]:nth-child(2) [role="cell"]:nth-child(3)')?.textContent).toBe("TopLevel")
  })

  it("shows what a folder or deck held under its name", async () => {
    listResponse = () => Promise.resolve(page([entry({ kind: "deck", containedCount: 4 })]))
    await mount()

    expect(host.querySelector('[role="row"]:nth-child(2) small')?.textContent).toContain("Contained_other")
  })

  it("puts the title and Empty trash above the table and drops the subtitle", async () => {
    await mount()

    expect(host.querySelector("h1")?.textContent).toBe("Title")
    expect(host.textContent).not.toContain("TrashSubtitle")
    expect(button("EmptyTrash")).toBeDefined()
  })

  it("explains the keep time in a tip that opens on focus", async () => {
    const deletedAt = Date.now()
    listResponse = () =>
      Promise.resolve(
        page([entry({ deletedAt: new Date(deletedAt).toISOString(), expiresAt: new Date(deletedAt + 30 * DAY).toISOString() })]),
      )
    await mount()
    const mark = button("TipLabel")

    await act(async () => mark.focus())

    expect(document.body.textContent).toContain("TipBody_other 30")
    expect(document.body.textContent).not.toContain("Storage")
  })

  it("opens the tip on a click and keeps it open, and describes the mark for screen readers", async () => {
    await mount()
    const mark = button("TipLabel")

    await click(mark)
    await click(mark)

    expect(document.body.textContent).toContain("TipBody_other")
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
    expect(document.getElementById(mark.getAttribute("aria-describedby") ?? "")?.textContent).toContain("TipBody_other")
  })

  it("falls back to thirty days in the tip when there is no entry to read it from", async () => {
    listResponse = () => Promise.resolve(page([]))
    await mount()

    await act(async () => button("TipLabel").focus())

    expect(document.body.textContent).toContain("TipBody_other 30")
  })

  it("leaves Empty trash, the chips and the table out when the trash holds nothing", async () => {
    listResponse = () => Promise.resolve(page([]))
    await mount()

    expect(host.textContent).not.toContain("EmptyTrash")
    expect(host.querySelector('[role="radiogroup"]')).toBeNull()
    expect(host.querySelector('[role="table"]')).toBeNull()
  })

  it("draws the bin and says how long things stay when the trash is empty", async () => {
    listResponse = () => Promise.resolve(page([]))
    await mount()

    expect(host.querySelector("svg[viewBox='0 0 132 116']")).not.toBeNull()
    expect(host.textContent).toContain("EmptyKeep_other 30")
  })

  it("reveals Restore and the bin on hover or focus, and always on touch", async () => {
    await mount()

    for (const control of [button("Restore"), button("DeleteForever")]) {
      expect(control.className).toContain("opacity-0")
      expect(control.className).toContain("group-hover/r:opacity-100")
      expect(control.className).toContain("group-focus-within/r:opacity-100")
      expect(control.className).toContain("pointer-coarse:opacity-100")
    }
  })

  it("keeps Restore showing under 760px of the page but not the bin", async () => {
    await mount()

    expect(button("Restore").className).toContain("@max-[760px]:opacity-100")
    expect(button("DeleteForever").className).not.toContain("@max-[760px]:opacity-100")
  })

  it("folds the From column away under 760px", async () => {
    await mount()

    const from = [...host.querySelectorAll('[role="columnheader"]')].find((el) => el.textContent === "ColFrom")
    expect(from?.className).toContain("@max-[760px]:hidden")
  })

  it("restores through the restore request", async () => {
    const success = vi.spyOn(toast, "success").mockReturnValue("t")
    await mount()

    await click(button("Restore"))

    const call = api.fetch.mock.calls.find(([path]) => path === "/trash/restore")
    expect(JSON.parse((call?.[1] as RequestInit).body as string)).toMatchObject({ entryIds: ["e1"] })
    expect(success).toHaveBeenCalled()
  })

  it("asks before deleting for good and does nothing on cancel", async () => {
    const confirm = vi.spyOn(dialog, "confirm").mockResolvedValue(false)
    await mount()

    await click(button("DeleteForever"))

    expect(confirm).toHaveBeenCalledOnce()
    expect(confirm.mock.calls[0]?.[0]).toMatchObject({
      title: "DeleteForeverTitle",
      confirmLabel: "DeleteForever",
      initialFocus: "cancel",
      destructive: true,
    })
    expect(api.expecting).not.toHaveBeenCalled()
  })

  it("deletes for good once confirmed", async () => {
    const success = vi.spyOn(toast, "success").mockReturnValue("t")
    vi.spyOn(dialog, "confirm").mockResolvedValue(true)
    api.expecting.mockResolvedValue({ data: { entryId: "e1", title: "Cell biology", purged: true, blockingEntryIds: [] } })
    await mount()

    await click(button("DeleteForever"))

    expect(api.expecting).toHaveBeenCalledOnce()
    expect(api.expecting.mock.calls[0]?.[0]).toBe("/trash/e1")
    expect(success).toHaveBeenCalledWith("PurgedFormat Cell biology")
  })

  it("does not say it was deleted when the purge is blocked", async () => {
    vi.spyOn(dialog, "confirm").mockResolvedValue(true)
    const success = vi.spyOn(toast, "success").mockReturnValue("t")
    const warning = vi.spyOn(toast, "warning").mockReturnValue("t")
    api.expecting.mockResolvedValue({ data: { entryId: "e1", title: "Cell biology", purged: false, blockingEntryIds: ["e2"] } })
    await mount()

    await click(button("DeleteForever"))

    expect(success).not.toHaveBeenCalled()
    expect(warning).toHaveBeenCalled()
  })

  it("offers Empty trash on the whole list and disables it while searching", async () => {
    await mount()
    expect(button("EmptyTrash").disabled).toBe(false)

    await type("cell")

    expect(button("EmptyTrash").disabled).toBe(true)
  })

  it("says the trash is empty when nothing is in it", async () => {
    listResponse = () => Promise.resolve(page([]))
    await mount()

    expect(host.textContent).toContain("EmptyTitle")
    expect(host.textContent).not.toContain("NoMatches")
  })

  it("says nothing matches when a search finds nothing", async () => {
    await mount()
    listResponse = () => Promise.resolve(page([]))

    await type("zzz")

    expect(host.textContent).toContain("NoMatches")
    expect(host.textContent).not.toContain("EmptyTitle")
  })

  it("says the trash is unavailable when the request fails", async () => {
    listResponse = () => Promise.reject(new Error("boom"))
    await mount()

    expect(host.textContent).toContain("Unavailable")
    expect(host.textContent).not.toContain("EmptyTitle")
  })

  it("draws placeholder rows while the first page loads, never the empty state", async () => {
    listResponse = () => new Promise(() => {})
    await mount()

    expect(host.querySelector('[aria-hidden="true"] [data-slot="skeleton"]')).not.toBeNull()
    expect(host.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0)
    expect(host.textContent).not.toContain("EmptyTitle")
  })

  it("announces the failure and retries from its button", async () => {
    listResponse = () => Promise.reject(new Error("boom"))
    await mount()
    expect(host.querySelector('[role="alert"]')).not.toBeNull()
    const calls = api.fetch.mock.calls.length
    listResponse = () => Promise.resolve(page([entry()]))

    await click(button("Retry"))

    expect(api.fetch.mock.calls.length).toBeGreaterThan(calls)
    expect(host.textContent).toContain("Cell biology")
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it("shows the next page as loading while it is fetched", async () => {
    listResponse = () => Promise.resolve(page([entry()], "cursor-2"))
    await mount()
    listResponse = () => new Promise(() => {})

    await click(button("LoadMore"))

    expect(button("LoadMore").getAttribute("aria-busy")).toBe("true")
  })

  it("clears the search on Escape and blurs only when it was already empty", async () => {
    await mount()
    await type("cell")
    const input = host.querySelector("input") as HTMLInputElement
    input.focus()

    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    expect(input.value).toBe("")
    expect(document.activeElement).toBe(input)

    await type("cell")
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, isComposing: true }))
    })
    expect(input.value).toBe("cell")
    await type("")

    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    expect(document.activeElement).not.toBe(input)
  })

  const text = (el: Element) => (el.textContent ?? "").replace(/\s+/g, "")

  function chip(label: string): HTMLElement {
    const found = [...host.querySelectorAll('[role="radio"]')].find((el) => text(el).startsWith(label))
    if (!found) throw new Error(`no chip ${label}`)
    return found as HTMLElement
  }

  async function pickKind(label: string) {
    await click(chip(label))
  }

  describe("kind chips", () => {
    const radios = () => [...host.querySelectorAll('[role="radio"]')]

    function withCounts(byKind: Record<string, number> | undefined, total = 5) {
      api.fetch.mockImplementation((path: string) =>
        path === "/trash/count" ? Promise.resolve({ count: total, byKind }) : listResponse(),
      )
    }

    it("draws a chip with a count for each kind that has something, and All with the total", async () => {
      withCounts({ note: 3, deck: 2 })
      await mount()

      expect(radios().map(text)).toEqual(["ChipAll5", "KindPluralNote3", "KindPluralDeck2"])
    })

    it("gives each kind chip the icon of its kind and All none", async () => {
      withCounts({ note: 3, deck: 2 })
      await mount()

      expect(chip("ChipAll").querySelector("svg")).toBeNull()
      expect(chip("KindPluralNote").querySelector("svg")).not.toBeNull()
    })

    it("draws every kind with no numbers when the host sends no counts per kind", async () => {
      withCounts(undefined)
      await mount()

      expect(radios().map(text)).toEqual([
        "ChipAll",
        "KindPluralNote",
        "KindPluralMindmap",
        "KindPluralDeck",
        "KindPluralCard",
        "KindPluralFact",
        "KindPluralLibraryFolder",
      ])
    })

    it("asks for the chosen kind and marks its chip", async () => {
      withCounts({ note: 3, deck: 2 })
      await mount()

      await pickKind("KindPluralDeck")

      expect(chip("KindPluralDeck").getAttribute("aria-checked")).toBe("true")
      expect(api.fetch.mock.calls.some(([path]) => String(path).includes("kind=deck"))).toBe(true)
    })

    it("draws only All while the counts are still loading", async () => {
      api.fetch.mockImplementation((path: string) => (path === "/trash/count" ? new Promise(() => {}) : listResponse()))
      await mount()
      expect(radios().map(text)).toEqual(["ChipAll"])
    })

    it("also moves with Down, Up, Home and End", async () => {
      withCounts({ note: 3, deck: 2 })
      await mount()
      const key = async (name: string) => {
        await act(async () => {
          document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }))
        })
        await flush()
      }
      chip("ChipAll").focus()

      await key("ArrowDown")
      expect(chip("KindPluralNote").getAttribute("aria-checked")).toBe("true")
      await key("End")
      expect(chip("KindPluralDeck").getAttribute("aria-checked")).toBe("true")
      await key("ArrowUp")
      expect(chip("KindPluralNote").getAttribute("aria-checked")).toBe("true")
      await key("Home")
      expect(chip("ChipAll").getAttribute("aria-checked")).toBe("true")
    })

    it("moves between chips with the arrow keys and keeps one chip in the tab order", async () => {
      withCounts({ note: 3, deck: 2 })
      await mount()
      expect(radios().filter((el) => el.getAttribute("tabindex") === "0")).toHaveLength(1)

      await act(async () => {
        chip("ChipAll").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
      })
      await flush()

      expect(chip("KindPluralNote").getAttribute("aria-checked")).toBe("true")
      expect(chip("KindPluralNote").getAttribute("tabindex")).toBe("0")
      expect(chip("ChipAll").getAttribute("tabindex")).toBe("-1")
    })
  })

  it("falls back to All when the chosen kind has no entries left, without showing the stale list", async () => {
    let restored = false
    api.fetch.mockImplementation((path: string) => {
      if (path.startsWith("/trash/restore")) {
        restored = true
        return Promise.resolve({
          results: [{ entryId: "e1", kind: "note", itemId: "n1", title: "Cell biology", outcome: "restored", destinationId: null, destinationName: null }],
          restoredCount: 1,
          pendingCount: 0,
        })
      }
      if (!restored) return Promise.resolve(page([entry()]))
      return path.includes("kind=note") ? Promise.resolve(page([])) : new Promise(() => {})
    })
    await mount()
    await pickKind("KindPluralNote")

    await click(button("Restore"))

    expect(chip("ChipAll").getAttribute("aria-checked")).toBe("true")
    expect(host.textContent).not.toContain("Cell biology")
    expect(host.textContent).not.toContain("NoMatches")
    expect(host.querySelector('[data-slot="skeleton"]')).not.toBeNull()
  })

  it("does not fall back for a kind picked after its entries were restored from All", async () => {
    await mount()
    await pickKind("KindPluralNote")
    await pickKind("ChipAll")
    api.fetch.mockImplementation((path: string) => {
      if (path.startsWith("/trash/restore")) return Promise.resolve({ results: [], restoredCount: 0, pendingCount: 0 })
      return Promise.resolve(path.includes("kind=note") ? page([]) : page([entry({ id: "e2", kind: "deck", title: "Spanish verbs" })]))
    })
    await click(button("Restore"))

    await pickKind("KindPluralNote")

    expect(chip("KindPluralNote").getAttribute("aria-checked")).toBe("true")
    expect(host.textContent).toContain("NoMatches")
  })

  it("opens the empty trash confirm with Cancel focused", async () => {
    const confirm = vi.spyOn(dialog, "confirm").mockResolvedValue(false)
    await mount()

    await click(button("EmptyTrash"))

    expect(confirm.mock.calls[0]?.[0]).toMatchObject({
      title: "EmptyTrashTitle",
      confirmLabel: "EmptyTrash",
      initialFocus: "cancel",
    })
  })

  it("exposes the rows as a labelled table", async () => {
    await mount()

    const table = host.querySelector('[role="table"]')
    expect(table?.getAttribute("aria-label")).toBe("Title")
    expect(table?.querySelectorAll('[role="row"]').length).toBe(2)
  })

  it("keeps the empty message in a polite live region", async () => {
    listResponse = () => Promise.resolve(page([]))
    await mount()

    expect([...host.querySelectorAll('[aria-live="polite"]')].some((el) => el.textContent?.includes("EmptyTitle"))).toBe(true)
  })

  it("describes why Restore is disabled for an entry without a source", async () => {
    listResponse = () => Promise.resolve(page([entry({ sourceAvailable: false })]))
    await mount()

    const restore = button("Restore")
    const reason = document.getElementById(restore.getAttribute("aria-describedby") ?? "")
    expect(restore.disabled).toBe(true)
    expect(reason?.textContent).toBe("SourceUnavailable")
  })

  describe("selection", () => {
    let outcomes: Record<string, string>

    beforeEach(() => {
      outcomes = {}
      listResponse = () =>
        Promise.resolve(
          page([
            entry({ id: "e1", title: "Cell biology" }),
            entry({ id: "e2", title: "Spanish verbs", kind: "deck" }),
            entry({ id: "e3", title: "Reading list" }),
          ]),
        )
      api.fetch.mockImplementation((path: string, init?: RequestInit) => {
        if (path === "/trash/restore") {
          const ids = JSON.parse(init?.body as string).entryIds as string[]
          const results = ids.map((id) => ({
            entryId: id,
            kind: "note",
            itemId: id,
            title: id,
            outcome: outcomes[id] ?? "restored",
            destinationId: null,
            destinationName: null,
          }))
          return Promise.resolve({ results, restoredCount: 0, pendingCount: 0 })
        }
        if (path === "/decks") return Promise.resolve([])
        return listResponse()
      })
    })

    const box = (name: string) =>
      host.querySelector(`[role="checkbox"][aria-label="${name}"]`) as HTMLElement

    const bar = () => host.querySelector('[role="group"]')

    it("shows a selection bar in place of the filter row once a row is ticked", async () => {
      await mount()
      expect(bar()).toBeNull()

      await click(box("SelectRowFormat Cell biology"))

      expect(box("SelectRowFormat Cell biology").getAttribute("aria-checked")).toBe("true")
      expect(bar()?.getAttribute("aria-label")).toBe("SelectionLabel")
      expect(bar()?.textContent).toContain("Selected_one 1")
      expect(host.querySelector('[role="radiogroup"]')).toBeNull()
      expect(host.querySelector('[role="row"][aria-selected]')).toBeNull()
    })

    it("keeps every checkbox showing once anything is ticked", async () => {
      await mount()
      expect(box("SelectRowFormat Reading list").className).toContain("opacity-0")

      await click(box("SelectRowFormat Cell biology"))

      expect(box("SelectRowFormat Reading list").className).not.toContain("opacity-0")
    })

    it("selects every row from the header and clears them again", async () => {
      await mount()

      await click(box("SelectAll"))
      expect(bar()?.textContent).toContain("Selected_other 3")
      expect(box("SelectAll").getAttribute("aria-checked")).toBe("true")

      await click(box("SelectAll"))
      expect(bar()).toBeNull()
    })

    it("marks the header box as partly ticked", async () => {
      await mount()

      await click(box("SelectRowFormat Cell biology"))

      expect(box("SelectAll").getAttribute("aria-checked")).toBe("mixed")
    })

    it("keeps one polite live region mounted and writes the count into it", async () => {
    await mount()
    const live = host.querySelector(':scope > div > [aria-live="polite"]') as HTMLElement
    expect(live.textContent).toBe("")

    await click(box("SelectRowFormat Cell biology"))

    expect(host.querySelector(':scope > div > [aria-live="polite"]')).toBe(live)
    expect(live.textContent).toBe("Selected_one 1")
  })

  it("moves focus to the table when the selection is cleared", async () => {
    await mount()
    await click(box("SelectRowFormat Cell biology"))

    await click(button("ClearSelection"))

    expect(document.activeElement).toBe(host.querySelector('[role="table"]'))
  })

  it("leaves the selection alone when Escape is pressed inside a dialog", async () => {
    await mount()
    await click(box("SelectRowFormat Cell biology"))
    const dialogEl = document.createElement("div")
    document.body.appendChild(dialogEl)

    await act(async () => {
      dialogEl.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })

    expect(bar()).not.toBeNull()
    dialogEl.remove()
  })

  it("keeps the selection when the single row delete is cancelled", async () => {
    vi.spyOn(dialog, "confirm").mockResolvedValue(false)
    await mount()
    await click(box("SelectRowFormat Cell biology"))

    await click(button("DeleteForever"))

    expect(bar()).not.toBeNull()
  })

  it("leaves Select all out when there is nothing to select", async () => {
    await mount()
    listResponse = () => Promise.resolve(page([]))
    await type("zzz")

    expect(host.querySelector('[aria-label="SelectAll"]')).toBeNull()
  })

  it("clears the selection from its button and with Escape", async () => {
      await mount()
      await click(box("SelectRowFormat Cell biology"))

      await click(button("ClearSelection"))
      expect(bar()).toBeNull()

      await click(box("SelectRowFormat Cell biology"))
      await act(async () => {
        document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
      })
      expect(bar()).toBeNull()
    })

    it("restores the ticked rows in one request and says how many came back", async () => {
      const success = vi.spyOn(toast, "success").mockReturnValue("t")
      await mount()
      await click(box("SelectRowFormat Cell biology"))
      await click(box("SelectRowFormat Spanish verbs"))

      await click(button("Restore"))

      const calls = api.fetch.mock.calls.filter(([path]) => path === "/trash/restore")
      expect(calls).toHaveLength(1)
      const init = calls[0]![1] as RequestInit
      expect(JSON.parse(init.body as string).entryIds).toEqual(["e1", "e2"])
      expect(success).toHaveBeenCalledWith("BulkRestored_other 2")
      expect(bar()).toBeNull()
    })

    it("says so when only some of the ticked rows came back", async () => {
      outcomes = { e2: "destination_required" }
      const warning = vi.spyOn(toast, "warning").mockReturnValue("t")
      await mount()
      await click(box("SelectAll"))

      await click(button("Restore"))

      expect(warning).toHaveBeenCalledWith("BulkRestoredSome_other 2 3")
      expect(button("RestoreInto")).toBeDefined()
    })

    it("says so when none of the ticked rows came back", async () => {
      outcomes = { e1: "container_held", e2: "container_held" }
      const warning = vi.spyOn(toast, "warning").mockReturnValue("t")
      await mount()
      await click(box("SelectRowFormat Cell biology"))
      await click(box("SelectRowFormat Spanish verbs"))

      await click(button("Restore"))

      expect(warning).toHaveBeenCalledWith("BulkRestoredNone")
    })

    it("asks before deleting the ticked rows for good and does nothing on cancel", async () => {
      const confirm = vi.spyOn(dialog, "confirm").mockResolvedValue(false)
      await mount()
      await click(box("SelectAll"))

      await click(button("DeleteForever"))

      expect(confirm.mock.calls[0]?.[0]).toMatchObject({
        message: "DeleteSelectedConfirm_other 3",
        initialFocus: "cancel",
        destructive: true,
      })
      expect(api.expecting).not.toHaveBeenCalled()
      expect(bar()).not.toBeNull()
    })

    it("deletes the ticked rows one after another and reports one total", async () => {
      vi.spyOn(dialog, "confirm").mockResolvedValue(true)
      const success = vi.spyOn(toast, "success").mockReturnValue("t")
      const warning = vi.spyOn(toast, "warning").mockReturnValue("t")
      api.expecting.mockImplementation((path: string) =>
        Promise.resolve({ data: { entryId: path, title: path, purged: true, blockingEntryIds: [] } }),
      )
      await mount()
      await click(box("SelectAll"))

      await click(button("DeleteForever"))

      expect(api.expecting.mock.calls.map(([path]) => path)).toEqual(["/trash/e1", "/trash/e2", "/trash/e3"])
      expect(success).toHaveBeenCalledTimes(1)
      expect(success).toHaveBeenCalledWith("EmptyDone_other 3")
      expect(warning).not.toHaveBeenCalled()
    })

    it("warns about the rows that were blocked as well as counting the ones that went", async () => {
      vi.spyOn(dialog, "confirm").mockResolvedValue(true)
      const success = vi.spyOn(toast, "success").mockReturnValue("t")
      const warning = vi.spyOn(toast, "warning").mockReturnValue("t")
      api.expecting.mockImplementation((path: string) =>
        Promise.resolve({ data: { entryId: path, title: path, purged: path !== "/trash/e2", blockingEntryIds: ["x"] } }),
      )
      await mount()
      await click(box("SelectAll"))

      await click(button("DeleteForever"))

      expect(success).toHaveBeenCalledWith("EmptyDone_other 2")
      expect(warning).toHaveBeenCalledWith("EmptyBlocked_one 1")
    })

    it("tries a container again once the rows holding it back have been deleted", async () => {
      vi.spyOn(dialog, "confirm").mockResolvedValue(true)
      const success = vi.spyOn(toast, "success").mockReturnValue("t")
      const warning = vi.spyOn(toast, "warning").mockReturnValue("t")
      const gone = new Set<string>()
      api.expecting.mockImplementation((path: string) => {
        const id = path.replace("/trash/", "")
        const blocked = id === "e1" && !gone.has("e2")
        if (!blocked) gone.add(id)
        return Promise.resolve({ data: { entryId: id, title: id, purged: !blocked, blockingEntryIds: blocked ? ["e2"] : [] } })
      })
      await mount()
      await click(box("SelectAll"))

      await click(button("DeleteForever"))

      expect(api.expecting.mock.calls.map(([path]) => path)).toEqual(["/trash/e1", "/trash/e2", "/trash/e3", "/trash/e1"])
      expect(success).toHaveBeenCalledWith("EmptyDone_other 3")
      expect(warning).not.toHaveBeenCalled()
    })

    it("does not retry a row whose blocker was not deleted in this run", async () => {
      vi.spyOn(dialog, "confirm").mockResolvedValue(true)
      const warning = vi.spyOn(toast, "warning").mockReturnValue("t")
      api.expecting.mockImplementation((path: string) =>
        Promise.resolve({ data: { entryId: path, title: path, purged: path !== "/trash/e1", blockingEntryIds: ["outside"] } }),
      )
      await mount()
      await click(box("SelectAll"))

      await click(button("DeleteForever"))

      expect(api.expecting.mock.calls.filter(([path]) => path === "/trash/e1")).toHaveLength(1)
      expect(warning).toHaveBeenCalledWith("EmptyBlocked_one 1")
    })

    it("reports what went before a delete failed midway", async () => {
      vi.spyOn(dialog, "confirm").mockResolvedValue(true)
      const success = vi.spyOn(toast, "success").mockReturnValue("t")
      const warning = vi.spyOn(toast, "warning").mockReturnValue("t")
      api.expecting.mockImplementation((path: string) =>
        path === "/trash/e2"
          ? Promise.reject(new Error("boom"))
          : Promise.resolve({ data: { entryId: path, title: path, purged: true, blockingEntryIds: [] } }),
      )
      await mount()
      await click(box("SelectAll"))

      await click(button("DeleteForever"))

      expect(api.expecting.mock.calls.map(([path]) => path)).toEqual(["/trash/e1", "/trash/e2"])
      expect(success).toHaveBeenCalledWith("EmptyDone_one 1")
      expect(warning).toHaveBeenCalledWith("Error")
    })

    it("refreshes the list once after a bulk delete rather than once per row", async () => {
      vi.spyOn(dialog, "confirm").mockResolvedValue(true)
      api.expecting.mockImplementation((path: string) =>
        Promise.resolve({ data: { entryId: path, title: path, purged: true, blockingEntryIds: [] } }),
      )
      await mount()
      await click(box("SelectAll"))
      const before = api.fetch.mock.calls.filter(([path]) => path === "/trash").length

      await click(button("DeleteForever"))

      const after = api.fetch.mock.calls.filter(([path]) => path === "/trash").length
      expect(after - before).toBe(1)
    })

    it("uses the single row messages when one row is ticked", async () => {
      const confirm = vi.spyOn(dialog, "confirm").mockResolvedValue(false)
      await mount()
      await click(box("SelectRowFormat Cell biology"))

      await click(button("DeleteForever"))

      expect(confirm.mock.calls[0]?.[0]).toMatchObject({ message: "DeleteForeverConfirmFormat Cell biology" })
    })

    function pressStrip(index: number, init: PointerEventInit = {}) {
      const strip = host.querySelectorAll("[data-entry-id] [data-row-check]")[index]!
      act(() => {
        strip.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientY: index, ...init }))
      })
    }

    const ticked = () =>
      [...host.querySelectorAll<HTMLElement>("[data-entry-id]")]
        .filter((row) => row.querySelector('[role="checkbox"][data-state="checked"]'))
        .map((row) => row.dataset.entryId)

    const realElementFromPoint = document.elementFromPoint
    afterEach(() => {
      document.elementFromPoint = realElementFromPoint
    })

    it("selects the rows a drag passes down the checkbox column", async () => {
      await mount()
      document.elementFromPoint = (_x: number, y: number) => host.querySelectorAll("[data-entry-id]")[y] ?? null

      pressStrip(0)
      act(() => {
        window.dispatchEvent(new PointerEvent("pointermove", { clientY: 2 }))
        window.dispatchEvent(new PointerEvent("pointerup"))
      })

      expect(ticked()).toEqual(["e1", "e2", "e3"])
    })

    it("selects a range with a shift press from the last row pressed", async () => {
      await mount()

      pressStrip(0)
      act(() => {
        window.dispatchEvent(new PointerEvent("pointerup"))
      })
      pressStrip(2, { shiftKey: true })
      act(() => {
        window.dispatchEvent(new PointerEvent("pointerup"))
      })

      expect(ticked()).toEqual(["e1", "e2", "e3"])
    })

    it("puts the selection back when Escape comes mid-drag", async () => {
      await mount()
      document.elementFromPoint = (_x: number, y: number) => host.querySelectorAll("[data-entry-id]")[y] ?? null

      pressStrip(0)
      act(() => {
        window.dispatchEvent(new PointerEvent("pointermove", { clientY: 2 }))
      })
      expect(ticked()).toEqual(["e1", "e2", "e3"])
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
      })
      expect(ticked()).toEqual([])
      act(() => {
        window.dispatchEvent(new PointerEvent("pointerup"))
      })
    })
  })
})
