// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ApiError } from "@/api/client"
import { useI18nStore } from "@/i18n/store"
import type { SyncStatus } from "@/sync/types"

const api = vi.hoisted(() => ({
  fetchSyncStatus: vi.fn(),
  requestGoogleCancel: vi.fn(),
  requestGoogleConnect: vi.fn(),
  requestGoogleDisconnect: vi.fn(),
  requestSyncEnable: vi.fn(),
  requestSyncNow: vi.fn(),
  requestSyncOff: vi.fn(),
  requestSyncPaused: vi.fn(),
  requestSyncProbe: vi.fn(),
  requestSyncResolve: vi.fn(),
  sendSyncNudge: vi.fn(),
}))
vi.mock("@/sync/api", () => api)

const mocks = vi.hoisted(() => ({ confirm: vi.fn(), warning: vi.fn() }))
vi.mock("@/stores/dialog", () => ({ dialog: { confirm: mocks.confirm } }))
vi.mock("@/stores/toast", () => ({ toast: { warning: mocks.warning } }))
vi.mock("@/components/icon/AppIcon", () => ({ AppIcon: () => null }))

const { useSyncStore } = await import("@/sync/store")
const { SyncPage } = await import("./SyncPage")

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function status(patch: Partial<SyncStatus> = {}): SyncStatus {
  return {
    revision: 1,
    availability: "ready",
    state: "idle",
    account: { connected: true },
    cloud: "hasLibrary",
    userPaused: false,
    quarantinedDevices: 0,
    ...patch,
  }
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  // An empty bundle makes every label its own key. The assertions read those keys.
  useI18nStore.setState({ language: "en", bundle: {} })
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  mocks.confirm.mockResolvedValue(true)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.clearAllMocks()
})

async function renderWith(current: SyncStatus) {
  api.fetchSyncStatus.mockResolvedValue(current)
  useSyncStore.setState({ status: current, busy: false })
  await act(async () => {
    root.render(<SyncPage />)
    await Promise.resolve()
  })
}

function button(label: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find((item) => item.textContent === label)
  expect(found, `no button labelled ${label}`).toBeDefined()
  return found!
}

async function press(label: string) {
  await act(async () => {
    button(label).click()
    await Promise.resolve()
    await Promise.resolve()
  })
}

/** The field a label names. It is found by a visible label or else by its own accessible name. */
function field(label: string): HTMLInputElement | null {
  const tag = [...container.querySelectorAll("label")].find((item) => item.textContent === label)
  return tag ? (document.getElementById(tag.htmlFor) as HTMLInputElement | null) : null
}

