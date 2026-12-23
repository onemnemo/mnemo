// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ApiError } from "@/api/client"
import { notifySubscribers, resetSubscribersForTests } from "@/events/subscribers"
import { useI18nStore } from "@/i18n/store"
import { libraryKey } from "@/library/keys"
import { useToastStore } from "@/stores/toast"

const api = vi.hoisted(() => ({
  uploadCsv: vi.fn(),
  importCsv: vi.fn(),
  cancelCsvImport: vi.fn(),
  CSV_IMPORT_PROGRESS_EVENT: "database-import-progress",
}))
vi.mock("./api", () => api)
const router = vi.hoisted(() => ({ navigate: vi.fn() }))
vi.mock("@/app/router", () => router)

const { ImportCsvOverlay } = await import("./ImportCsvDialog")
const { useCsvImport } = await import("./store")

const upload = {
  uploadId: "u1",
  fileName: "Books.csv",
  rowCount: 4,
  columns: [
    { name: "Title", type: "title" },
    { name: "Pages", type: "number" },
  ],
  warnings: ["CsvRaggedRows"],
}

let root: Root | null = null

function renderDialog() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  root = createRoot(document.body.appendChild(document.createElement("div")))
  act(() =>
    root!.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <ImportCsvOverlay />
        </QueryClientProvider>
      </StrictMode>,
    ),
  )
}

const tick = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
async function until(check: () => boolean): Promise<void> {
  const deadline = performance.now() + 5000
  while (performance.now() < deadline) {
    if (check()) return
    await tick()
  }
  throw new Error("The condition never held.")
}

const hasText = (text: string) => document.body.textContent?.includes(text) ?? false

function button(label: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === label)
  if (!found) throw new Error(`No button ${label}`)
  return found
}

function chooseFile() {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
  Object.defineProperty(input, "files", { value: [new File(["Title\nA"], "Books.csv", { type: "text/csv" })], configurable: true })
  act(() => input.dispatchEvent(new Event("change", { bubbles: true })))
}

beforeEach(() => {
  useToastStore.setState({ toasts: [] })
  useI18nStore.setState({ bundle: {} })
  useCsvImport.setState({ target: { folderId: "f1" } })
  api.cancelCsvImport.mockResolvedValue(undefined)
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.innerHTML = ""
  vi.restoreAllMocks()
  vi.clearAllMocks()
  resetSubscribersForTests()
})

describe("ImportCsvDialog", () => {
  it("shows the columns, imports into the folder and opens the new page", async () => {
    api.uploadCsv.mockResolvedValue(upload)
    api.importCsv.mockResolvedValue({ databaseId: "db", hostNoteId: "host", rowCount: 4, warnings: [] })
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries")
    renderDialog()

    chooseFile()
    await until(() => hasText("Pages"))
    expect(hasText("CsvRaggedRows")).toBe(true)
    expect(document.querySelector<HTMLInputElement>('input:not([type="file"])')!.value).toBe("Books")
    act(() => button("DatabaseCsvImport").click())

    await until(() => router.navigate.mock.calls.length > 0)
    expect(router.navigate).toHaveBeenCalledWith("notes", "host")
    expect(invalidate).toHaveBeenCalledWith({ queryKey: libraryKey })
    expect(api.importCsv).toHaveBeenCalledWith({ uploadId: "u1", folderId: "f1", title: "Books" })
    expect(useCsvImport.getState().target).toBeNull()
    expect(api.cancelCsvImport).not.toHaveBeenCalled()
  })

  it("shows progress and cancels a running import", async () => {
    api.uploadCsv.mockResolvedValue(upload)
    let reject: (error: unknown) => void = () => {}
    api.importCsv.mockReturnValue(new Promise((_resolve, fail) => (reject = fail)))
    renderDialog()

    chooseFile()
    await until(() => hasText("Pages"))
    act(() => button("DatabaseCsvImport").click())
    act(() => notifySubscribers({ type: "database-import-progress", data: { importId: "u1", phase: "writing", done: 3, total: 5 } }))
    await until(() => hasText("DatabaseCsvImporting"))
    expect(document.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("50")
    act(() => button("Cancel").click())

    expect(api.cancelCsvImport).toHaveBeenCalledWith("u1")
    await act(async () => reject(new ApiError("cancelled", 409, "import_cancelled")))
    await until(() => useCsvImport.getState().target === null)
    expect(useToastStore.getState().toasts.map((toast) => toast.title)).toEqual(["DatabaseCsvCancelled"])
    expect(router.navigate).not.toHaveBeenCalled()
  })

  it("drops the upload when the dialog closes before importing", async () => {
    api.uploadCsv.mockResolvedValue(upload)
    renderDialog()

    chooseFile()
    await until(() => hasText("Pages"))
    act(() => root!.unmount())
    root = null

    expect(api.cancelCsvImport).toHaveBeenCalledWith("u1")
  })

  it("drops an upload that finishes after the dialog closed", async () => {
    let finish: (value: typeof upload) => void = () => {}
    api.uploadCsv.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    renderDialog()

    chooseFile()
    await until(() => hasText("DatabaseCsvReading"))
    act(() => root!.unmount())
    root = null
    await act(async () => finish(upload))

    expect(api.cancelCsvImport).toHaveBeenCalledWith("u1")
    expect(useToastStore.getState().toasts).toEqual([])
  })

  it("says sync is on when the host refuses the upload for that reason", async () => {
    api.uploadCsv.mockRejectedValue(new ApiError("sync", 403, "databases_sync_on"))
    renderDialog()

    chooseFile()
    await until(() => useToastStore.getState().toasts.length > 0)

    const [toast] = useToastStore.getState().toasts
    expect(toast.title).toBe("DatabaseSyncOnToast")
    expect(toast.description).toBeUndefined()
  })

  it("says sync is on when the host refuses the import for that reason", async () => {
    api.uploadCsv.mockResolvedValue(upload)
    api.importCsv.mockRejectedValue(new ApiError("sync", 403, "databases_sync_on"))
    renderDialog()

    chooseFile()
    await until(() => hasText("Pages"))
    act(() => button("DatabaseCsvImport").click())
    await until(() => useToastStore.getState().toasts.length > 0)

    expect(useToastStore.getState().toasts.map((toast) => toast.title)).toEqual(["DatabaseSyncOnToast"])
  })
})
