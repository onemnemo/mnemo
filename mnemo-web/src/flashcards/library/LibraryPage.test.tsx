// @vitest-environment jsdom

/** The decks home: the shared header with its menu and totals, and the shared toolbar with every control it had. */

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { LibraryPage } from "./LibraryPage"
import { useLibraryView } from "./store"

const mocks = vi.hoisted(() => ({ openTransfer: vi.fn(), navigate: vi.fn() }))

const deck = (id: string, totalCards: number) => ({
  id,
  name: id,
  folderId: null,
  totalCards,
  retentionPercent: 90,
  dueCounts: { new: 0, learning: 0, due: 0, total: 0 },
})

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string, params?: Record<string, string | number>) =>
    params ? `${key}:${Object.values(params).join("|")}` : key,
}))
vi.mock("@/i18n/store", () => ({
  useI18nStore: Object.assign((select: (state: { language: string }) => unknown) => select({ language: "en" }), {
    getState: () => ({ language: "en" }),
  }),
}))
vi.mock("@/app/router", () => ({ navigate: mocks.navigate }))
vi.mock("../api", () => ({
  useDecksQuery: () => ({ isSuccess: true, isError: false, data: [deck("a", 4000), deck("b", 6548)] }),
  useAggregateDueQuery: () => ({ data: undefined }),
  useDeckForecastsQuery: () => ({ data: undefined }),
  useCreateDeck: () => ({ mutateAsync: vi.fn() }),
}))
vi.mock("@/library/api", () => ({
  useLibraryData: () => ({ folders: [], items: [], loading: false, failed: false, retry: vi.fn() }),
  useCreateLibraryFolder: () => ({ mutateAsync: vi.fn() }),
  useApplyLibraryMove: () => ({ isPending: false, mutate: vi.fn() }),
}))
vi.mock("@/library/folder-removal", () => ({ useRemoveFolder: () => vi.fn() }))
vi.mock("@/library/useLibraryDrag", () => ({ useLibraryDrag: () => ({}) }))
vi.mock("@/library/tree/TreeDragLayer", () => ({ TreeDragLayer: () => null }))
vi.mock("@/library/transfer", () => ({ exportFolderOf: vi.fn(), importIntoFolder: vi.fn() }))
vi.mock("../transfer/store", () => ({
  useTransfer: { getState: () => ({ open: mocks.openTransfer }) },
}))
vi.mock("./components/LibraryTree", () => ({ LibraryTree: () => null }))
vi.mock("./components/DeckGrid", () => ({ DeckGrid: () => null }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root

beforeEach(() => {
  mocks.openTransfer.mockClear()
  mocks.navigate.mockClear()
  useLibraryView.setState({ layout: "list", search: "" })
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => root.render(<LibraryPage />))
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

async function press(el: Element): Promise<void> {
  await act(async () => {
    el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }))
    ;(el as HTMLElement).click()
  })
}

function rows(): (string | undefined)[] {
  return [...document.querySelectorAll("[role='menuitem']")].map((el) => el.textContent?.trim())
}

describe("the decks home header", () => {
  it("draws the title, Browse cards, New deck and the more menu, with no count line", () => {
    expect(container.querySelector("h1")?.textContent).toBe("Title")
    expect(container.querySelector("header p")).toBeNull()
    const buttons = [...container.querySelectorAll("header button")].map((b) => b.getAttribute("aria-label") ?? b.textContent)
    expect(buttons).toEqual(["BrowseTitle", "NewDeck", "MoreActions"])
  })

  it("holds Import and New folder in the menu and ends it with the deck and card totals", async () => {
    await press(container.querySelector("[aria-label='MoreActions']")!)

    expect(rows()).toEqual(["Import", "NewFolder"])
    expect(Array.from(document.querySelectorAll("[data-menu-footer] p"), (el) => el.textContent)).toEqual([
      "DeckCountMany:2",
      "DeckCardCountMany:10,548",
    ])
  })

  it("opens the same transfer flow from Import as the old button did", async () => {
    await press(container.querySelector("[aria-label='MoreActions']")!)
    await act(async () => {
      const row = [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].find((el) => el.textContent === "Import")!
      row.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }))
      row.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0 }))
      row.click()
    })

    expect(mocks.openTransfer).toHaveBeenCalledWith(
      expect.objectContaining({ direction: "both", scope: expect.objectContaining({ label: "TransferScopeAllDecks", wholeCollection: true }) }),
    )
  })
})

describe("the decks home toolbar", () => {
  it("draws the label, then search, the expand control, sort and the view switch", () => {
    const toolbar = container.querySelector("input")!.parentElement!.parentElement!
    expect(toolbar.firstElementChild?.textContent).toBe("AllDecks")
    const order = [...toolbar.querySelectorAll("input, button")].map(
      (el) => (el as HTMLInputElement).placeholder || el.getAttribute("aria-label") || el.textContent,
    )
    expect(order).toEqual(["SearchDecks", "ExpandCollapseAll", "SortLabelFormat:SortDue", "ViewList", "ViewGrid"])
  })

  it("still offers every sort mode", async () => {
    const sort = [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith("SortLabelFormat"))!
    await press(sort)

    const radios = [...document.querySelectorAll("[role='menuitemradio']")].map((el) => el.textContent?.trim())
    expect(radios).toEqual(["SortDue", "SortName", "SortRetention", "SortCards"])
  })

  it("drops the expand control in the grid", () => {
    act(() => useLibraryView.setState({ layout: "grid" }))

    expect(container.querySelector("[aria-label='ExpandCollapseAll']")).toBeNull()
  })
})
