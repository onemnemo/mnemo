// @vitest-environment jsdom

/**
 * The tab store bound to the address bar and to storage: what a launch opens, what a moved
 * address becomes in the tab, and how the tab's own moves reach the address without growing the
 * browser's history.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { navigate, navigateTo, setHashForTabs, takeHashIntent } from "@/app/router"
import { useSettingsDialog } from "@/settings/dialog-store"
import { useSettingsStore } from "@/settings/store"

import { activeRoute, currentRoute, emptyModel } from "./model"
import { readStoredTabs, resetStorageState, writeStoredTabs } from "./storage"
import { tabs, useTabs } from "./store"
import { launchModel, startTabs } from "./sync"

let stop: (() => void) | undefined

function routes(): string[] {
  return useTabs.getState().tabs.map(currentRoute)
}

function settled(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 20))
}

beforeEach(async () => {
  localStorage.clear()
  resetStorageState()
  useSettingsStore.setState({ values: {} })
  useSettingsDialog.setState({ open: false, page: "General" })
  useTabs.setState({ ...emptyModel(), ready: false })
  window.location.replace("#")
  // The last test's address changes are still being delivered, and each carries its own address.
  await settled()
})

afterEach(() => {
  stop?.()
  stop = undefined
  vi.useRealTimers()
  localStorage.clear()
  resetStorageState()
  useSettingsStore.setState({ values: {} })
})

describe("what a launch opens", () => {
  it("lands on Home when nothing was saved", () => {
    const model = launchModel("")
    expect(model.tabs.map(currentRoute)).toEqual(["overview"])
  })

  it("brings saved tabs back as they were, on the tab that was showing", () => {
    writeStoredTabs(["notes/a", "mindmap/m1", "flashcard-deck/d1"], 1)

    const model = launchModel("")

    expect(model.tabs.map(currentRoute)).toEqual(["notes/a", "mindmap/m1", "flashcard-deck/d1"])
    expect(model.tabs[1].key).toBe(model.activeKey)
  })

  it("opens the page the Open to preference names in the tab already on it", () => {
    useSettingsStore.setState({ values: { "App.OpenTo": "flashcards" } })
    writeStoredTabs(["notes/a", "flashcards"], 0)

    const model = launchModel("")

    expect(model.tabs.map(currentRoute)).toEqual(["notes/a", "flashcards"])
    expect(model.tabs[1].key).toBe(model.activeKey)
  })

  it("opens it in a new tab when no tab is on it, and keeps the others", () => {
    useSettingsStore.setState({ values: { "App.OpenTo": "mindmap" } })
    writeStoredTabs(["notes/a"], 0)

    const model = launchModel("")

    expect(model.tabs.map(currentRoute)).toEqual(["notes/a", "mindmap"])
    expect(activeRoute(model)).toBe("mindmap")
  })

  it("lands on the preferred page when nothing was saved", () => {
    useSettingsStore.setState({ values: { "App.OpenTo": "flashcards" } })

    expect(launchModel("").tabs.map(currentRoute)).toEqual(["flashcards"])
  })

  it("falls back to Home for a preferred page that was removed", () => {
    useSettingsStore.setState({ values: { "App.OpenTo": "soma" } })

    expect(launchModel("").tabs.map(currentRoute)).toEqual(["overview"])
  })

  it("shows the deck where a saved session was, since a session does not survive a launch", () => {
    writeStoredTabs(["flashcard-session/d1/review/due"], 0)

    expect(launchModel("").tabs.map(currentRoute)).toEqual(["flashcard-deck/d1"])
  })

  it("keeps the saved tab when the address names the page it was already on", () => {
    writeStoredTabs(["notes/a", "mindmap/m1", "notes/a"], 2)

    const model = launchModel("#/notes/a")

    expect(model.tabs).toHaveLength(3)
    expect(model.tabs[2].key).toBe(model.activeKey)
  })

  it("seeds a first launch from the last route a profile from before the tabs left", () => {
    localStorage.setItem("mnemo.last-route", "#/mindmap/m1")

    expect(launchModel("").tabs.map(currentRoute)).toEqual(["mindmap/m1"])
  })

  it("seeds from the last note when the last route was the bare notes page", () => {
    localStorage.setItem("mnemo.last-route", "#/notes")
    localStorage.setItem("mnemo.notes.last-note", "n7")

    expect(launchModel("").tabs.map(currentRoute)).toEqual(["notes/n7"])
  })

  it("seeds a session as its deck, so an upgrade never reopens a study session", () => {
    localStorage.setItem("mnemo.last-route", "#/flashcard-session/d1/review/due")

    expect(launchModel("").tabs.map(currentRoute)).toEqual(["flashcard-deck/d1"])
  })

  it("does not seed once tabs were saved, or when a page is named", () => {
    localStorage.setItem("mnemo.last-route", "#/mindmap/m1")
    writeStoredTabs(["notes/a"], 0)
    expect(launchModel("").tabs.map(currentRoute)).toEqual(["notes/a"])

    localStorage.removeItem("mnemo.tabs")
    expect(launchModel("#/flashcards").tabs.map(currentRoute)).toEqual(["flashcards"])
  })

  it("treats an address that names a page like a named page", () => {
    writeStoredTabs(["notes/a", "notes/b"], 0)

    const model = launchModel("#/notes/b")

    expect(model.tabs).toHaveLength(2)
    expect(activeRoute(model)).toBe("notes/b")
  })
})

describe("the tabs on a window", () => {
  it("move the address to the active tab's route when they start", () => {
    writeStoredTabs(["notes/a", "mindmap/m1"], 1)

    stop = startTabs()

    expect(window.location.hash).toBe("#/mindmap/m1")
    expect(activeRoute(useTabs.getState())).toBe("mindmap/m1")
  })

  it("remove the keys the tabs replace", () => {
    localStorage.setItem("mnemo.last-route", "#/notes/a")
    localStorage.setItem("mnemo.notes.last-note", "a")

    stop = startTabs()

    expect(localStorage.getItem("mnemo.last-route")).toBeNull()
    expect(localStorage.getItem("mnemo.notes.last-note")).toBeNull()
  })

  it("add an entry to the active tab when the address moves", async () => {
    stop = startTabs()
    await settled()

    navigate("notes", "a")
    await settled()
    navigate("mindmap", "m1")
    await settled()

    expect(useTabs.getState().tabs[0].history).toEqual(["overview", "notes/a", "mindmap/m1"])
  })

  it("take a redirect as a replace, and drop the dead route from every history", async () => {
    stop = startTabs()
    await settled()
    navigate("notes", "gone")
    await settled()

    navigate("notes", { replace: true })
    await settled()

    expect(useTabs.getState().tabs[0].history).toEqual(["overview", "notes"])
    expect(window.location.hash).toBe("#/notes")
  })

  it("step back and forward by setting the address, never by adding to the browser's history", async () => {
    stop = startTabs()
    await settled()
    navigate("notes", "a")
    await settled()
    const entries = window.history.length

    tabs.back()
    await settled()

    expect(window.location.hash).toBe("#/overview")
    expect(window.history.length).toBe(entries)
    // The step was the store's own move, so it must not come back as a new entry.
    expect(useTabs.getState().tabs[0].history).toEqual(["overview", "notes/a"])
    expect(useTabs.getState().tabs[0].at).toBe(0)

    tabs.forward()
    await settled()
    expect(window.location.hash).toBe("#/notes/a")
    expect(useTabs.getState().tabs[0].at).toBe(1)
  })

  it("take each of two address changes in one task for its own route", async () => {
    stop = startTabs()
    await settled()

    setHashForTabs("notes/a")
    setHashForTabs("notes/b")
    await settled()

    expect(useTabs.getState().tabs[0].history).toEqual(["overview"])
    expect(takeHashIntent("notes/a")).toBeNull()

    navigate("notes", "a")
    await settled()
    expect(useTabs.getState().tabs[0].history).toEqual(["overview", "notes/a"])
  })

  it("follow the tab that is switched to", async () => {
    stop = startTabs()
    await settled()
    tabs.open("mindmap/m1")
    await settled()
    expect(window.location.hash).toBe("#/mindmap/m1")

    tabs.activate(useTabs.getState().tabs[0].key)
    await settled()

    expect(window.location.hash).toBe("#/overview")
    expect(useTabs.getState().tabs).toHaveLength(2)
  })

  it("opens the settings dialog for a settings link and leaves the tab where it was", async () => {
    stop = startTabs()
    navigateTo("#/notes/a")
    await settled()

    navigateTo("#/settings/Keyboard")
    await settled()

    expect(useSettingsDialog.getState()).toMatchObject({ open: true, page: "Keyboard" })
    expect(window.location.hash).toBe("#/notes/a")
    expect(useTabs.getState().tabs).toHaveLength(1)
    expect(useTabs.getState().tabs[0].history).toEqual(["overview", "notes/a"])
  })

  it("puts the address back on Home when a settings link is the first thing a window sees", async () => {
    window.location.replace("#/settings")
    await settled()

    stop = startTabs()
    await settled()

    expect(useSettingsDialog.getState()).toMatchObject({ open: true, page: "General" })
    expect(window.location.hash).toBe("#/overview")
    expect(routes()).toEqual(["overview"])
  })

  it("sends an old settings trash link to the trash page", async () => {
    stop = startTabs()
    navigateTo("#/settings/trash")
    await settled()

    expect(window.location.hash).toBe("#/trash")
    expect(useSettingsDialog.getState().open).toBe(false)
  })

  it("restores a tab saved on a settings page as Home, or the trash", () => {
    writeStoredTabs(["settings/keyboard", "settings/trash", "notes/a"], 0)

    expect(launchModel("").tabs.map(currentRoute)).toEqual(["overview", "trash", "notes/a"])
  })

  it("save what is open after a short delay, and when the page is hidden", () => {
    vi.useFakeTimers()
    stop = startTabs()
    tabs.open("notes/a")

    expect(readStoredTabs()?.routes).toEqual(["overview"])
    vi.advanceTimersByTime(200)
    expect(readStoredTabs()).toEqual({ routes: ["overview", "notes/a"], active: 1 })

    tabs.open("mindmap/m1")
    window.dispatchEvent(new Event("pagehide"))
    expect(readStoredTabs()?.routes).toEqual(["overview", "notes/a", "mindmap/m1"])
  })

  it("run twice in a row without opening the launch's tabs twice", () => {
    writeStoredTabs(["notes/a"], 0)

    stop = startTabs()
    stop()
    stop = startTabs()

    expect(routes()).toEqual(["notes/a"])
  })
})
