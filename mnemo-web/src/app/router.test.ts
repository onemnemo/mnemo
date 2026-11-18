// @vitest-environment jsdom

/**
 * Navigation through the router: every move replaces the address so the tab store is the only
 * history, a redirect says so, and recovery forgets the saved tabs.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { readStoredTabs, resetStorageState, writeStoredTabs } from "@/app/tabs/storage"
import { useSettingsDialog } from "@/settings/dialog-store"

import { installBackgroundTabOpening, navigate, navigateTo, resetToOverview, takeHashIntent } from "./router"

beforeEach(() => {
  localStorage.clear()
  resetStorageState()
  window.location.replace("#/notes/abc")
})

afterEach(() => {
  localStorage.clear()
  resetStorageState()
  window.location.replace("#")
})

describe("resetToOverview", () => {
  it("forgets the saved tabs and points the hash at the overview", () => {
    writeStoredTabs(["notes/abc"], 0)

    resetToOverview()

    expect(readStoredTabs()).toBeNull()
    expect(window.location.hash).toBe("#/overview")
  })

  it("replaces the crashed entry instead of leaving it one step back", () => {
    const entries = window.history.length

    resetToOverview()

    expect(window.location.hash).toBe("#/overview")
    expect(window.history.length).toBe(entries)
  })

  it("stops later saves, so the crashed tabs are not written back before the reload", () => {
    resetToOverview()

    writeStoredTabs(["notes/abc"], 0)

    expect(readStoredTabs()).toBeNull()
  })
})

describe("navigateTo", () => {
  it("never adds a browser history entry", () => {
    const entries = window.history.length

    navigateTo("#/mindmap/m1")
    navigate("flashcard-deck", "d1")

    expect(window.location.hash).toBe("#/flashcard-deck/d1")
    expect(window.history.length).toBe(entries)
  })

  it("accepts a route written without the leading hash", () => {
    navigateTo("/trash")

    expect(window.location.hash).toBe("#/trash")
  })

  it("marks a redirect so the tab store replaces its entry", () => {
    navigate("flashcards", { replace: true })

    expect(takeHashIntent("flashcards")).toBe("replace")
    expect(takeHashIntent("flashcards")).toBeNull()
  })

  it("marks nothing for a plain navigation, which is a new entry", () => {
    navigate("flashcards")

    expect(takeHashIntent("flashcards")).toBeNull()
  })

  it("marks nothing when the address would not change, since nothing would take it", () => {
    navigateTo("#/notes/abc", { replace: true })

    expect(takeHashIntent("notes/abc")).toBeNull()
  })

  it("keeps the options out of the route's parameters", () => {
    navigate("flashcard-deck", "d1", { replace: true })

    expect(window.location.hash).toBe("#/flashcard-deck/d1")
  })
})

describe("a modified click", () => {
  let uninstall: (() => void) | undefined
  const open = vi.fn()

  beforeEach(() => {
    open.mockClear()
    uninstall = installBackgroundTabOpening(open)
  })

  afterEach(() => uninstall?.())

  function click(init: MouseEventInit): void {
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true, ...init }))
  }

  it("opens the page it navigates to in a background tab and leaves this one where it is", () => {
    click({ ctrlKey: true })
    navigate("notes", "other")

    expect(open).toHaveBeenCalledWith("notes/other")
    expect(window.location.hash).toBe("#/notes/abc")
  })

  it("counts a Ctrl press on a menu item, which acts on the release and sees no click", () => {
    document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, ctrlKey: true }))
    document.body.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, ctrlKey: true }))
    navigate("notes", "menu")

    expect(open).toHaveBeenCalledWith("notes/menu")
  })

  it("opens the settings dialog instead of a tab for a settings link", () => {
    click({ ctrlKey: true })
    navigateTo("#/settings/keyboard")

    expect(open).not.toHaveBeenCalled()
    expect(useSettingsDialog.getState()).toMatchObject({ open: true, page: "keyboard" })
    useSettingsDialog.getState().close()
  })

  it("does the same for Cmd", () => {
    click({ metaKey: true })
    navigateTo("#/mindmap/m1")

    expect(open).toHaveBeenCalledWith("mindmap/m1")
  })

  it("is spent by the one navigation it caused", () => {
    click({ ctrlKey: true })
    navigate("notes", "one")
    navigate("notes", "two")

    expect(open).toHaveBeenCalledTimes(1)
    expect(window.location.hash).toBe("#/notes/two")
  })

  it("leaves a plain click and a redirect alone", () => {
    click({})
    navigate("notes", "plain")
    click({ ctrlKey: true })
    navigate("notes", { replace: true })

    expect(open).not.toHaveBeenCalled()
  })

  it("is forgotten once uninstalled", () => {
    uninstall?.()
    uninstall = undefined
    click({ ctrlKey: true })
    navigate("notes", "later")

    expect(open).not.toHaveBeenCalled()
    expect(window.location.hash).toBe("#/notes/later")
  })
})
