// @vitest-environment jsdom

/** Ctrl+Z after focus fell to the page body, and the history keys stopping at the table. */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { DatabaseDto, DatabaseRowDto } from "@/api/types"
import { useI18nStore } from "@/i18n/store"
import { useToastStore } from "@/stores/toast"

import { databaseKey, databaseRowsKey, rowFromDto } from "../api"
import { entriesForTests, resetHistoryForTests } from "../history"
import { resetRowsCacheForTests } from "../rows-cache"
import { DatabaseView } from "./DatabaseView"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const STAMP = "2026-12-05T08:00:00.0000000+00:00"
const database = {
  id: "db",
  title: "Reading list",
  placement: "inline",
  hostNoteId: "host",
  isLive: true,
  properties: [
    { id: "title", name: "Name", type: "title" },
    { id: "done", name: "Done", type: "check" },
  ],
  views: [{ id: "v1", name: "All", layout: "table", order: "a" }],
  createdAt: STAMP,
  updatedAt: STAMP,
} as DatabaseDto
const row: DatabaseRowDto = { noteId: "r1", title: "Row 1", emoji: null, createdAt: STAMP, modifiedAt: null, updatedAt: STAMP, sortKey: "000001", values: {}, held: false }
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } })

let root: Root | null = null
let client: QueryClient
let note: HTMLElement
let asked: string[]
let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  useI18nStore.setState({ language: "en", bundle: { NotesEditor: { DatabaseViews: "Views", DatabaseViewTable: "Table" } } })
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } })
  asked = []
  note = document.createElement("div")
  note.className = "ProseMirror"
  note.addEventListener("beforeinput", (event) => {
    asked.push((event as InputEvent).inputType)
    event.preventDefault()
  })
  document.body.appendChild(note)
  fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const target = String(url)
    if (init?.method === "PUT" && target.endsWith("/rows/r1/cells")) {
      return Promise.resolve(json({ ...row, values: { done: { t: "check", v: true } }, previous: [{ noteId: "r1", propertyId: "done", value: null }] }))
    }
    if (init?.method === "POST" && target.endsWith("/cells/batch")) return Promise.resolve(json({ rows: [row], created: [], previous: [], skipped: [] }))
    return Promise.resolve(new Response(null, { status: 204 }))
  })
  vi.stubGlobal("fetch", fetchMock)
  client.setQueryData(databaseKey("db"), database)
  client.setQueryData(databaseRowsKey("db"), [rowFromDto(row)])
  const host = document.createElement("div")
  note.appendChild(host)
  root = createRoot(host)
  act(() =>
    root!.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <DatabaseView databaseId="db" editable />
        </QueryClientProvider>
      </StrictMode>,
    ),
  )
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  client.clear()
  resetRowsCacheForTests()
  resetHistoryForTests()
  vi.unstubAllGlobals()
  useI18nStore.setState({ bundle: {} })
  useToastStore.setState({ toasts: [] })
  for (const child of [...document.body.children]) child.remove()
})

const grid = () => note.querySelector<HTMLElement>('[role="grid"]')!
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
const undoCalls = () => (fetchMock.mock.calls as [string, RequestInit | undefined][]).filter(([url]) => String(url).endsWith("/cells/batch")).length

function press(target: Element) {
  act(() => {
    target.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }))
  })
}

function key(target: Element, name: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ctrlKey: true, ...init })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}

async function tickTheBox() {
  const cell = note.querySelector<HTMLElement>('[data-row-id="r1"] [data-column-id="done"]')!
  press(cell)
  act(() => {
    cell.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }))
    grid().focus()
  })
  key(grid(), " ", { ctrlKey: false })
  await settle()
  act(() => grid().blur())
  expect(entriesForTests("db").undo).toHaveLength(1)
}

