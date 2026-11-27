// @vitest-environment jsdom

/** App.EnableToasts turns off the pop-up card, so disabling it spawns nothing on screen. */

import { afterEach, describe, expect, it } from "vitest"

import { useSettingsStore } from "@/settings/store"

import { toast, useToastStore } from "./toast"

afterEach(() => {
  useSettingsStore.setState({ values: {}, secrets: {}, loaded: false, failed: false })
  useToastStore.setState({ toasts: [] })
})

describe("toast spawn", () => {
  it("shows a pop-up when App.EnableToasts is on (the default)", () => {
    useToastStore.getState().spawn("info", "Saved")

    expect(useToastStore.getState().toasts).toHaveLength(1)
  })

  it("skips the pop-up when App.EnableToasts is off", () => {
    useSettingsStore.setState((s) => ({ values: { ...s.values, "App.EnableToasts": false } }))

    useToastStore.getState().spawn("info", "Saved")

    expect(useToastStore.getState().toasts).toHaveLength(0)
  })
})

describe("progress toast lifecycle", () => {
  it("stays visible until its existing card becomes a final receipt", () => {
    const id = toast.progress("Backing up", { description: "C:\\Backups\\mnemo.mnemo-backup" })

    expect(useToastStore.getState().toasts).toEqual([
      expect.objectContaining({ id, type: "progress", durationMs: 0, revision: 0 }),
    ])

    toast.update(id, {
      type: "success",
      title: "Backup complete",
      description: "C:\\Backups\\mnemo.mnemo-backup",
    })

    expect(useToastStore.getState().toasts).toEqual([
      expect.objectContaining({
        id,
        type: "success",
        title: "Backup complete",
        durationMs: 5000,
        revision: 1,
      }),
    ])
  })

  it("removes a cancelled operation", () => {
    const id = toast.progress("Backing up")

    toast.dismiss(id)

    expect(useToastStore.getState().toasts).toHaveLength(0)
  })
})
