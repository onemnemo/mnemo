// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SidebarNewMenu } from "./SidebarNewMenu"

const mocks = vi.hoisted(() => ({ create: vi.fn(), createFolder: vi.fn(), openImport: vi.fn() }))

vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
vi.mock("@/library/api", () => ({
  useCreateLibraryFolder: () => ({ mutateAsync: mocks.createFolder }),
}))
vi.mock("@/library/folder-actions", () => ({ useFolderActions: () => ({ create: mocks.create }) }))
vi.mock("@/library/transfer", () => ({ openImportOf: mocks.openImport }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  vi.clearAllMocks()
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

function open(mode: "home" | "notes" | "decks" | "maps", hidden: ("notes" | "decks" | "maps")[] = []) {
  act(() => root.render(<SidebarNewMenu mode={mode} hidden={hidden} className="" />))
  act(() => {
    host.querySelector("button")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
  })
  return Array.from(document.querySelectorAll<HTMLElement>("[role='menuitem']"))
}

// The menu runs the choice after it has closed. Radix finishes closing a tick later.
async function choose(item: HTMLElement) {
  await act(async () => {
    item.click()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

const labels = (items: HTMLElement[]) => items.map((item) => item.textContent)

describe("the sidebar new menu", () => {
  it("puts the page and the database first on Home, then the other kinds, a folder and import", () => {
    expect(labels(open("home"))).toEqual(["NewPage", "NewDatabase", "NewDeck", "NewMap", "NewFolder", "Import"])
  })

  it("puts the module's own kind first", () => {
    expect(labels(open("decks"))).toEqual(["NewDeck", "NewPage", "NewDatabase", "NewMap", "NewFolder", "Import"])
  })

  it("leaves out the kinds of hidden modules", () => {
    expect(labels(open("home", ["notes"]))).toEqual(["NewDeck", "NewMap", "NewFolder", "Import"])
  })

  it("creates the kind at the root", async () => {
    const item = open("maps")[0]
    await choose(item)
    expect(mocks.create).toHaveBeenCalledWith("map", null)
  })

  it("creates a database at the root", async () => {
    await choose(open("notes")[1])
    expect(mocks.create).toHaveBeenCalledWith("database", null)
  })

  it("creates a folder at the root", async () => {
    const item = open("maps")[4]
    await choose(item)
    expect(mocks.createFolder).toHaveBeenCalledWith({ name: "NewFolder", parentId: null })
  })

  it("imports into the current module", async () => {
    const item = open("maps")[5]
    await choose(item)
    expect(mocks.openImport).toHaveBeenCalledWith("map")
  })
})
