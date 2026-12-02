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
  // An empty bundle makes every label its own key, which is what the assertions read.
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

/** The field a label names: a visible label where there is one, else its own accessible name. */
function field(label: string): HTMLInputElement | null {
  const tag = [...container.querySelectorAll("label")].find((item) => item.textContent === label)
  if (tag?.htmlFor) return document.getElementById(tag.htmlFor) as HTMLInputElement | null
  return container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)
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

function checkbox(label: string): HTMLButtonElement {
  const found = container.querySelector<HTMLButtonElement>(`[role="checkbox"][aria-label="${label}"]`)
  expect(found, `no checkbox labelled ${label}`).not.toBeNull()
  return found!
}

async function click(target: HTMLElement) {
  await act(async () => {
    target.click()
    await Promise.resolve()
    await Promise.resolve()
  })
}

function card(): string {
  return container.querySelector('[role="status"]')?.textContent ?? ""
}

/** The card around the live region, where its one action sits. */
function cardBox(): Element | null {
  return container.querySelector('[role="status"]')?.parentElement ?? null
}

describe("SyncPage before sync is on", () => {
  it("shows what sync does and starts the Google sign-in from the Drive card", async () => {
    await renderWith(status({ state: "off", account: { connected: false }, cloud: "unknown" }))
    expect(container.querySelector("svg[aria-hidden]")).not.toBeNull()
    expect(text()).toContain("AlreadySyncingTitle")
    api.requestGoogleConnect.mockResolvedValue(status({ state: "signingIn" }))

    await click([...container.querySelectorAll("button")].find((item) => item.textContent?.includes("GoogleDrive"))!)
    expect(api.requestGoogleConnect).toHaveBeenCalled()
  })

  it("says why sync went off, and why a sign-in failed", async () => {
    await renderWith(status({ state: "off", turnedOffReason: "restored", signInError: "declined" }))
    expect(text()).toContain("TurnedOffRestored")
    expect(text()).toContain("SignInDeclined")
  })

  it("waits for the browser sign-in, and cancels it from Cancel or Back", async () => {
    await renderWith(status({ state: "signingIn" }))
    expect(text()).toContain("SignInTitle")
    expect(text()).toContain("WaitingForGoogle")
    // Answers with the same state, so the step stays up for the second way out.
    api.requestGoogleCancel.mockResolvedValue(status({ state: "signingIn" }))

    await press("SyncCategoryTitle")
    expect(api.requestGoogleCancel).toHaveBeenCalledTimes(1)
    await press("Cancel")
    expect(api.requestGoogleCancel).toHaveBeenCalledTimes(2)
  })

  it("looks at the Drive again when it could not be read", async () => {
    await renderWith(status({ state: "needsLibrary", cloud: "unknown" }))
    expect(text()).toContain("CloudUnknown")
    api.requestSyncProbe.mockResolvedValue(status())
    await press("TryAgain")
    expect(api.requestSyncProbe).toHaveBeenCalled()
  })

  it.each(["empty", "unknown"] as const)("goes back to the start from the %s Drive step by signing out", async (cloud) => {
    await renderWith(status({ state: "needsLibrary", cloud }))
    api.requestGoogleDisconnect.mockResolvedValue(status({ state: "off" }))
    await press("SyncCategoryTitle")
    expect(api.requestGoogleDisconnect).toHaveBeenCalled()
  })

  it("puts the focus on the new step's heading when the old step took it away", async () => {
    await renderWith(status({ state: "off", account: { connected: false }, cloud: "unknown" }))
    ;(document.activeElement as HTMLElement | null)?.blur()
    await act(async () => useSyncStore.getState().receive(status({ revision: 2, state: "signingIn" })))
    expect(document.activeElement?.textContent).toBe("SignInTitle")
  })

  it("goes back to the start by signing out of Google", async () => {
    await renderWith(status({ state: "needsLibrary", cloud: "hasLibrary" }))
    api.requestGoogleDisconnect.mockResolvedValue(status({ state: "off" }))
    await press("SyncCategoryTitle")
    expect(api.requestGoogleDisconnect).toHaveBeenCalled()
  })
})

