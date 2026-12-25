// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { pdfDatabaseViews } from "@/databases/export/pdf-views"
import { noteKey } from "@/notes/api"
import { registerOpenNote } from "@/notes/save/open-note"

import { NotePdfExport } from "./NotePdfExport"
import * as api from "./api"

vi.mock("./api", () => ({
  fetchNotePdfPreview: vi.fn(async () => new ArrayBuffer(0)),
  saveNotePdf: vi.fn(async () => ({ status: "saved", path: "C:/out/a.pdf" })),
  fetchNotePdfHeader: vi.fn(async () => ({ headerFields: [], skipFirstPage: false })),
  saveNotePdfHeader: vi.fn(async () => ({ headerFields: [], skipFirstPage: false })),
}))

vi.mock("@/api/export-file", () => ({
  announceExport: vi.fn(() => true),
  chooseExportTarget: vi.fn(),
  exportSaveOptions: vi.fn(() => ({})),
  fetchExportFolders: vi.fn(async () => ({ available: false, folders: [] })),
}))

vi.mock("@/databases/export/pdf-views", async (original) => ({
  ...(await original<typeof import("@/databases/export/pdf-views")>()),
  pdfDatabaseViews: vi.fn(async () => ({ db: { rowIds: ["r3", "r2"], propertyIds: ["title", "qty"] } })),
}))
vi.mock("./components/PdfPreview", () => ({ PdfPreview: () => <div /> }))
vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
vi.mock("@/stores/toast", () => ({ toast: { warning: vi.fn(), info: vi.fn(), success: vi.fn() } }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root
let client: QueryClient
const onClose = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(api.fetchNotePdfHeader).mockResolvedValue({ headerFields: [], skipFirstPage: false })
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(noteKey("n1"), { blocks: [] })
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

async function mount(): Promise<void> {
  await act(async () => {
    root.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <NotePdfExport target={{ noteId: "n1", title: "My note" }} onClose={onClose} />
        </QueryClientProvider>
      </StrictMode>,
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

const q = (selector: string) => document.querySelector<HTMLElement>(selector)

function tab(label: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>('[role="tablist"][aria-label="PdfTabsLabel"] [role="tab"]')].find(
    (el) => el.textContent === label,
  )
  if (!found) throw new Error(`no tab ${label}`)
  return found
}

function button(label: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>("button")].find(
    (el) => el.textContent?.startsWith(label) === true || el.getAttribute("aria-label") === label,
  )
  if (!found) throw new Error(`no button ${label}`)
  return found
}

async function click(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.click()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function type(el: HTMLInputElement, value: string): Promise<void> {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
    setter.call(el, value)
    el.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

const inputs = () => [...document.querySelectorAll<HTMLInputElement>('input[aria-label="PdfHeaderText"]')]

describe("tabs", () => {
  it("shows one labelled panel at a time and remembers it while the dialog is open", async () => {
    await mount()
    expect(q('[role="group"][aria-label="PdfTabPage"]')).not.toBeNull()
    expect(q('[role="group"][aria-label="PdfTabContent"]')).toBeNull()

    await click(tab("PdfTabContent"))
    expect(q('[role="group"][aria-label="PdfTabContent"]')).not.toBeNull()
    expect(q('[role="group"][aria-label="PdfTabPage"]')).toBeNull()
    expect(tab("PdfTabContent").getAttribute("aria-selected")).toBe("true")
  })

  it("moves focus between tabs with the arrow keys and leaves the panel until one is chosen", async () => {
    await mount()
    await act(async () => {
      tab("PdfTabPage").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
    })
    expect(document.activeElement).toBe(tab("PdfTabHeaderFooter"))
    expect(q('[role="group"][aria-label="PdfTabPage"]')).not.toBeNull()
  })

  it("lists the tabs in the order Page, Header and footer, Content", async () => {
    await mount()
    const order = [...document.querySelectorAll('[role="tablist"] [role="tab"]')].map((el) => el.textContent)
    expect(order).toEqual(["PdfTabPage", "PdfTabHeaderFooter", "PdfTabContent"])
  })
})

describe("orientation", () => {
  it("is one tab stop and moves with the arrow keys", async () => {
    await mount()
    const radios = () => [...document.querySelectorAll<HTMLElement>('[role="radiogroup"][aria-label="PdfOrientation"] [role="radio"]')]
    expect(radios().map((r) => `${r.getAttribute("aria-checked")}:${r.tabIndex}`)).toEqual(["true:0", "false:-1"])
    await act(async () => {
      radios()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
    })
    expect(radios().map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "true"])
    expect(document.activeElement).toBe(radios()[1])
  })
})

describe("header fields", () => {
  it("starts from the header remembered for the note", async () => {
    vi.mocked(api.fetchNotePdfHeader).mockResolvedValue({
      headerFields: [{ text: "Biology", position: "right" }],
      skipFirstPage: true,
    })
    await mount()
    await click(tab("PdfTabHeaderFooter"))
    expect(api.fetchNotePdfHeader).toHaveBeenCalledWith("n1", expect.anything())
    expect(inputs().map((i) => i.value)).toEqual(["Biology"])
  })

  it("disables a position another field uses and gives new rows the first free one", async () => {
    await mount()
    await click(tab("PdfTabHeaderFooter"))
    await click(button("PdfHeaderAddField"))
    await click(button("PdfHeaderAddField"))

    const groups = [...document.querySelectorAll<HTMLElement>('[role="radiogroup"][aria-label="PdfHeaderPosition"]')]
    expect(groups).toHaveLength(2)
    const state = (group: HTMLElement) =>
      [...group.querySelectorAll<HTMLButtonElement>("button")].map((b) => `${b.getAttribute("aria-checked")}:${b.disabled}`)
    expect(state(groups[0])).toEqual(["true:false", "false:true", "false:false"])
    expect(state(groups[1])).toEqual(["false:true", "true:false", "false:false"])
  })

  it("stops offering Add field at three", async () => {
    await mount()
    await click(tab("PdfTabHeaderFooter"))
    for (let i = 0; i < 3; i++) await click(button("PdfHeaderAddField"))
    expect(inputs()).toHaveLength(3)
    expect(() => button("PdfHeaderAddField")).toThrow()
  })
})

describe("remembering the header", () => {
  async function enterHeader(): Promise<void> {
    await click(tab("PdfTabHeaderFooter"))
    await click(button("PdfHeaderAddField"))
    await type(inputs()[0], "Biology 101")
  }

  it("writes the header once the PDF is saved", async () => {
    await mount()
    await enterHeader()
    expect(api.saveNotePdfHeader).not.toHaveBeenCalled()

    await click(button("PdfExportPickerTitle"))
    expect(api.saveNotePdfHeader).toHaveBeenCalledWith("n1", {
      headerFields: [{ text: "Biology 101", position: "left" }],
      skipFirstPage: false,
    })
  })

  it("writes nothing when the dialog is cancelled", async () => {
    await mount()
    await enterHeader()
    await click(button("Cancel"))
    expect(api.saveNotePdfHeader).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  it("after a failed read starts empty and still writes what was entered on Save", async () => {
    vi.mocked(api.fetchNotePdfHeader).mockRejectedValue(new Error("offline"))
    await mount()
    await enterHeader()
    await click(button("PdfExportPickerTitle"))
    expect(api.saveNotePdfHeader).toHaveBeenCalledWith("n1", {
      headerFields: [{ text: "Biology 101", position: "left" }],
      skipFirstPage: false,
    })
  })

  it("after a failed read writes nothing on Cancel, or on Save with no header entered", async () => {
    vi.mocked(api.fetchNotePdfHeader).mockRejectedValue(new Error("offline"))
    await mount()
    await enterHeader()
    await click(button("Cancel"))
    expect(api.saveNotePdfHeader).not.toHaveBeenCalled()

    act(() => root.unmount())
    root = createRoot(container)
    await mount()
    await click(button("PdfExportPickerTitle"))
    expect(api.saveNotePdfHeader).not.toHaveBeenCalled()
  })
})

describe("a note that is open with unsaved text", () => {
  it("is saved before the first preview and before Save can be pressed", async () => {
    let stored: () => void = () => undefined
    const pending = new Promise<void>((resolve) => (stored = resolve))
    const unregister = registerOpenNote("n1", () => pending)
    const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)))

    try {
      await mount()
      await wait(400)
      expect(api.fetchNotePdfPreview).not.toHaveBeenCalled()
      expect(button("PdfExportPickerTitle").hasAttribute("disabled")).toBe(true)

      stored()
      await wait(0)
      await wait(400)
      expect(api.fetchNotePdfPreview).toHaveBeenCalled()
      expect(button("PdfExportPickerTitle").hasAttribute("disabled")).toBe(false)
    } finally {
      unregister()
    }
  })
})

describe("databases on the page", () => {
  it("keeps Save off until the views of the databases are read", async () => {
    client.setQueryData(noteKey("n1"), { blocks: [{ type: "Database", payload: { kind: "database", databaseId: "db" } }] })
    let resolve: (views: Awaited<ReturnType<typeof pdfDatabaseViews>>) => void = () => undefined
    const pending = new Promise<Awaited<ReturnType<typeof pdfDatabaseViews>>>((done) => (resolve = done))
    vi.mocked(pdfDatabaseViews).mockImplementation(() => pending)

    try {
      await mount()
      expect(button("PdfExportPickerTitle").hasAttribute("disabled")).toBe(true)

      await act(async () => resolve({}))
      expect(button("PdfExportPickerTitle").hasAttribute("disabled")).toBe(false)
    } finally {
      vi.mocked(pdfDatabaseViews).mockImplementation(async () => ({ db: { rowIds: ["r3", "r2"], propertyIds: ["title", "qty"] } }))
    }
  })

  it("previews and saves the rows and columns of the view each database has open", async () => {
    client.setQueryData(noteKey("n1"), { blocks: [{ type: "Database", payload: { kind: "database", databaseId: "db" } }] })
    const shown = { db: { rowIds: ["r3", "r2"], propertyIds: ["title", "qty"] } }

    await mount()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400))
    })
    expect(pdfDatabaseViews).toHaveBeenCalledWith(client, ["db"], expect.any(String))
    expect(vi.mocked(api.fetchNotePdfPreview).mock.calls.at(-1)?.[4]).toEqual(shown)

    await click(button("PdfExportPickerTitle"))
    expect(vi.mocked(api.saveNotePdf).mock.calls.at(-1)?.[5]).toEqual(shown)
  })
})
