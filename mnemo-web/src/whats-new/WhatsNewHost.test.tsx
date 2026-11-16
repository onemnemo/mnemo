// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useSettingsStore } from "@/settings/store"
import { useDialogStore } from "@/stores/dialog"
import { useUpdateStore } from "@/updates/store"
import type { UpdateStatus } from "@/updates/types"

const mocks = vi.hoisted(() => ({
  fetchNav: vi.fn(),
  putSettingValue: vi.fn(),
  highlights: [] as { id: string; title: string; description: string }[],
}))

vi.mock("@/components/icon/AppIcon", () => ({ AppIcon: () => null }))
vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string) => key,
}))
vi.mock("@/lib/external", () => ({ openExternally: vi.fn() }))
vi.mock("@/nav/api", () => ({ fetchNav: mocks.fetchNav }))
vi.mock("@/settings/api", () => ({ fetchSettingValues: vi.fn(), putSettingValue: mocks.putSettingValue }))
vi.mock("./releases", () => ({ releaseNotesFor: () => null }))
vi.mock("./highlights", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./highlights")>()),
  highlightsFor: () => mocks.highlights,
}))

import { BETA_NOTICE_SEEN_VERSION_KEY } from "@/app/beta-notice"

import { SHOW_WHATS_NEW_KEY, WHATS_NEW_SEEN_VERSION_KEY } from "./launch"
import { openReleaseNotes, useWhatsNewStore } from "./store"
import { WhatsNewHost } from "./WhatsNewHost"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const VERSION = "0.9.0+3f9c1a2"

function status(patch: Partial<UpdateStatus> = {}): UpdateStatus {
  return {
    stage: "Idle",
    version: VERSION,
    channel: "stable",
    runningChannel: "stable",
    supportsInAppApply: true,
    awaitingChannelCatchUp: false,
    lastCheckedUtc: null,
    availableVersion: null,
    releaseNotesMarkdown: null,
    downloadProgress: 0,
    shouldPrompt: false,
    skipped: false,
    error: null,
    ...patch,
  }
}

function settings(values: Record<string, string | boolean> = {}) {
  useSettingsStore.setState({
    values: { "Onboarding.Completed": true, [WHATS_NEW_SEEN_VERSION_KEY]: "0.8.2", ...values },
    secrets: {},
    loaded: true,
    failed: false,
  })
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  mocks.highlights = [{ id: "a", title: "A highlight", description: "Two lines" }]
  settings()
  useUpdateStore.setState({ status: status(), busy: false })
  useDialogStore.setState({ queue: [] })
  useWhatsNewStore.setState({ surface: null })
  mocks.putSettingValue.mockResolvedValue(undefined)
  mocks.fetchNav.mockResolvedValue([])
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.clearAllMocks()
})

async function render() {
  await act(async () => {
    root.render(<WhatsNewHost />)
  })
}

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')

function seenWrites(): unknown[] {
  return mocks.putSettingValue.mock.calls.filter(([key]) => key === WHATS_NEW_SEEN_VERSION_KEY).map(([, value]) => value)
}

async function press(key: string) {
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
  })
}

describe("the first launch after an update", () => {
  it("opens the highlights when the version changed and the release has some", async () => {
    await render()
    expect(dialog()?.getAttribute("aria-label")).toBe("WhatsNewTitle")
    expect(dialog()?.textContent).toContain("A highlight")
    expect(seenWrites()).toEqual([])
  })

  it("records the base version when it is closed with Got it", async () => {
    await render()
    const gotIt = [...dialog()!.querySelectorAll("button")].find((b) => b.textContent === "WhatsNewGotIt")!
    await act(async () => gotIt.click())
    expect(dialog()).toBeNull()
    expect(seenWrites()).toEqual(["0.9.0"])
  })

  it("records it when closed with Escape too", async () => {
    await render()
    await press("Escape")
    expect(dialog()).toBeNull()
    expect(seenWrites()).toEqual(["0.9.0"])
  })

  it("does not open again within the session after it was closed", async () => {
    await render()
    await press("Escape")
    act(() => useUpdateStore.setState({ status: status({ stage: "UpToDate" }) }))
    expect(dialog()).toBeNull()
  })

  it("waits for the updater before deciding", async () => {
    useUpdateStore.setState({ status: null })
    await render()
    expect(dialog()).toBeNull()
    await act(async () => useUpdateStore.setState({ status: status() }))
    expect(dialog()).not.toBeNull()
  })
})

