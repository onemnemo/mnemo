// @vitest-environment jsdom

/** The maps home head: its menu, its totals and the flows Import and Export open. */

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { LibraryActions } from "../useLibraryActions"
import { LibraryHeader } from "./LibraryHeader"
import { LibraryToolbar } from "./LibraryToolbar"

const open = vi.fn()

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string, params?: Record<string, string | number>) =>
    params ? `${key}:${Object.values(params).join("|")}` : key,
}))
vi.mock("@/i18n/store", () => ({
  useI18nStore: Object.assign((select: (state: { language: string }) => unknown) => select({ language: "en" }), {
    getState: () => ({ language: "en" }),
  }),
}))
vi.mock("@/mindmap/transfer/store", () => ({
  useMindmapTransfer: (select: (state: { open: unknown }) => unknown) => select({ open }),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root

beforeEach(() => {
  open.mockClear()
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const actions = {
  busy: false,
  createMapHere: vi.fn(),
  createFolderHere: vi.fn(),
} as unknown as LibraryActions

function mountHeader(): void {
  act(() =>
    root.render(
      <LibraryHeader folder={null} mapCount={9} folderCount={3} dueCount={0} allMapIds={["a", "b"]} actions={actions} />,
    ),
  )
}

async function pressMenu(label: string): Promise<void> {
  const trigger = container.querySelector<HTMLElement>(`[aria-label='${label}']`) ?? container.querySelectorAll("button")[0]!
  await act(async () => {
    trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }))
    trigger.click()
  })
}

function rows(): (string | undefined)[] {
  return [...document.querySelectorAll("[role='menuitem']")].map((el) => el.textContent?.trim())
}

function choose(label: string): void {
  const row = [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].find((el) => el.textContent?.trim() === label)
  expect(row, `no menu row ${label}`).toBeDefined()
  act(() => {
    row!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }))
    row!.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 0 }))
    row!.click()
  })
}

describe("the maps home header", () => {
  it("draws the title, the New mindmap button and the more menu, with no count line", () => {
    mountHeader()

    expect(container.querySelector("h1")?.textContent).toBe("Title")
    expect(container.querySelector("p")).toBeNull()
    const buttons = [...container.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? b.textContent)
    expect(buttons).toEqual(["NewMindmapButton", "MoreActions"])
  })

  it("lists Import, Export and New folder, then the totals", async () => {
    mountHeader()
    await pressMenu("MoreActions")

    const menu = document.querySelector("[role='menu']")!
    expect(rows()).toEqual(["Import", "Export", "NewFolder"])
    expect(Array.from(menu.querySelectorAll("[data-menu-footer] p"), (el) => el.textContent)).toEqual(["MapsCountMany:9", "FoldersCountMany:3"])
  })

  it("opens the import dialog from Import and the export dialog over every map from Export", async () => {
    mountHeader()
    await pressMenu("MoreActions")
    choose("Import")
    expect(open).toHaveBeenLastCalledWith({ direction: "import", scope: null })

    await pressMenu("MoreActions")
    choose("Export")
    expect(open).toHaveBeenLastCalledWith({
      direction: "export",
      scope: { label: "TransferScopeAllMindmaps", mapIds: ["a", "b"] },
    })
  })

  it("keeps a dropdown on the New button that offers a map and a folder", async () => {
    mountHeader()
    await pressMenu("NewMindmapButton")

    expect(rows()).toEqual(["NewMenuMap", "NewMenuFolder"])
  })
})

describe("the maps home toolbar", () => {
  it("draws the label, then search, sort and the view switch", () => {
    act(() => root.render(<LibraryToolbar label="All maps" searchPlaceholder="Search maps" />))

    expect(container.firstElementChild?.firstElementChild?.textContent).toBe("All maps")
    const order = [...container.querySelectorAll("input, button")].map(
      (el) => (el as HTMLInputElement).placeholder || el.getAttribute("aria-label") || el.textContent,
    )
    expect(order).toEqual(["Search maps", "SortLabelFormat:SortRecent", "ViewGrid", "ViewList"])
  })
})
