// @vitest-environment jsdom

/** A row in the side peek next to the view it was opened from: its title and values, and stepping through the rows as the view shows them. */

import { act } from "react"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { SidePeek } from "@/peek/SidePeek"
import { openNoteInPeek, usePeekStore } from "@/peek/store"

import { button, click, key, rowDto, settle, ViewHarness } from "../layout/view-test-support"
import { DatabaseView } from "../table/DatabaseView"
import { useRowOrders } from "./row-order"

vi.mock("@/trash/undo", () => ({ useUndoDelete: () => vi.fn() }))
vi.mock("@/app/query-client", async () => {
  const { QueryClient } = await import("@tanstack/react-query")
  return { queryClient: new QueryClient() }
})
const platform = vi.hoisted(() => ({ mac: false }))
vi.mock("@/keybinds/chord", async (original) => ({
  ...(await original<typeof import("@/keybinds/chord")>()),
  get isMac() {
    return platform.mac
  },
}))
const navigate = vi.hoisted(() => vi.fn())
vi.mock("@/app/router", async (original) => ({ ...(await original<typeof import("@/app/router")>()), navigate }))

const properties = [
  { id: "title", name: "Name", type: "title" },
  { id: "st", name: "Status", type: "select", config: { options: [{ id: "o1", name: "Reading" }, { id: "o2", name: "Done" }] } },
]
const rows = [
  rowDto(1, { st: { t: "select", v: "o2" } }),
  rowDto(2, { st: { t: "select", v: "o1" } }),
  rowDto(3, { st: { t: "select", v: "o2" } }),
]
const table = { id: "v1", name: "All", layout: "table", order: "a", visible: ["title", "st"] }

let harness: ViewHarness

// The renderer loads on demand. It pulls in the read-only note editor, which can take longer than 10 s when every worker is busy.
beforeAll(() => import("@/peek/renderers/NotePeek").then(() => undefined), 30_000)

beforeEach(() => {
  harness = new ViewHarness()
  navigate.mockClear()
  localStorage.clear()
})
afterEach(() => {
  platform.mac = false
  act(() => usePeekStore.getState().closePeek())
  harness.dispose()
  useRowOrders.setState({ orders: {} })
})

function mount(view: object = table, props: object[] = properties) {
  harness.mount([view], {
    rows,
    props,
    ui: (
      <div>
        <DatabaseView databaseId="db" editable />
        <SidePeek />
      </div>
    ),
  })
}

const panel = () => document.querySelector<HTMLElement>("[data-peek]")
const title = () => panel()?.querySelector<HTMLElement>("h1")?.textContent
const open = async (rowId: string) => {
  click(harness.host.querySelector(`[data-row-id="${rowId}"] [aria-label="Open"]`)!)
  await settle()
}
const alt = async (code: string, target: Element = panel()!) => {
  const event = key(target, code.slice(3).toLowerCase(), { altKey: true, code })
  await settle()
  return event
}

describe("a row in the side peek", () => {
  it("shows the title and the values at once", async () => {
    mount()
    await open("r2")
    expect(title()).toBe("Row 2")
    expect(panel()!.querySelector('[data-row-property="st"]')!.textContent).toContain("Reading")
  })

  it("steps through the rows in the view's order and stops at the ends", async () => {
    mount({ ...table, sorts: [{ id: "s1", propertyId: "title", direction: "desc" }] })
    await open("r2")
    await alt("KeyJ")
    expect(title()).toBe("Row 1")
    expect(harness.host.querySelector("[data-peeked]")?.getAttribute("data-row-id")).toBe("r1")
    expect(button("Next page")!.getAttribute("aria-disabled")).toBe("true")
    await alt("KeyJ")
    expect(title()).toBe("Row 1")
    click(button("Previous page")!)
    await settle()
    await alt("KeyK")
    expect(title()).toBe("Row 3")
  })

  it("goes by columns on a board, without the hidden ones", async () => {
    mount({ id: "v1", name: "Board", layout: "board", order: "a", visible: ["title"], group: { propertyId: "st", hidden: ["none"] } })
    click(harness.host.querySelector('[data-row-id="r2"]')!)
    await settle()
    expect(title()).toBe("Row 2")
    await alt("KeyJ")
    expect(title()).toBe("Row 1")
    await alt("KeyJ")
    expect(title()).toBe("Row 3")
  })

  it("goes on from the place of a row that left the view", async () => {
    mount()
    await open("r2")
    const source = Object.keys(useRowOrders.getState().orders)[0]
    act(() => useRowOrders.getState().publish(source, ["r1", "r3"]))
    await alt("KeyJ")
    expect(title()).toBe("Row 3")
  })

  it("saves a title still being typed when it steps", async () => {
    mount()
    await open("r1")
    const field = panel()!.querySelector<HTMLElement>("h1")!
    act(() => {
      field.focus()
      field.textContent = "Renamed"
    })
    await alt("KeyJ", field)
    expect(title()).toBe("Row 2")
    expect(harness.writesTo(/\/notes\/r1\/title$/)[0].body).toEqual({ title: "Renamed" })
    expect(harness.host.querySelector('[data-row-id="r1"]')!.textContent).toContain("Renamed")
  })

  it("undoes with focus on the peek itself", async () => {
    mount()
    await open("r1")
    const field = panel()!.querySelector<HTMLElement>("h1")!
    act(() => {
      field.focus()
      field.textContent = "Renamed"
    })
    key(field, "Enter")
    await settle()
    expect(document.activeElement).toBe(panel())
    key(panel()!, "z", { ctrlKey: true })
    await settle()
    expect(title()).toBe("Row 1")
  })

  it("takes the keys again when another row is opened over the first", async () => {
    mount()
    await open("r1")
    const grid = harness.host.querySelector<HTMLElement>("[role='grid']")!
    act(() => grid.focus())
    await open("r2")
    expect(document.activeElement).toBe(panel())
  })

  it("steps from a value on a Mac, where Option types a character", async () => {
    platform.mac = true
    mount({ ...table, visible: ["title", "tx"] }, [...properties, { id: "tx", name: "Note", type: "text" }])
    await open("r1")
    const value = panel()!.querySelector<HTMLElement>('[data-value-control="tx"]')!
    act(() => value.focus())
    key(value, "∆", { altKey: true, code: "KeyJ" })
    await settle()
    expect(title()).toBe("Row 2")
    expect(harness.writesTo(/\/cells$/)).toHaveLength(0)
  })

  it("opens the full page on Ctrl+Enter", async () => {
    mount()
    await open("r3")
    key(panel()!, "Enter", { ctrlKey: true })
    expect(navigate).toHaveBeenCalledWith("notes", "r3")
    expect(panel()).toBeNull()
  })

  it("has no previous and next for a page opened from somewhere else", async () => {
    mount()
    act(() => openNoteInPeek("r1"))
    await settle()
    expect(panel()).not.toBeNull()
    expect(button("Next page")).toBeUndefined()
    expect((await alt("KeyJ")).defaultPrevented).toBe(false)
  })
})