describe("Ctrl+Z with focus on the body", () => {
  it("undoes in the database that was last used", async () => {
    await tickTheBox()
    expect(key(document.body, "z").defaultPrevented).toBe(true)
    await settle()
    expect(undoCalls()).toBe(1)
  })

  it("undoes after a press on a handle, which leaves focus in the note", async () => {
    await tickTheBox()
    note.tabIndex = 0
    act(() => note.focus())
    press(note.querySelector("[data-database-state]")!)
    expect(document.activeElement).toBe(document.body)
    expect(key(document.activeElement!, "z").defaultPrevented).toBe(true)
    await settle()
    expect(undoCalls()).toBe(1)
  })

  it("is left alone once something else was pressed", async () => {
    await tickTheBox()
    const elsewhere = document.body.appendChild(document.createElement("button"))
    press(elsewhere)
    expect(key(document.body, "z").defaultPrevented).toBe(false)
    await settle()
    expect(undoCalls()).toBe(0)
  })

  it("undoes after a click on the empty page", async () => {
    await tickTheBox()
    press(document.body.appendChild(document.createElement("div")))
    expect(key(document.body, "z").defaultPrevented).toBe(true)
    await settle()
    expect(undoCalls()).toBe(1)
  })

  it("lets go for a dialog that is not a confirm of its own", async () => {
    await tickTheBox()
    const settings = document.body.appendChild(document.createElement("div"))
    settings.setAttribute("role", "dialog")
    press(settings)
    expect(key(document.body, "z").defaultPrevented).toBe(false)
  })

  it("keeps the database after a press in a confirm dialog", async () => {
    await tickTheBox()
    const confirm = document.body.appendChild(document.createElement("div"))
    confirm.setAttribute("role", "dialog")
    confirm.setAttribute("data-app-dialog", "")
    press(confirm)
    expect(key(document.body, "z").defaultPrevented).toBe(true)
  })

  it("keeps the database after a press in a menu or on a toast", async () => {
    await tickTheBox()
    const toasts = document.body.appendChild(document.createElement("div"))
    toasts.setAttribute("data-toast-region", "")
    press(toasts)
    expect(key(document.body, "z").defaultPrevented).toBe(true)
  })
})

describe("an empty database history", () => {
  it.each([
    ["z", {}],
    ["z", { shiftKey: true }],
    ["y", {}],
  ])("keeps Ctrl+%s %o from the note", (name, init) => {
    const outside = vi.fn()
    note.addEventListener("keydown", outside)
    press(grid())
    act(() => grid().focus())
    expect(key(grid(), name, init).defaultPrevented).toBe(true)
    expect(outside).not.toHaveBeenCalled()
    expect(asked).toEqual([])
    expect(undoCalls()).toBe(0)
  })

  it("keeps the keys when focus fell to the body", () => {
    press(grid())
    expect(key(document.body, "z").defaultPrevented).toBe(true)
    expect(asked).toEqual([])
  })

  it("leaves a key typed in the note to the note", () => {
    press(note)
    const outside = vi.fn()
    note.addEventListener("keydown", outside)
    expect(key(note, "z").defaultPrevented).toBe(false)
    expect(outside).toHaveBeenCalledTimes(1)
  })
})

describe("the browser's own undo while a field in the table has focus", () => {
  const browserUndo = (target: Element, inputType = "historyUndo") => {
    const event = new InputEvent("beforeinput", { inputType, bubbles: true, cancelable: true })
    act(() => {
      target.dispatchEvent(event)
    })
    return event
  }
  const fieldInTable = () => {
    const field = note.querySelector('[role="grid"]')!.appendChild(document.createElement("input"))
    press(field)
    act(() => field.focus())
    return field
  }

  it.each(["historyUndo", "historyRedo"])("keeps %s aimed at the note from running", (inputType) => {
    fieldInTable()
    expect(browserUndo(note, inputType).defaultPrevented).toBe(true)
    expect(asked).toEqual([])
  })

  it("leaves the field its own history", () => {
    expect(browserUndo(fieldInTable()).defaultPrevented).toBe(true)
    expect(asked).toEqual(["historyUndo"])
  })

  it("leaves the note's history alone once the note was pressed", () => {
    fieldInTable()
    press(note)
    browserUndo(note)
    expect(asked).toEqual(["historyUndo"])
  })
})