describe("SyncPage choosing a passphrase", () => {
  it("waits for the saved box, checks the passphrase, then sends it", async () => {
    await renderWith(status({ state: "needsLibrary", cloud: "empty" }))
    expect(text()).toContain("PassphraseWarning")
    expect(button("TurnOnSync").disabled).toBe(true)
    await click(checkbox("PassphraseSaved"))
    expect(button("TurnOnSync").disabled).toBe(false)

    await type("Passphrase", "short")
    await type("PassphraseRepeat", "short")
    await press("TurnOnSync")
    expect(text()).toContain("PassphraseTooShort")

    await type("Passphrase", "a long enough phrase")
    await type("PassphraseRepeat", "a long enough phrasf")
    await press("TurnOnSync")
    expect(text()).toContain("PassphraseMismatch")
    expect(api.requestSyncEnable).not.toHaveBeenCalled()

    api.requestSyncEnable.mockResolvedValue(status({ state: "needsLibrary", cloud: "empty" }))
    await type("Passphrase", "a long enough phrase")
    await type("PassphraseRepeat", "a long enough phrase")
    await press("TurnOnSync")
    expect(api.requestSyncEnable).toHaveBeenCalledWith("create", "a long enough phrase")
    expect(field("Passphrase")?.value).toBe("")
  })

  it("labels both passphrase fields visibly", async () => {
    await renderWith(status({ state: "needsLibrary", cloud: "empty" }))
    expect(field("Passphrase")).not.toBeNull()
    expect(field("PassphraseRepeat")).not.toBeNull()
  })
})

