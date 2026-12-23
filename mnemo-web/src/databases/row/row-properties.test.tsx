// @vitest-environment jsdom

/** The values on a row's page under StrictMode with the real English strings: drawing, editing, keys, undo and the property menu. */

import { act } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { DatabaseView } from "../table/DatabaseView"
import { databaseRowKey, rowFromDto } from "../api"
import { entriesForTests } from "../history"
import { button, click, found, key, menuItem, pointer, rowDto, settle, ViewHarness } from "../layout/view-test-support"
import { RowProperties } from "./RowProperties"

const hoisted = vi.hoisted(() => ({ undo: vi.fn(), external: vi.fn() }))
vi.mock("@/trash/undo", () => ({ useUndoDelete: () => hoisted.undo }))
vi.mock("@/lib/external", async (original) => ({ ...(await original<typeof import("@/lib/external")>()), openExternally: hoisted.external }))
vi.mock("@/keybinds/chord", async (original) => ({ ...(await original<typeof import("@/keybinds/chord")>()), isMac: false }))

const properties = [
  { id: "title", name: "Name", type: "title" },
  { id: "qty", name: "Pages", type: "number" },
  { id: "note", name: "Notes", type: "text" },
  { id: "st", name: "Status", type: "select", config: { options: [{ id: "o1", name: "Reading" }, { id: "o2", name: "Done" }] } },
  { id: "own", name: "Owned", type: "check" },
  { id: "web", name: "Site", type: "url" },
  { id: "gone", name: "Old", type: "text", deleted: true },
]
const view = { id: "v1", name: "All", layout: "table", order: "a", visible: ["title", "qty"] }
const rows = [
  rowDto(1, { qty: { t: "number", v: 4 }, st: { t: "select", v: "o1" }, note: { t: "text", v: "Line one\nline two" }, web: { t: "url", v: "https://example.com" } }),
  rowDto(2),
]

let harness: ViewHarness

beforeEach(() => {
  harness = new ViewHarness()
  hoisted.undo.mockClear()
  hoisted.external.mockClear()
})
afterEach(() => harness.dispose())

function mount(noteId = "r1", options: { editable?: boolean; rows?: typeof rows } = {}) {
  harness.mount([view], { rows: options.rows ?? rows, props: properties, ui: <RowProperties databaseId="db" noteId={noteId} editable={options.editable ?? true} /> })
}

const line = (id: string) => harness.host.querySelector<HTMLElement>(`[data-row-property="${id}"]`)!
const control = (id: string) => {
  const found = line(id).querySelector<HTMLElement>("[data-value-control]")!
  return found instanceof HTMLButtonElement ? found : found.querySelector("button")!
}
const field = () => document.querySelector<HTMLTextAreaElement | HTMLInputElement>("textarea, [role='menu'] input")!
const type = (text: string) =>
  act(() => {
    const input = field()
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input) as object, "value")!.set!.call(input, text)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })

