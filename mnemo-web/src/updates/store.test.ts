import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { notifySubscribers, resetSubscribersForTests } from "@/events/subscribers"
import { useI18nStore } from "@/i18n/store"
import { useToastStore } from "@/stores/toast"

import type { UpdateStatus } from "./types"

const api = vi.hoisted(() => ({
  fetchUpdateStatus: vi.fn(),
  reportUpdateLaunch: vi.fn(),
  requestUpdateCheck: vi.fn(),
  requestUpdateDownload: vi.fn(),
  requestUpdateApply: vi.fn(),
  requestUpdateSnooze: vi.fn(),
  requestUpdateSkip: vi.fn(),
}))
vi.mock("./api", () => api)

const shutdown = vi.hoisted(() => ({ runShutdown: vi.fn(() => Promise.resolve()) }))
vi.mock("@/app/shutdown", () => shutdown)

const router = vi.hoisted(() => ({ navigateTo: vi.fn() }))
vi.mock("@/app/router", () => router)

const { dismissInstalledToast, runLaunchUpdateCheck, useUpdateStore, watchUpdateEvents } = await import("./store")

function startUpdateWatch(): () => void {
  const stop = watchUpdateEvents()
  runLaunchUpdateCheck()
  return stop
}


function status(patch: Partial<UpdateStatus> = {}): UpdateStatus {
  return {
    stage: "Idle",
    version: "0.8.0",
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

const available = status({ stage: "Available", availableVersion: "0.9.0", shouldPrompt: true })

function gate<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: Error) => void } {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

beforeEach(() => {
  useUpdateStore.setState({ status: null, busy: false })
  useToastStore.setState({ toasts: [] })
  useI18nStore.setState({ bundle: {} })
  resetSubscribersForTests()
  api.fetchUpdateStatus.mockResolvedValue(status())
  api.reportUpdateLaunch.mockResolvedValue({ updatedToVersion: null })
  api.requestUpdateCheck.mockResolvedValue(status({ stage: "UpToDate" }))
  api.requestUpdateDownload.mockResolvedValue(status({ stage: "Downloading" }))
  api.requestUpdateApply.mockResolvedValue(undefined)
  api.requestUpdateSnooze.mockResolvedValue(status({ ...available, shouldPrompt: false }))
  api.requestUpdateSkip.mockResolvedValue(status({ ...available, shouldPrompt: false, skipped: true }))
})

afterEach(() => {
  vi.clearAllMocks()
})

describe("refresh", () => {
  it("takes the host's status", async () => {
    api.fetchUpdateStatus.mockResolvedValue(available)

    await useUpdateStore.getState().refresh()
    expect(useUpdateStore.getState().status).toEqual(available)
  })

  it("keeps the last known status when the read fails", async () => {
    useUpdateStore.setState({ status: available })
    api.fetchUpdateStatus.mockRejectedValue(new Error("offline"))

    await useUpdateStore.getState().refresh()
    expect(useUpdateStore.getState().status).toEqual(available)
  })
})

describe("check", () => {
  it("tells the host whether the user asked for it", async () => {
    await useUpdateStore.getState().check(false)
    expect(api.requestUpdateCheck).toHaveBeenCalledWith(false)

    await useUpdateStore.getState().check(true)
    expect(api.requestUpdateCheck).toHaveBeenCalledWith(true)
  })

  it("drops a second press while the first is still running", async () => {
    const first = gate<UpdateStatus>()
    api.requestUpdateCheck.mockReturnValueOnce(first.promise)

    const running = useUpdateStore.getState().check(false)
    await useUpdateStore.getState().check(false)
    expect(api.requestUpdateCheck).toHaveBeenCalledOnce()

    first.resolve(status({ stage: "UpToDate" }))
    await running
  })

  it("clears busy when the check fails, so the button comes back", async () => {
    api.requestUpdateCheck.mockRejectedValue(new Error("offline"))

    await useUpdateStore.getState().check(false)
    expect(useUpdateStore.getState().busy).toBe(false)
  })

  it("announces an update the user did not go looking for", async () => {
    useI18nStore.setState({
      bundle: { Settings: { UpdateAvailableVersionFormat: "Version {0} is available.", UpdatesCategoryTitle: "Updates" } },
    })
    api.requestUpdateCheck.mockResolvedValue(available)

    await useUpdateStore.getState().check(true)

    const [toast] = useToastStore.getState().toasts
    expect(toast.description).toBe("Version 0.9.0 is available.")
  })

  it("stays quiet about a check the user pressed", async () => {
    api.requestUpdateCheck.mockResolvedValue(available)

    await useUpdateStore.getState().check(false)
    expect(useToastStore.getState().toasts).toHaveLength(0)
  })

  it("stays quiet when an automatic check finds nothing", async () => {
    await useUpdateStore.getState().check(true)
    expect(useToastStore.getState().toasts).toHaveLength(0)
  })

  it("stays quiet about a version the host says not to prompt for", async () => {
    api.requestUpdateCheck.mockResolvedValue(status({ ...available, shouldPrompt: false }))

    await useUpdateStore.getState().check(true)
    expect(useToastStore.getState().toasts).toHaveLength(0)
  })

  it("waits for an answer rather than fading", async () => {
    api.requestUpdateCheck.mockResolvedValue(available)

    await useUpdateStore.getState().check(true)
    expect(useToastStore.getState().toasts[0].durationMs).toBe(0)
  })

  it("opens the row and starts the download when the prompt is accepted", async () => {
    api.requestUpdateCheck.mockResolvedValue(available)
    await useUpdateStore.getState().check(true)

    useToastStore.getState().toasts[0].primary?.onClick()
    await vi.waitFor(() => expect(api.requestUpdateDownload).toHaveBeenCalledOnce())
    expect(router.navigateTo).toHaveBeenCalledWith("/settings/Updates")
  })

  it("only opens the row for a build that cannot download into itself", async () => {
    api.requestUpdateCheck.mockResolvedValue(status({ ...available, supportsInAppApply: false }))
    await useUpdateStore.getState().check(true)

    useToastStore.getState().toasts[0].primary?.onClick()
    expect(router.navigateTo).toHaveBeenCalledWith("/settings/Updates")
    expect(api.requestUpdateDownload).not.toHaveBeenCalled()
  })

  it("snoozes when the prompt is answered with Later", async () => {
    api.requestUpdateCheck.mockResolvedValue(available)
    await useUpdateStore.getState().check(true)

    useToastStore.getState().toasts[0].secondary?.onClick()
    await vi.waitFor(() => expect(api.requestUpdateSnooze).toHaveBeenCalledOnce())
  })

  it("reads closing the prompt as Later", async () => {
    api.requestUpdateCheck.mockResolvedValue(available)
    await useUpdateStore.getState().check(true)

    useToastStore.getState().toasts[0].onDismissed?.()
    await vi.waitFor(() => expect(api.requestUpdateSnooze).toHaveBeenCalledOnce())
  })

  it("stays quiet when the host declines the automatic check", async () => {
    api.requestUpdateCheck.mockResolvedValue(status({ stage: "Idle" }))

    await useUpdateStore.getState().check(true)
    expect(useToastStore.getState().toasts).toHaveLength(0)
  })
})

describe("download", () => {
  it("takes the status the host answers with", async () => {
    await useUpdateStore.getState().download()
    expect(useUpdateStore.getState().status?.stage).toBe("Downloading")
  })

  it("leaves the stage alone when the request fails", async () => {
    useUpdateStore.setState({ status: available })
    api.requestUpdateDownload.mockRejectedValue(new Error("nope"))

    await useUpdateStore.getState().download()
    expect(useUpdateStore.getState().status).toEqual(available)
    expect(useUpdateStore.getState().busy).toBe(false)
  })
})

describe("apply", () => {
  it("flushes everything before asking for the restart", async () => {
    const order: string[] = []
    shutdown.runShutdown.mockImplementation(async () => {
      order.push("flush")
    })
    api.requestUpdateApply.mockImplementation(async () => {
      order.push("apply")
    })

    await useUpdateStore.getState().apply()
    expect(order).toEqual(["flush", "apply"])
  })

  it("stays busy while the restart is still expected", async () => {
    await useUpdateStore.getState().apply()
    expect(useUpdateStore.getState().busy).toBe(true)
  })

  it("comes back once the host says the apply failed", async () => {
    await useUpdateStore.getState().apply()

    useUpdateStore.getState().receive(status({ stage: "Failed", error: "apply_failed" }))

    expect(useUpdateStore.getState().busy).toBe(false)
  })

  it("leaves the flag alone while a stage is still working", () => {
    useUpdateStore.setState({ busy: true })

    useUpdateStore.getState().receive(status({ stage: "Downloading" }))

    expect(useUpdateStore.getState().busy).toBe(true)
  })

  it("comes back when the restart could not be asked for", async () => {
    api.requestUpdateApply.mockRejectedValue(new Error("not ready"))

    await useUpdateStore.getState().apply()
    expect(useUpdateStore.getState().busy).toBe(false)
  })

  it("does not restart when the flush fails", async () => {
    shutdown.runShutdown.mockRejectedValue(new Error("disk full"))

    await useUpdateStore.getState().apply()
    expect(api.requestUpdateApply).not.toHaveBeenCalled()
    expect(useUpdateStore.getState().busy).toBe(false)
  })
})

describe("snooze and skip", () => {
  it("takes the status the host answers the snooze with", async () => {
    await useUpdateStore.getState().snooze()
    expect(useUpdateStore.getState().status?.shouldPrompt).toBe(false)
  })

  it("takes the status the host answers the skip with", async () => {
    await useUpdateStore.getState().skip()
    expect(useUpdateStore.getState().status?.skipped).toBe(true)
  })

  it("answers a prompt that arrived during a check", async () => {
    useUpdateStore.setState({ busy: true })

    await useUpdateStore.getState().snooze()
    await useUpdateStore.getState().skip()
    expect(api.requestUpdateSnooze).toHaveBeenCalledOnce()
    expect(api.requestUpdateSkip).toHaveBeenCalledOnce()
  })

  it("leaves the status alone when the write fails", async () => {
    useUpdateStore.setState({ status: available })
    api.requestUpdateSnooze.mockRejectedValue(new Error("offline"))

    await useUpdateStore.getState().snooze()
    expect(useUpdateStore.getState().status).toEqual(available)
  })
})

describe("startUpdateWatch", () => {
  it("says once that the app came up as a newer version", async () => {
    useI18nStore.setState({
      bundle: { Settings: { PostUpdateToastTitle: "Update installed", PostUpdateToastDescriptionFormat: "Updated to version {0}." } },
    })
    api.reportUpdateLaunch.mockResolvedValue({ updatedToVersion: "0.9.0" })

    const stop = startUpdateWatch()
    await vi.waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1))
    const [toast] = useToastStore.getState().toasts
    expect(toast.title).toBe("Update installed")
    expect(toast.description).toBe("Updated to version 0.9.0.")
    stop()
  })

  it("takes the post-update toast down when the what's new dialog opens", async () => {
    useI18nStore.setState({ bundle: { Settings: { PostUpdateToastTitle: "Update installed" } } })
    api.reportUpdateLaunch.mockResolvedValue({ updatedToVersion: "0.9.0" })

    const stop = startUpdateWatch()
    await vi.waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1))
    dismissInstalledToast()
    expect(useToastStore.getState().toasts).toHaveLength(0)
    stop()
  })

  it("says nothing about a launch that did not come out of an update", async () => {
    const stop = startUpdateWatch()
    await vi.waitFor(() => expect(api.requestUpdateCheck).toHaveBeenCalled())
    expect(useToastStore.getState().toasts).toHaveLength(0)
    stop()
  })

  it("reports the launch before the update it is about to look for", async () => {
    const order: string[] = []
    api.reportUpdateLaunch.mockImplementation(async () => {
      order.push("launch")
      return { updatedToVersion: null }
    })
    api.fetchUpdateStatus.mockImplementation(async () => {
      order.push("state")
      return status()
    })

    const stop = startUpdateWatch()
    await vi.waitFor(() => expect(order).toEqual(["launch", "state"]))
    stop()
  })

  it("still runs the check when the launch report fails", async () => {
    api.reportUpdateLaunch.mockRejectedValue(new Error("offline"))

    const stop = startUpdateWatch()
    await vi.waitFor(() => expect(api.requestUpdateCheck).toHaveBeenCalledOnce())
    stop()
  })

  it("reads the local state before running the launch check", async () => {
    const order: string[] = []
    api.fetchUpdateStatus.mockImplementation(async () => {
      order.push("state")
      return status()
    })
    api.requestUpdateCheck.mockImplementation(async () => {
      order.push("check")
      return status({ stage: "UpToDate" })
    })

    const stop = startUpdateWatch()
    await vi.waitFor(() => expect(order).toEqual(["state", "check"]))
    expect(api.requestUpdateCheck).toHaveBeenCalledWith(true)
    stop()
  })

  it("still runs the check when the state read fails", async () => {
    api.fetchUpdateStatus.mockRejectedValue(new Error("offline"))

    const stop = startUpdateWatch()
    await vi.waitFor(() => expect(api.requestUpdateCheck).toHaveBeenCalledOnce())
    stop()
  })

  it("applies a status the host pushes", async () => {
    const stop = startUpdateWatch()
    await vi.waitFor(() => expect(api.requestUpdateCheck).toHaveBeenCalled())

    notifySubscribers({ type: "update-status", data: status({ stage: "Downloading", downloadProgress: 30 }) })
    expect(useUpdateStore.getState().status?.downloadProgress).toBe(30)
    stop()
  })

  it("stops listening once it is stopped", async () => {
    const stop = startUpdateWatch()
    await vi.waitFor(() => expect(api.requestUpdateCheck).toHaveBeenCalled())
    stop()

    notifySubscribers({ type: "update-status", data: status({ stage: "Ready" }) })
    expect(useUpdateStore.getState().status?.stage).not.toBe("Ready")
  })
})