describe("when it stays closed", () => {
  it("opens nothing and records nothing when this version was already seen", async () => {
    settings({ [WHATS_NEW_SEEN_VERSION_KEY]: "0.9.0" })
    await render()
    expect(dialog()).toBeNull()
    expect(mocks.putSettingValue).not.toHaveBeenCalled()
  })

  it("opens nothing on a fresh install and records the version", async () => {
    settings({ "Onboarding.Completed": false, [WHATS_NEW_SEEN_VERSION_KEY]: "" })
    await render()
    expect(dialog()).toBeNull()
    expect(seenWrites()).toEqual(["0.9.0"])
  })

  it("still reads a new install when setup finishes before the updater reports", async () => {
    settings({ "Onboarding.Completed": false, [WHATS_NEW_SEEN_VERSION_KEY]: "" })
    useUpdateStore.setState({ status: null })
    await render()
    await act(async () => settings({ "Onboarding.Completed": true, [WHATS_NEW_SEEN_VERSION_KEY]: "" }))
    await act(async () => useUpdateStore.setState({ status: status() }))
    expect(dialog()).toBeNull()
    expect(seenWrites()).toEqual(["0.9.0"])
  })

  it("does not reopen for a version older than the one already seen", async () => {
    settings({ [WHATS_NEW_SEEN_VERSION_KEY]: "0.10.0" })
    await render()
    expect(dialog()).toBeNull()
    expect(mocks.putSettingValue).not.toHaveBeenCalled()
  })

  it("opens nothing on a nightly build and records the version", async () => {
    useUpdateStore.setState({ status: status({ version: "0.9.0-nightly.4", runningChannel: "nightly" }) })
    await render()
    expect(dialog()).toBeNull()
    expect(seenWrites()).toEqual(["0.9.0"])
  })

  it("opens nothing for a release with no highlights and records the version", async () => {
    mocks.highlights = []
    await render()
    expect(dialog()).toBeNull()
    expect(seenWrites()).toEqual(["0.9.0"])
  })

  it("opens nothing when the setting is off and records the version", async () => {
    settings({ [SHOW_WHATS_NEW_KEY]: false })
    await render()
    expect(dialog()).toBeNull()
    expect(seenWrites()).toEqual(["0.9.0"])
  })

  it("leaves the launch to the beta notice and does not record, so the next launch shows it", async () => {
    useUpdateStore.setState({ status: status({ version: "0.9.0-beta.2+abc", runningChannel: "beta" }) })
    await render()
    expect(dialog()).toBeNull()
    expect(mocks.putSettingValue).not.toHaveBeenCalled()

    // The notice is answered later in the same session, and the dialog still stays away.
    await act(async () => settings({ [BETA_NOTICE_SEEN_VERSION_KEY]: "0.9.0-beta.2+abc" }))
    expect(dialog()).toBeNull()
  })

  it("shows on the next launch once the beta notice has been answered", async () => {
    useUpdateStore.setState({ status: status({ version: "0.9.0-beta.2+abc", runningChannel: "beta" }) })
    settings({ [BETA_NOTICE_SEEN_VERSION_KEY]: "0.9.0-beta.2+abc" })
    await render()
    expect(dialog()).not.toBeNull()
  })

  it("does not decide while the settings could not be read", async () => {
    useSettingsStore.setState({ values: {}, loaded: true, failed: true })
    await render()
    expect(dialog()).toBeNull()
    expect(mocks.putSettingValue).not.toHaveBeenCalled()
  })
})

describe("the release notes dialog", () => {
  it("opens on its own from Settings and leaves the seen version alone", async () => {
    settings({ [WHATS_NEW_SEEN_VERSION_KEY]: "0.9.0" })
    await render()
    await act(async () => openReleaseNotes())
    expect(dialog()?.getAttribute("aria-label")).toBe("ReleaseNotesTitle")
    expect(dialog()?.textContent).toContain("0.9.0")
    await press("Escape")
    expect(dialog()).toBeNull()
    expect(mocks.putSettingValue).not.toHaveBeenCalled()
  })

  it("does not record a preview as seen", async () => {
    settings({ [WHATS_NEW_SEEN_VERSION_KEY]: "0.9.0" })
    await render()
    await act(async () =>
      useWhatsNewStore.getState().open({ kind: "update", version: "0.9.0", highlights: mocks.highlights, notes: null, record: false }),
    )
    expect(dialog()).not.toBeNull()
    await press("Escape")
    expect(mocks.putSettingValue).not.toHaveBeenCalled()
  })
})