describe("values on a row's page", () => {
  it.each([true, false])("shows a property's description beside its name, editable %s", (editable) => {
    const described = properties.map((property) => (property.id === "qty" ? { ...property, description: "Without the index" } : property))
    harness.mount([view], { rows, props: described, ui: <RowProperties databaseId="db" noteId="r1" editable={editable} /> })
    const tip = line("qty").querySelector('button[aria-label="Description"]')!
    expect(document.getElementById(tip.getAttribute("aria-describedby")!)!.textContent).toBe("Without the index")
    expect(line("note").querySelector('button[aria-label="Description"]')).toBeNull()
  })

  it("lists every property but the title and deleted ones, with the full text of a value", () => {
    mount()
    expect([...harness.host.querySelectorAll<HTMLElement>("[data-row-property]")].map((el) => el.dataset.rowProperty)).toEqual(["qty", "note", "st", "own", "web"])
    expect(line("note").textContent).toContain("Line one\nline two")
    expect(line("st").textContent).toContain("Reading")
  })

  it("says Empty for a property without a value", () => {
    mount("r2")
    expect(line("qty").textContent).toContain("Empty")
    expect(line("st").textContent).toContain("Empty")
  })

  it("writes a typed value on Enter, gives focus back and undoes it on Ctrl+Z", async () => {
    mount()
    click(control("qty"))
    await settle()
    type("12")
    key(field(), "Enter")
    await settle()
    expect(harness.writesTo(/\/cells$/).map((call) => call.body)).toEqual([{ set: { qty: { t: "number", v: 12 } } }])
    expect(line("qty").textContent).toContain("12")
    expect(document.activeElement).toBe(control("qty"))
    expect(entriesForTests("db").undo).toHaveLength(1)

    const event = key(control("qty"), "z", { ctrlKey: true })
    await settle()
    expect(event.defaultPrevented).toBe(true)
    expect(line("qty").textContent).toContain("4")
    expect(line("qty").textContent).not.toContain("12")
  })

  it("starts a field with the character typed on a value, and clears a value on Delete", async () => {
    mount()
    act(() => control("note").focus())
    key(control("note"), "h")
    await settle()
    expect(field().value).toBe("h")
    key(field(), "Enter")
    await settle()
    key(control("note"), "Delete")
    await settle()
    expect(harness.writesTo(/\/cells$/)[1].body).toEqual({ clear: ["note"] })
  })

  it("leaves the Return that confirms a conversion to the input method", async () => {
    mount()
    act(() => control("note").focus())
    key(control("note"), "Enter", { keyCode: 229 })
    await settle()
    expect(document.querySelector("textarea")).toBeNull()
  })

  it("moves between values with the arrows", () => {
    mount()
    act(() => control("note").focus())
    key(control("note"), "ArrowDown")
    expect(document.activeElement).toBe(control("st"))
    key(control("st"), "ArrowDown")
    expect(document.activeElement).toBe(control("own"))
    key(control("own"), "ArrowUp")
    expect(document.activeElement).toBe(control("st"))
  })

  it("picks an option from the table's menu", async () => {
    mount()
    click(control("st"))
    await settle()
    const done = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) => el.textContent?.startsWith("Done"))!
    pointer(done, "pointerdown")
    click(done)
    await settle()
    expect(harness.writesTo(/\/cells$/)[0].body).toEqual({ set: { st: { t: "select", v: "o2" } } })
  })

  it("ticks a checkbox in one click", async () => {
    mount()
    click(control("own"))
    await settle()
    expect(harness.writesTo(/\/cells$/)[0].body).toEqual({ set: { own: { t: "check", v: true } } })
  })

  it("opens a link from its text and its button, and edits it from the space around it", async () => {
    mount()
    click(line("web").querySelector("[data-cell-link]")!)
    click(button("Open link")!)
    expect(hoisted.external).toHaveBeenCalledTimes(2)
    expect(document.querySelector("textarea")).toBeNull()
    click(control("web"))
    await settle()
    expect(field().value).toBe("https://example.com")
  })

  it("takes no edits for a row in the trash", async () => {
    mount("r1", { rows: [{ ...rows[0], held: true }] })
    expect(harness.host.querySelectorAll("[data-value-control]").length).toBe(1)
    expect(button("Add property")).toBeUndefined()
    click(line("qty").querySelector("div")!)
    await settle()
    expect(document.querySelector("textarea")).toBeNull()
    expect(control("own").hasAttribute("disabled")).toBe(true)
  })

  it("shows nothing when the note is not a row any more", async () => {
    mount("r7")
    await settle()
    expect(harness.host.textContent).toBe("")
  })

  it("offers to read again when the row could not be read", async () => {
    mount("r7")
    harness.fetchMock.mockImplementation(() => Promise.resolve(new Response("{}", { status: 500 })))
    act(() => void harness.client.resetQueries({ queryKey: databaseRowKey("db", "r7") }))
    await settle()
    await settle()
    expect(harness.host.textContent).toContain("Couldn’t load properties")
    expect(button("Try again")).toBeDefined()
  })
})

describe("the property menu on a row's page", () => {
  const openMenu = (id: string) => {
    const label = line(id).querySelector<HTMLElement>("[aria-haspopup='menu']")!
    act(() => label.focus())
    key(label, "Enter")
  }

  it("renames a property when the menu closes", async () => {
    mount()
    openMenu("qty")
    await settle()
    type("Length")
    key(document.querySelector<HTMLInputElement>("[role='menu'] input")!, "Enter")
    await settle()
    expect(harness.writesTo(/\/properties\/qty$/)[0].body).toEqual({ set: { name: "Length" } })
  })

  it("counts the values a new type would empty over all rows, not only this one", async () => {
    mount("r2", { rows: [rowDto(1, { note: { t: "text", v: "words" } }), rowDto(2)] })
    openMenu("note")
    await settle()
    const change = menuItem("Change type")!
    act(() => change.focus())
    key(change, "ArrowRight")
    await settle()
    click(menuItem("Number")!)
    await settle()
    expect(document.querySelector("[role='dialog'], [role='alertdialog']")?.textContent).toContain("1")
    expect(harness.writesTo(/\/properties\//)).toEqual([])
  })

  it("copies a property into the view that was open last", async () => {
    mount()
    openMenu("note")
    await settle()
    click(menuItem("Duplicate")!)
    await settle()
    expect(harness.writesTo(/\/properties\/note\/duplicate$/)[0].body).toEqual({ name: "Notes (1)", viewId: "v1" })
  })

  it("adds a property and puts the focus on its value", async () => {
    mount()
    click(button("Add property")!)
    await settle()
    const item = [...document.querySelectorAll<HTMLElement>("[role='option'], [role='menuitem'], button")].find((el) => el.textContent?.trim() === "Text")!
    pointer(item, "pointerdown")
    click(item)
    await settle()
    expect(harness.writesTo(/\/properties$/)[0].body).toMatchObject({ type: "text", viewId: "v1" })
    await found("The focused value", () => (document.activeElement === control("pnew") ? document.activeElement : null))
  })
})

describe("a row open in a table and on its page", () => {
  it("shows an edit made on the page in the table", async () => {
    harness.mount([view], {
      rows,
      props: properties,
      ui: (
        <>
          <DatabaseView databaseId="db" editable />
          <RowProperties databaseId="db" noteId="r1" editable />
        </>
      ),
    })
    click(control("qty"))
    await settle()
    type("77")
    key(field(), "Enter")
    await settle()
    expect(harness.host.querySelector("[role='grid']")!.textContent).toContain("77")
  })

  it("keeps the row of a page whose row went to the trash", () => {
    mount()
    act(() => harness.client.setQueryData(databaseRowKey("db", "r1"), rowFromDto({ ...rows[0], held: true })))
    expect(line("qty").textContent).toContain("4")
  })
})