describe("SyncPage joining a library", () => {
  it("clears a passphrase the host refused and says why", async () => {
    await renderWith(status({ state: "needsLibrary", cloud: "hasLibrary" }))
    api.requestSyncEnable.mockRejectedValue(new ApiError("Wrong passphrase.", 400, "wrong_passphrase"))

    await type("Passphrase", "not the right one")
    await press("JoinLibrary")

    expect(api.requestSyncEnable).toHaveBeenCalledWith("join", "not the right one")
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("WrongPassphrase")
    expect(field("Passphrase")?.value).toBe("")
  })

  it("asks for something to send before sending an empty passphrase", async () => {
    await renderWith(status({ state: "needsLibrary", cloud: "hasLibrary" }))
    await press("JoinLibrary")
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("PassphraseEmpty")
    expect(api.requestSyncEnable).not.toHaveBeenCalled()
  })

  it("replaces the cloud library with confirm set by the destructive button", async () => {
    await renderWith(status({ state: "needsLibrary", cloud: "hasLibrary" }))
    api.requestSyncResolve.mockResolvedValue(status())

    await press("ForgotPassphrase")
    expect(text()).toContain("ReplaceBody")
    expect(document.activeElement).toBe(field("Passphrase"))
    expect(button("ReplaceLibrary").disabled).toBe(true)
    await click(checkbox("PassphraseSaved"))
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

  it("does not replace anything when the confirm is declined, keeps what was typed, and Back returns to the join step", async () => {
    await renderWith(status({ state: "needsLibrary", cloud: "hasLibrary" }))
    mocks.confirm.mockResolvedValue(false)

    await press("ForgotPassphrase")
    await click(checkbox("PassphraseSaved"))
    await type("Passphrase", "a brand new phrase")
    await type("PassphraseRepeat", "a brand new phrase")
    await press("ReplaceLibrary")
    expect(api.requestSyncResolve).not.toHaveBeenCalled()
    expect(field("Passphrase")?.value).toBe("a brand new phrase")
    expect(field("PassphraseRepeat")?.value).toBe("a brand new phrase")

    await press("Back")
    expect(text()).toContain("JoinTitle")
  })

  it("never carries an open replace form into another setup state", async () => {
    await renderWith(status({ state: "needsLibrary", cloud: "hasLibrary" }))
    await press("ForgotPassphrase")
    await type("Passphrase", "half typed")
    await act(async () => useSyncStore.getState().receive(status({ revision: 2, state: "needsLibrary", cloud: "empty" })))
    expect(text()).not.toContain("ReplaceBody")
    expect(field("Passphrase")?.value).toBe("")
  })
})

describe("SyncPage while sync is on", () => {
  it("is up to date with Sync now, Pause and Turn off", async () => {
    await renderWith(status())
    expect(card()).toContain("StatusUpToDate")
    expect(card()).toContain("NeverSynced")
    api.requestSyncNow.mockResolvedValue(status())
    api.requestSyncPaused.mockResolvedValue(status({ userPaused: true }))

    await press("SyncNow")
    expect(api.requestSyncNow).toHaveBeenCalled()
    await press("Pause")
    expect(api.requestSyncPaused).toHaveBeenCalledWith(true)
    expect(text()).toContain("EncryptedTitle")
  })

  it("shows a run with an open-ended bar and nothing to press on the card", async () => {
    await renderWith(status({ state: "syncing" }))
    const live = container.querySelector('[aria-live="polite"]')
    expect(live?.textContent).toContain("Syncing")
    expect(live?.querySelector('[role="progressbar"]')).not.toBeNull()
    expect(cardBox()?.querySelector("button")).toBeNull()
  })

  it("offers Resume and no Pause row while the user has paused", async () => {
    await renderWith(status({ userPaused: true }))
    expect(card()).toContain("StatusPaused")
    expect([...container.querySelectorAll("button")].some((item) => item.textContent === "Pause")).toBe(false)
    api.requestSyncPaused.mockResolvedValue(status())
    await press("Resume")
    expect(api.requestSyncPaused).toHaveBeenCalledWith(false)
  })

  it("waits quietly while offline", async () => {
    await renderWith(status({ state: "retrying", error: { code: "offline" } }))
    expect(card()).toContain("StatusOffline")
    expect(cardBox()?.querySelector("button")).toBeNull()
  })

  it("keeps the live region mounted when the host pauses, so the pause is read out", async () => {
    await renderWith(status())
    const live = container.querySelector('[role="status"]')
    await act(async () =>
      useSyncStore.getState().receive(status({ revision: 2, state: "paused", pause: { reason: "bulkDelete", count: 3, total: 9 } })),
    )
    expect(container.querySelector('[role="status"]')).toBe(live)
    expect(live?.textContent).toContain("BulkDeleteTitle")
    expect(live?.querySelector("button")).toBeNull()
  })

  it("hides the Pause row while the host holds sync for a reason", async () => {
    await renderWith(status({ state: "paused", pause: { reason: "passphraseNeeded" } }))
    expect([...container.querySelectorAll("button")].some((item) => item.textContent === "Pause")).toBe(false)
    expect(button("TurnOffButton")).toBeDefined()
  })

  it("names an unreachable Drive and tries again on request", async () => {
    await renderWith(status({ state: "retrying", error: { code: "transient" } }))
    expect(card()).toContain("StatusUnreachable")
    expect(card()).toContain("RetrySoon")
    api.requestSyncNow.mockResolvedValue(status())
    await press("TryAgain")
    expect(api.requestSyncNow).toHaveBeenCalled()
  })

  it("turns off only after the confirm, signing out of Google too", async () => {
    await renderWith(status())
    api.requestSyncOff.mockResolvedValue(status({ state: "off" }))

    mocks.confirm.mockResolvedValueOnce(false)
    await press("TurnOffButton")
    expect(api.requestSyncOff).not.toHaveBeenCalled()

    await press("TurnOffButton")
    expect(mocks.confirm).toHaveBeenLastCalledWith(expect.objectContaining({ title: "TurnOffConfirmTitle" }))
    expect(api.requestSyncOff).toHaveBeenCalledWith(true)
  })

  it("lists devices whose changes could not be read and tries them again", async () => {
    await renderWith(status({ quarantinedDevices: 2 }))
    expect(text()).toContain("QuarantinedMany")
    api.requestSyncResolve.mockResolvedValue(status())
    await press("RetryQuarantined")
    expect(api.requestSyncResolve).toHaveBeenCalledWith({ action: "retryQuarantined" })
  })

  it("explains how to add a device", async () => {
    await renderWith(status())
    await press("AddDevice")
    expect(document.body.textContent).toContain("AddDeviceStep2")
  })

  it("toasts a refusal outside a form", async () => {
    await renderWith(status())
    api.requestSyncNow.mockRejectedValue(new ApiError("Another instance.", 409, "other_instance"))
    await press("SyncNow")
    await vi.waitFor(() => expect(mocks.warning).toHaveBeenCalledWith("ActionFailed", { description: "OtherInstance" }))
  })
})

describe("SyncPage pauses", () => {
  it("deletes everywhere only after the confirm", async () => {
    await renderWith(status({ state: "paused", pause: { reason: "bulkDelete", count: 40, total: 300 } }))
    expect(card()).toContain("BulkDeleteTitle")
    api.requestSyncResolve.mockResolvedValue(status())

    mocks.confirm.mockResolvedValueOnce(false)
    await press("ConfirmDeletes")
    expect(api.requestSyncResolve).not.toHaveBeenCalled()

    await press("ConfirmDeletes")
    expect(mocks.confirm).toHaveBeenLastCalledWith(expect.objectContaining({ destructive: true }))
    expect(api.requestSyncResolve).toHaveBeenCalledWith({ action: "confirmDeletes" })
  })

  it.each([
    ["deviceIdentityConflict", "CopiedDeviceTitle", "BecomeNewDevice", () => api.requestSyncResolve, [{ action: "becomeNewDevice" }]],
    ["storageFull", "StorageFullTitle", "TryAgain", () => api.requestSyncNow, []],
    ["changesTooLarge", "ChangesTooLargeTitle", "TryAgain", () => api.requestSyncNow, []],
    ["cloudDamaged", "CloudDamagedTitle", "TryAgain", () => api.requestSyncNow, []],
    ["databasesExist", "DatabasesExistTitle", "TryAgain", () => api.requestSyncNow, []],
    ["signedOut", "SignedOutTitle", "SignInAgain", () => api.requestGoogleConnect, []],
  ] as const)("gives the %s pause its title and action", async (reason, title, label, request, args) => {
    await renderWith(status({ state: "paused", pause: { reason } }))
    expect(card()).toContain(title)
    request().mockResolvedValue(status())
    await press(label)
    expect(request()).toHaveBeenCalledWith(...args)
  })

  it("unlocks with the passphrase, and offers the replace flow", async () => {
    await renderWith(status({ state: "paused", pause: { reason: "passphraseNeeded" } }))
    expect(card()).toContain("PassphraseNeededTitle")
    api.requestSyncResolve.mockResolvedValue(status({ state: "paused", pause: { reason: "passphraseNeeded" } }))

    await type("Passphrase", "the phrase")
    await press("Unlock")
    expect(api.requestSyncResolve).toHaveBeenCalledWith({ action: "unlock", passphrase: "the phrase" })

    await press("ForgotPassphrase")
    await click(checkbox("PassphraseSaved"))
    await type("Passphrase", "a brand new phrase")
    await type("PassphraseRepeat", "a brand new phrase")
    await press("ReplaceLibrary")
    expect(api.requestSyncResolve).toHaveBeenLastCalledWith({
      action: "replaceCloudLibrary",
      passphrase: "a brand new phrase",
      confirm: true,
    })
  })

  it("asks for the passphrase only when the host says the key ring does not open the other library", async () => {
    await renderWith(status({ state: "paused", pause: { reason: "libraryChanged", localItems: { note: 3 } } }))
    expect(card()).toContain("LibraryChangedTitle")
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
    await renderWith(status({ state: "paused", pause: { reason: "libraryMissing", localItems: 2 } }))
    expect(card()).toContain("LibraryMissingTitle")
    api.requestSyncResolve.mockRejectedValueOnce(new ApiError("Wrong passphrase.", 400, "wrong_passphrase"))
    await press("AddItemsMany")
    expect(field("Passphrase")).toBeNull()
    await vi.waitFor(() => expect(mocks.warning).toHaveBeenCalledWith("ActionFailed", { description: "WrongPassphrase" }))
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
})

describe("SyncPage without sync", () => {
  it.each([
    ["notConfigured", "NotConfigured"],
    ["otherInstance", "OtherInstance"],
  ] as const)("says only why for %s, with nothing to press", async (availability, line) => {
    await renderWith(status({ availability, state: "off" }))
    expect(text()).toContain(line)
    expect(container.querySelectorAll("button")).toHaveLength(0)
  })
})