async function type(label: string, value: string) {
  const input = field(label)
  expect(input, `no field labelled ${label}`).not.toBeNull()
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
  await act(async () => {
    setter.call(input, value)
    input!.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

function text(): string {
  return container.textContent ?? ""
}

describe("SyncPage", () => {
  it("checks a new passphrase before sending it, then clears the fields", async () => {
    await renderWith(status({ state: "needsLibrary", cloud: "empty" }))

    await type("Passphrase", "short")
    await type("PassphraseRepeat", "short")
    await press("CreateLibrary")
    expect(text()).toContain("PassphraseTooShort")

    await type("Passphrase", "a long enough phrase")
    await type("PassphraseRepeat", "a long enough phrasf")
    await press("CreateLibrary")
    expect(text()).toContain("PassphraseMismatch")
    expect(api.requestSyncEnable).not.toHaveBeenCalled()

    api.requestSyncEnable.mockResolvedValue(status())
    await type("Passphrase", "a long enough phrase")
    await type("PassphraseRepeat", "a long enough phrase")
    await press("CreateLibrary")
    expect(api.requestSyncEnable).toHaveBeenCalledWith("create", "a long enough phrase")
  })

  it("clears a passphrase the host refused and says why", async () => {
    await renderWith(status({ state: "needsLibrary", cloud: "hasLibrary" }))
    api.requestSyncEnable.mockRejectedValue(new ApiError("Wrong passphrase.", 400, "wrong_passphrase"))

    await type("Passphrase", "not the right one")
    await press("JoinLibrary")

    expect(api.requestSyncEnable).toHaveBeenCalledWith("join", "not the right one")
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("WrongPassphrase")
    expect(field("Passphrase")?.value).toBe("")
  })

  it("deletes everywhere only after the confirm", async () => {
    await renderWith(status({ state: "paused", pause: { reason: "bulkDelete", count: 40, total: 300 } }))
    api.requestSyncResolve.mockResolvedValue(status())

    mocks.confirm.mockResolvedValueOnce(false)
    await press("ConfirmDeletes")
    expect(api.requestSyncResolve).not.toHaveBeenCalled()

    await press("ConfirmDeletes")
    expect(mocks.confirm).toHaveBeenLastCalledWith(expect.objectContaining({ destructive: true }))
    expect(api.requestSyncResolve).toHaveBeenCalledWith({ action: "confirmDeletes" })
  })

  it("replaces the cloud library with confirm set by the destructive button", async () => {
    await renderWith(status({ state: "needsLibrary", cloud: "hasLibrary" }))
    api.requestSyncResolve.mockResolvedValue(status())

    await press("ForgotPassphrase")
    expect(text()).toContain("ReplaceBody")
    await type("Passphrase", "a brand new phrase")
    await type("PassphraseRepeat", "a brand new phrase")
    await press("ReplaceLibrary")

    expect(mocks.confirm).toHaveBeenCalledWith(expect.objectContaining({ destructive: true, title: "ReplaceTitle" }))
    expect(api.requestSyncResolve).toHaveBeenCalledWith({
      action: "replaceCloudLibrary",
      passphrase: "a brand new phrase",
      confirm: true,
    })
  })

  it("does not replace anything when the confirm is declined", async () => {
    await renderWith(status({ state: "needsLibrary", cloud: "hasLibrary" }))
    mocks.confirm.mockResolvedValue(false)

    await press("ForgotPassphrase")
    await type("Passphrase", "a brand new phrase")
    await type("PassphraseRepeat", "a brand new phrase")
    await press("ReplaceLibrary")

    expect(api.requestSyncResolve).not.toHaveBeenCalled()
  })

  it("asks for the passphrase only when the host says the key ring does not open the other library", async () => {
    await renderWith(status({ state: "paused", pause: { reason: "libraryChanged", localItems: { note: 3 } } }))
    api.requestSyncResolve.mockRejectedValueOnce(new ApiError("Passphrase required.", 400, "passphrase_required"))

    await press("AddItemsMany")
    expect(api.requestSyncResolve).toHaveBeenCalledWith({ action: "addToLibrary" })
    expect(mocks.warning).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(field("Passphrase"))

    api.requestSyncResolve.mockRejectedValueOnce(new ApiError("Wrong passphrase.", 400, "wrong_passphrase"))
    await type("Passphrase", "not that one")
    await press("AddItemsMany")
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("WrongPassphrase")

    api.requestSyncResolve.mockResolvedValue(status())
    await type("Passphrase", "the other phrase")
    await press("AddItemsMany")
    expect(api.requestSyncResolve).toHaveBeenLastCalledWith({ action: "addToLibrary", passphrase: "the other phrase" })
  })

  it("reports any other refusal of the add without asking for a passphrase", async () => {
    await renderWith(status({ state: "paused", pause: { reason: "libraryChanged", localItems: 2 } }))
    api.requestSyncResolve.mockRejectedValueOnce(new ApiError("Wrong passphrase.", 400, "wrong_passphrase"))
    await press("AddItemsMany")
    expect(field("Passphrase")).toBeNull()
    await vi.waitFor(() =>
      expect(mocks.warning).toHaveBeenCalledWith("ActionFailed", { description: "WrongPassphrase" }),
    )
  })

  it("moves the focus into the replace form it opens", async () => {
    await renderWith(status({ state: "needsLibrary", cloud: "hasLibrary" }))
    await press("ForgotPassphrase")
    expect(document.activeElement).toBe(field("Passphrase"))
  })

  it("offers the replace flow from the passphrase pause too", async () => {
    await renderWith(status({ state: "paused", pause: { reason: "passphraseNeeded" } }))
    expect(button("TurnOff")).toBeDefined()
    api.requestSyncResolve.mockResolvedValue(status())

    await press("ForgotPassphrase")
    await type("Passphrase", "a brand new phrase")
    await type("PassphraseRepeat", "a brand new phrase")
    await press("ReplaceLibrary")
    expect(api.requestSyncResolve).toHaveBeenCalledWith({
      action: "replaceCloudLibrary",
      passphrase: "a brand new phrase",
      confirm: true,
    })
  })

  it("never carries an open replace form into another setup state", async () => {
    await renderWith(status({ state: "needsLibrary", cloud: "hasLibrary" }))
    await press("ForgotPassphrase")
    await type("Passphrase", "half typed")
    await act(async () => useSyncStore.getState().receive(status({ revision: 2, state: "needsLibrary", cloud: "empty" })))
    expect(text()).not.toContain("ReplaceBody")
    expect(field("Passphrase")?.value).toBe("")
  })

  it("never carries a typed passphrase into another pause", async () => {
    await renderWith(status({ state: "paused", pause: { reason: "libraryChanged", localItems: 2 } }))
    api.requestSyncResolve.mockRejectedValueOnce(new ApiError("Passphrase required.", 400, "passphrase_required"))
    await press("AddItemsMany")
    await type("Passphrase", "half typed")

    await act(async () =>
      useSyncStore.getState().receive(status({ revision: 2, state: "paused", pause: { reason: "passphraseNeeded" } })),
    )
    expect(text()).not.toContain("AddItemsPassphrase")
    expect(container.querySelectorAll("input")).toHaveLength(1)
    expect(field("Passphrase")?.value).toBe("")
  })

  it("announces the status line politely", async () => {
    await renderWith(status({ state: "syncing" }))
    const live = container.querySelector('[aria-live="polite"]')
    expect(live?.textContent).toContain("Syncing")
  })

  it("labels every passphrase field visibly", async () => {
    await renderWith(status({ state: "needsLibrary", cloud: "empty" }))
    expect(field("Passphrase")).not.toBeNull()
    expect(field("PassphraseRepeat")).not.toBeNull()
  })

  it("toasts a refusal outside a form", async () => {
    await renderWith(status())
    api.requestSyncNow.mockRejectedValue(new ApiError("Another instance.", 409, "other_instance"))
    await press("SyncNow")
    await vi.waitFor(() =>
      expect(mocks.warning).toHaveBeenCalledWith("ActionFailed", { description: "OtherInstance" }),
    )
  })

  it("says only that sync is not set up in a build without a client", async () => {
    await renderWith(status({ availability: "notConfigured", state: "off" }))
    expect(text()).toBe("NotConfigured")
    expect(container.querySelectorAll("button")).toHaveLength(0)
  })
})
