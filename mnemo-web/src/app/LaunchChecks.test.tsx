// @vitest-environment jsdom

import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"

const calls = vi.hoisted(() => ({
  client: vi.fn(),
  legacy: vi.fn(),
  restore: vi.fn(),
  update: vi.fn(),
  idle: { ready: false },
}))

vi.mock("@/app/client-info", () => ({ reportClientInfo: calls.client }))
vi.mock("@/app/legacy-install-warning", () => ({ checkLegacyInstallWarning: calls.legacy }))
vi.mock("@/settings/restore-outcome", () => ({ announcePendingRestoreOutcome: calls.restore }))
vi.mock("@/updates/store", () => ({ runLaunchUpdateCheck: calls.update }))
vi.mock("@/lib/useIdleReady", () => ({ useIdleReady: () => calls.idle.ready }))

const { LaunchChecks } = await import("./LaunchChecks")

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => {
  vi.clearAllMocks()
  calls.idle.ready = false
})

describe("LaunchChecks", () => {
  it("holds every call until the first idle point, then makes each once", () => {
    const root = createRoot(document.createElement("div"))

    act(() => root.render(<LaunchChecks />))
    for (const call of [calls.client, calls.legacy, calls.restore, calls.update]) {
      expect(call).not.toHaveBeenCalled()
    }

    calls.idle.ready = true
    act(() => root.render(<LaunchChecks />))
    for (const call of [calls.client, calls.legacy, calls.restore, calls.update]) {
      expect(call).toHaveBeenCalledTimes(1)
    }
    act(() => root.unmount())
  })
})
