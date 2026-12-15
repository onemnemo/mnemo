// @vitest-environment jsdom

// PdfPreview is stubbed since importing it pulls in pdfjs-dist.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { NotePdfExportOverlay } from "./NotePdfExportOverlay"
import { useNotePdf } from "./store"

vi.mock("./api", () => ({
  fetchNotePdfPreview: vi.fn(async () => new ArrayBuffer(0)),
  saveNotePdf: vi.fn(),
  fetchNotePdfHeader: vi.fn(async () => ({ headerFields: [], skipFirstPage: false })),
  saveNotePdfHeader: vi.fn(async () => ({ headerFields: [], skipFirstPage: false })),
}))

vi.mock("./components/PdfPreview", () => ({
  PdfPreview: () => <div data-testid="pdf-preview-stub" />,
}))

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string) => key,
}))

vi.mock("@/stores/toast", () => ({
  toast: { warning: vi.fn(), info: vi.fn(), success: vi.fn() },
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// The first chunk load can exceed the default test timeout. This test sets its own budget.
beforeAll(async () => {
  await import("./NotePdfExport")
}, 30000)

let container: HTMLElement
let root: Root

beforeEach(() => {
  vi.clearAllMocks()
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  useNotePdf.setState({ target: null })
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function mount(node: ReactNode): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  act(() =>
    root.render(
      <StrictMode>
        <QueryClientProvider client={client}>{node}</QueryClientProvider>
      </StrictMode>,
    ),
  )
}

async function settle(): Promise<void> {
  await act(async () => {
    await import("./NotePdfExport")
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

describe("NotePdfExportOverlay gate", () => {
  it("renders nothing until the store holds a target", () => {
    mount(<NotePdfExportOverlay />)

    expect(container.innerHTML).toBe("")
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it("mounts the dialog's lazily-loaded content once a target is set", async () => {
    act(() => useNotePdf.getState().open({ noteId: "n1", title: "My note" }))
    mount(<NotePdfExportOverlay />)
    await settle()

    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
    expect(document.body.textContent).toContain("PdfExportTitle")
    expect(document.querySelector('[data-testid="pdf-preview-stub"]')).not.toBeNull()
  })
})
