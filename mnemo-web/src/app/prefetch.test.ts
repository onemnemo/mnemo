// @vitest-environment jsdom

/**
 * Which routes a launch warms, and when it warms nothing.
 *
 * The warm-up is invisible when it works and invisible when it does not, so the only thing
 * standing between "we prefetch the resumed route" and "we prefetch nothing, silently" is
 * this file. The scheduler is injected rather than waited on: what matters is which routes
 * get asked for, not how long the browser sat idle first.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useSettingsStore } from "@/settings/store"

import { modelOf } from "./tabs/model"
import { useTabs } from "./tabs/store"
import { queryClient } from "./query-client"
import { startRoutePrefetch, warmTabRoute } from "./prefetch"

// Stubbed rather than spied on: the real one starts dynamic imports, and a suite that
// pulls ten page modules into jsdom is measuring something other than the warm-up.
// DEFAULT_ROUTE comes along because the router reads it from the same module.
const warmRoute = vi.hoisted(() => vi.fn())
vi.mock("@/app/routes", () => ({ warmRoute, DEFAULT_ROUTE: "overview" }))

/** Runs the warm-up on demand, standing in for the browser's idle period. */
function manualSchedule() {
  let pending: (() => void) | undefined
  const schedule = (run: () => void) => {
    pending = run
    return () => {
      pending = undefined
    }
  }
  return {
    schedule,
    /** Fires the scheduled warm-up, as an idle period would. */
    idle(): void {
      pending?.()
    },
  }
}

beforeEach(() => {
  localStorage.clear()
  warmRoute.mockClear()
})

/** What the last session left: the tabs it had and which one was showing. */
function leaveTabs(routes: string[], active = 0): void {
  localStorage.setItem("mnemo.tabs", JSON.stringify({ tabs: routes.map((route) => ({ route })), active }))
}

afterEach(() => {
  localStorage.clear()
})

describe("startRoutePrefetch", () => {
  it("warms the route the window would resume on", () => {
    leaveTabs(["overview", "flashcard-deck/d1"], 1)
    const timer = manualSchedule()

    startRoutePrefetch(timer.schedule)
    timer.idle()

    expect(warmRoute).toHaveBeenCalledTimes(1)
    expect(warmRoute).toHaveBeenCalledWith("#/flashcard-deck/d1")
  })

  it("warms only the tab that was showing, not every tab", () => {
    leaveTabs(["notes/n1", "mindmap/m1"], 0)
    const timer = manualSchedule()

    startRoutePrefetch(timer.schedule)
    timer.idle()

    expect(warmRoute).toHaveBeenCalledTimes(1)
    expect(warmRoute).toHaveBeenCalledWith("#/notes/n1")
  })

  it("warms the page the Open to preference will activate, not the saved one", () => {
    useSettingsStore.setState({ values: { "App.OpenTo": "mindmap" } })
    leaveTabs(["notes/n1"], 0)
    const timer = manualSchedule()

    startRoutePrefetch(timer.schedule)
    timer.idle()
    useSettingsStore.setState({ values: {} })

    expect(warmRoute).toHaveBeenCalledWith("#/mindmap")
    expect(warmRoute).not.toHaveBeenCalledWith("#/notes/n1")
  })

  it("warms the page the launch address names", () => {
    window.location.replace("#/flashcard-deck/d9")
    leaveTabs(["notes/n1"], 0)
    const timer = manualSchedule()

    startRoutePrefetch(timer.schedule)
    timer.idle()
    window.location.replace("#")

    expect(warmRoute).toHaveBeenCalledWith("#/flashcard-deck/d9")
  })

  it("warms nothing on a profile that has never been anywhere", () => {
    const timer = manualSchedule()

    startRoutePrefetch(timer.schedule)
    timer.idle()

    expect(warmRoute).not.toHaveBeenCalled()
  })

  it("does nothing until the scheduler says so", () => {
    leaveTabs(["settings"])
    const timer = manualSchedule()

    startRoutePrefetch(timer.schedule)

    // The point of the whole thing: it competes with nothing during the paint.
    expect(warmRoute).not.toHaveBeenCalled()
  })

  it("can be called off before it runs", () => {
    leaveTabs(["settings"])
    const timer = manualSchedule()

    startRoutePrefetch(timer.schedule)()
    timer.idle()

    expect(warmRoute).not.toHaveBeenCalled()
  })

  it("is inert by default, so a mounted shell in a test fetches nothing", () => {
    // The default scheduler is chosen at import time from the mode, and tests run in one
    // where warming ten chunks nothing awaits is only a source of stray rejections.
    leaveTabs(["settings"])

    startRoutePrefetch()

    expect(warmRoute).not.toHaveBeenCalled()
  })
})

describe("warming a tab", () => {
  const prefetch = vi.spyOn(queryClient, "prefetchQuery").mockResolvedValue(undefined)

  beforeEach(() => {
    prefetch.mockClear()
    useTabs.setState({ ...modelOf(["overview"], 0), ready: true })
  })

  it("warms the chunk and the note for a note tab", () => {
    warmTabRoute("notes/n1")

    expect(warmRoute).toHaveBeenCalledWith("#/notes/n1")
    expect(prefetch).toHaveBeenCalledTimes(1)
    expect(prefetch.mock.calls[0][0]).toMatchObject({ queryKey: ["notes", "note", "n1"], staleTime: 30_000 })
  })

  it("warms the deck summary for a deck tab", () => {
    warmTabRoute("flashcard-deck/d1")

    expect(prefetch.mock.calls[0][0]).toMatchObject({ queryKey: ["flashcards", "deck", "d1", "summary"], staleTime: 30_000 })
  })

  it("warms the map for a map tab", () => {
    warmTabRoute("mindmap/m1")

    expect(prefetch).toHaveBeenCalledTimes(1)
    expect(prefetch.mock.calls[0][0]).toMatchObject({ staleTime: 30_000 })
  })

  it("leaves the data alone when the tab shows the page already on screen", () => {
    useTabs.setState({ ...modelOf(["notes/n1", "notes/n2"], 0), ready: true })

    warmTabRoute("notes/n1")

    expect(warmRoute).toHaveBeenCalledWith("#/notes/n1")
    expect(prefetch).not.toHaveBeenCalled()
  })

  it("still warms another note while one is on screen", () => {
    useTabs.setState({ ...modelOf(["notes/n1", "notes/n2"], 0), ready: true })

    warmTabRoute("notes/n2")

    expect(prefetch).toHaveBeenCalledTimes(1)
  })

  it("skips the data while a mutation is running", () => {
    useTabs.setState({ ...modelOf(["overview"], 0), ready: true })
    const mutating = vi.spyOn(queryClient, "isMutating").mockReturnValue(1)

    warmTabRoute("notes/n9")

    expect(warmRoute).toHaveBeenCalledWith("#/notes/n9")
    expect(prefetch).not.toHaveBeenCalled()
    mutating.mockRestore()
  })

  it("fetches no item for a page with none", () => {
    warmTabRoute("settings/general")

    expect(warmRoute).toHaveBeenCalledWith("#/settings/general")
    expect(prefetch).not.toHaveBeenCalled()
  })
})
