// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { StrictMode, act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { dialog } from "@/stores/dialog"
import { toast } from "@/stores/toast"

import type { TrashEntryDto, TrashPageDto } from "../types"
import { TrashPage } from "./TrashPage"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const api = vi.hoisted(() => ({ fetch: vi.fn(), expecting: vi.fn() }))

vi.mock("@/api/client", () => ({
  apiFetch: api.fetch,
  apiFetchExpecting: api.expecting,
}))

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string, params?: Record<string, unknown>) =>
    params ? `${key} ${Object.values(params).join(" ")}` : key,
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
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 320))
  })
  await flush()
}

beforeEach(() => {
  api.fetch.mockReset()
  api.expecting.mockReset()
  api.fetch.mockImplementation((path: string) => {
    if (path.startsWith("/trash/restore")) {
      return Promise.resolve({
        results: [{ entryId: "e1", kind: "note", itemId: "n1", title: "Cell biology", outcome: "restored", destinationId: null, destinationName: null }],
        restoredCount: 1,
        pendingCount: 0,
      })
    }
    return listResponse()
  })
  listResponse = () => Promise.resolve(page([entry()]))
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

describe("TrashPage", () => {
  it("draws a row with its kind, origin and expiry", async () => {
    await mount()

    expect(host.textContent).toContain("Cell biology")
    const details = [...host.querySelectorAll("p")].find((p) => p.textContent?.includes("KindNote"))
    expect(details?.textContent).toContain("FromFormat")
    expect(details?.textContent).toContain("ExpiresDays")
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
    expect(confirm.mock.calls[0]?.[0]).toMatchObject({ initialFocus: "cancel", destructive: true })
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

  async function pickKind(label: string) {
    await act(async () => {
      button(label === "AllKinds" ? "KindNote" : "AllKinds").dispatchEvent(
        new MouseEvent("pointerdown", { bubbles: true, button: 0 }),
      )
    })
    const item = [...document.querySelectorAll('[role="menuitemradio"]')].find((el) => el.textContent === label)
    await click(item as HTMLElement)
  }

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
    await pickKind("KindNote")

    await click(button("Restore"))

    expect(button("AllKinds")).toBeDefined()
    expect(host.textContent).not.toContain("Cell biology")
    expect(host.textContent).not.toContain("NoMatches")
    expect(host.querySelector('[data-slot="skeleton"]')).not.toBeNull()
  })

  it("does not fall back for a kind picked after its entries were restored from All", async () => {
    await mount()
    await pickKind("KindNote")
    await pickKind("AllKinds")
    listResponse = () => Promise.resolve(page([]))
    await click(button("Restore"))

    await pickKind("KindNote")

    expect(button("KindNote")).toBeDefined()
    expect(host.textContent).toContain("NoMatches")
  })

  it("opens the empty trash confirm with Cancel focused", async () => {
    const confirm = vi.spyOn(dialog, "confirm").mockResolvedValue(false)
    await mount()

    await click(button("EmptyTrash"))

    expect(confirm.mock.calls[0]?.[0]).toMatchObject({ initialFocus: "cancel" })
  })

  it("exposes the rows as a labelled list", async () => {
    await mount()

    const list = host.querySelector('[role="list"]')
    expect(list?.getAttribute("aria-label")).toBe("TrashCategoryTitle")
    expect(list?.querySelectorAll('[role="listitem"]').length).toBe(1)
  })

  it("keeps the empty message in a polite live region", async () => {
    listResponse = () => Promise.resolve(page([]))
    await mount()

    expect(host.querySelector('[aria-live="polite"]')?.textContent).toContain("EmptyTitle")
  })

  it("describes why Restore is disabled for an entry without a source", async () => {
    listResponse = () => Promise.resolve(page([entry({ sourceAvailable: false })]))
    await mount()

    const restore = button("Restore")
    const reason = document.getElementById(restore.getAttribute("aria-describedby") ?? "")
    expect(restore.disabled).toBe(true)
    expect(reason?.textContent).toBe("SourceUnavailable")
  })
})
