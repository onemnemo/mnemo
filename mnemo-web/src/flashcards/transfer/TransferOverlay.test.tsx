// @vitest-environment jsdom

import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { useTransfer } from "./store"
import { TransferOverlay } from "./TransferOverlay"

vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}))

vi.mock("./api", () => ({
  useTransferFormatsQuery: () => ({ data: undefined, isSuccess: false, isError: false }),
  discardUpload: vi.fn(),
  runExport: vi.fn(),
  runImport: vi.fn(),
  uploadTransferFile: vi.fn(),
}))

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string) => key,
}))

vi.mock("@/stores/toast", () => ({
  toast: { warning: vi.fn(), info: vi.fn(), success: vi.fn() },
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// The first import of the dialog chunk can exceed the default timeout.
beforeAll(async () => {
  await import("./TransferDialog")
}, 30000)

let container: HTMLElement
let root: Root

beforeEach(() => {
  vi.clearAllMocks()
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  useTransfer.setState({ target: null })
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function mount(node: ReactNode): void {
  act(() => root.render(node))
}

async function settle(): Promise<void> {
  await act(async () => {
    await import("./TransferDialog")
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

describe("TransferOverlay gate", () => {
  it("renders nothing until the store holds a target", () => {
    mount(<TransferOverlay />)

    expect(container.innerHTML).toBe("")
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it("shows the loading shell at a bounded height, not a fixed one", () => {
    act(() => useTransfer.getState().open({ direction: "import", scope: null }))
    mount(<TransferOverlay />)

    const shell = [...document.querySelectorAll("div")].find((el) => el.className.includes("86vh"))
    expect(shell, "the loading shell is not on screen").not.toBeUndefined()
    expect(shell!.className.split(/\s+/)).toContain("max-h-[86vh]")
  })

  it("mounts the dialog's lazily-loaded content once a target is set", async () => {
    act(() => useTransfer.getState().open({ direction: "import", scope: null }))
    mount(<TransferOverlay />)
    await settle()

    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
    expect(document.body.textContent).toContain("TransferImportTab")
  })
})
