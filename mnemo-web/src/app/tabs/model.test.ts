import { describe, expect, it } from "vitest"

import {
  activate,
  activeRoute,
  activeTab,
  canCloseTabs,
  canStep,
  close,
  currentRoute,
  cycleTarget,
  jumpTarget,
  modelOf,
  neighbourTabs,
  move,
  open,
  prune,
  reopen,
  replaceCurrent,
  scrub,
  step,
  survivingNeighbour,
  tabsToClose,
  visit,
  type TabsModel,
} from "./model"

const strip = ["a", "b", "c", "d", "e"]

function routes(model: TabsModel): string[] {
  return model.tabs.map(currentRoute)
}

describe("the range a close verb takes down", () => {
  it("leaves only the tab it was raised on when closing the others", () => {
    expect(tabsToClose(strip, "c", "others")).toEqual(["a", "b", "d", "e"])
  })

  it("takes everything on the named side", () => {
    expect(tabsToClose(strip, "c", "left")).toEqual(["a", "b"])
    expect(tabsToClose(strip, "c", "right")).toEqual(["d", "e"])
  })

  it("takes nothing when the side is empty", () => {
    expect(tabsToClose(strip, "a", "left")).toEqual([])
    expect(tabsToClose(strip, "e", "right")).toEqual([])
    expect(tabsToClose(["a"], "a", "others")).toEqual([])
  })

  it("takes nothing for a tab the list does not hold", () => {
    expect(tabsToClose(strip, "z", "others")).toEqual([])
    expect(tabsToClose(strip, "z", "left")).toEqual([])
  })
})

describe("where the page lands when its own tab is closed", () => {
  it("steps to the right, and only falls left when nothing is there", () => {
    expect(survivingNeighbour(strip, ["c"], "c")).toBe("d")
    expect(survivingNeighbour(strip, ["e"], "e")).toBe("d")
  })

  it("skips the tabs that are going too rather than landing on one of them", () => {
    expect(survivingNeighbour(strip, tabsToClose(strip, "a", "others"), "c")).toBe("a")
  })

  it("lands on the tab the menu was raised on when the others go, wherever it sits", () => {
    for (const anchor of ["b", "c", "d", "e"]) {
      expect(survivingNeighbour(strip, tabsToClose(strip, anchor, "others"), "a")).toBe(anchor)
    }
  })

  it("lands on the anchor from either side of a one sided close", () => {
    expect(survivingNeighbour(strip, tabsToClose(strip, "c", "left"), "a")).toBe("c")
    expect(survivingNeighbour(strip, tabsToClose(strip, "c", "right"), "e")).toBe("c")
  })

  it("has nowhere to land when the whole strip goes", () => {
    expect(survivingNeighbour(strip, strip, "c")).toBeNull()
    expect(survivingNeighbour(strip, [], "z")).toBeNull()
  })
})

describe("a tab's own history", () => {
  it("adds an entry for each place the address moves to", () => {
    let model = modelOf(["overview"], 0)
    model = visit(model, "notes/a")
    model = visit(model, "notes/b")
    expect(activeTab(model)?.history).toEqual(["overview", "notes/a", "notes/b"])
    expect(activeRoute(model)).toBe("notes/b")
  })

  it("ignores a repeat of the current entry", () => {
    const model = visit(modelOf(["notes/a"], 0), "notes/a")
    expect(activeTab(model)?.history).toEqual(["notes/a"])
  })

  it("steps back and forward, and is stopped at both ends", () => {
    let model = visit(visit(modelOf(["overview"], 0), "notes/a"), "notes/b")
    expect(canStep(model, 1)).toBe(false)
    model = step(model, -1)
    expect(activeRoute(model)).toBe("notes/a")
    model = step(step(model, -1), -1)
    expect(activeRoute(model)).toBe("overview")
    expect(canStep(model, -1)).toBe(false)
    model = step(step(model, 1), 1)
    expect(activeRoute(model)).toBe("notes/b")
    expect(canStep(model, 1)).toBe(false)
  })

  it("drops the forward entries when it goes somewhere new from the middle", () => {
    let model = visit(visit(modelOf(["overview"], 0), "notes/a"), "notes/b")
    model = visit(step(step(model, -1), -1), "mindmap")
    expect(activeTab(model)?.history).toEqual(["overview", "mindmap"])
    expect(canStep(model, 1)).toBe(false)
  })

  it("replaces the current entry and keeps the rest", () => {
    let model = visit(modelOf(["overview"], 0), "notes/gone")
    model = replaceCurrent(model, "notes")
    expect(activeTab(model)?.history).toEqual(["overview", "notes"])
  })

  it("does not leave two of the same entry in a row after a replace", () => {
    let model = visit(modelOf(["notes"], 0), "notes/gone")
    model = replaceCurrent(model, "notes")
    expect(activeTab(model)?.history).toEqual(["notes"])
    expect(activeTab(model)?.at).toBe(0)
  })

  it("keeps each tab's history to itself", () => {
    let model = open(visit(modelOf(["overview"], 0), "notes/a"), "mindmap")
    model = visit(model, "mindmap/m1")
    model = activate(model, model.tabs[0].key)
    expect(canStep(model, -1)).toBe(true)
    expect(activeTab(model)?.history).toEqual(["overview", "notes/a"])
  })
})

describe("sessions", () => {
  it("is replaced by the page that follows it rather than left behind", () => {
    let model = visit(modelOf(["flashcard-deck/d1"], 0), "flashcard-session/d1/review/due")
    model = visit(model, "notes/a")
    expect(activeTab(model)?.history).toEqual(["flashcard-deck/d1", "notes/a"])
  })

  it("is dropped from the history when the tab steps back out of it", () => {
    let model = visit(modelOf(["flashcard-deck/d1"], 0), "flashcard-session/d1/review/due")
    model = step(model, -1)
    expect(activeTab(model)?.history).toEqual(["flashcard-deck/d1"])
    expect(canStep(model, 1)).toBe(false)
  })

  it("becomes its deck when the tab is switched away from", () => {
    let model = visit(modelOf(["flashcard-deck/d1"], 0), "flashcard-session/d1/review/due")
    model = open(model, "overview")
    expect(routes(model)).toEqual(["flashcard-deck/d1", "overview"])
    expect(model.tabs[0].history).toEqual(["flashcard-deck/d1"])
  })

  it("becomes its deck when it was the only entry", () => {
    const model = open(modelOf(["flashcard-test/d9"], 0), "overview")
    expect(routes(model)).toEqual(["flashcard-deck/d9", "overview"])
  })
})

describe("opening and closing tabs", () => {
  it("opens a tab at the end, or beside a named one, and switches to it", () => {
    const base = modelOf(["a", "b", "c"], 0)
    const end = open(base, "new")
    expect(routes(end)).toEqual(["a", "b", "c", "new"])
    expect(activeRoute(end)).toBe("new")

    const beside = open(base, "new", { after: base.tabs[0].key })
    expect(routes(beside)).toEqual(["a", "new", "b", "c"])
  })

  it("opens in the background without changing the tab on screen", () => {
    const base = modelOf(["a", "b"], 0)
    const model = open(base, "new", { activate: false, after: base.activeKey })
    expect(routes(model)).toEqual(["a", "new", "b"])
    expect(model.activeKey).toBe(base.activeKey)
  })

  it("keeps a lone Home tab open and closes any other", () => {
    expect(canCloseTabs(modelOf(["overview"], 0))).toBe(false)
    expect(canCloseTabs(modelOf(["notes"], 0))).toBe(true)
    expect(canCloseTabs(modelOf(["overview", "overview"], 0))).toBe(true)
  })

  it("lands on the right neighbour when the active tab closes, then the left", () => {
    const base = modelOf(["a", "b", "c"], 1)
    expect(activeRoute(close(base, [base.activeKey]))).toBe("c")

    const last = modelOf(["a", "b", "c"], 2)
    expect(activeRoute(close(last, [last.activeKey]))).toBe("b")
  })

  it("leaves the active tab alone when another one closes", () => {
    const base = modelOf(["a", "b", "c"], 0)
    const model = close(base, [base.tabs[2].key])
    expect(model.activeKey).toBe(base.activeKey)
  })

  it("opens Home in place of the last tab to close", () => {
    const base = modelOf(["notes/a"], 0)
    const model = close(base, [base.activeKey])
    expect(routes(model)).toEqual(["overview"])
    expect(model.activeKey).toBe(model.tabs[0].key)
  })

  it("closes a whole range in one update", () => {
    const base = modelOf(["a", "b", "c", "d"], 3)
    const model = close(base, tabsToClose(base.tabs.map((tab) => tab.key), base.tabs[2].key, "left"))
    expect(routes(model)).toEqual(["c", "d"])
  })

  it("keeps the same model when the keys name no tab", () => {
    const base = modelOf(["a", "b"], 0)
    expect(close(base, ["missing"])).toBe(base)
  })

  it("reorders a tab and leaves the others in order", () => {
    const base = modelOf(["a", "b", "c"], 0)
    expect(routes(move(base, base.tabs[0].key, 2))).toEqual(["b", "c", "a"])
    expect(move(base, base.tabs[1].key, 1)).toBe(base)
  })
})

describe("reopening closed tabs", () => {
  it("brings back the last closed tab in the slot it left and switches to it", () => {
    const base = modelOf(["a", "b", "c"], 0)
    const closed = close(base, [base.tabs[1].key])
    const back = reopen(closed)
    expect(routes(back)).toEqual(["a", "b", "c"])
    expect(activeRoute(back)).toBe("b")
  })

  it("reopens in the reverse of the order they were closed", () => {
    const base = modelOf(["a", "b", "c"], 0)
    const closed = close(close(base, [base.tabs[1].key]), [base.tabs[2].key])
    expect(activeRoute(reopen(closed))).toBe("c")
    expect(activeRoute(reopen(reopen(closed)))).toBe("b")
  })

  it("remembers the deck of a session that was closed", () => {
    const base = modelOf(["flashcard-session/d1/review/due", "overview"], 1)
    const closed = close(base, [base.tabs[0].key])
    expect(activeRoute(reopen(closed))).toBe("flashcard-deck/d1")
  })

  it("keeps only the last ten", () => {
    let model = modelOf(Array.from({ length: 13 }, (_, i) => `notes/${i}`), 12)
    for (let i = 0; i < 12; i += 1) model = close(model, [model.tabs[0].key])
    expect(model.closed).toHaveLength(10)
    expect(model.closed[0].route).toBe("notes/2")
  })

  it("puts a closed last tab back in place of the Home tab that replaced it", () => {
    const base = modelOf(["notes/a"], 0)
    const back = reopen(close(base, [base.tabs[0].key]))
    expect(routes(back)).toEqual(["notes/a"])
    expect(activeRoute(back)).toBe("notes/a")
  })

  it("keeps a lone Home tab that has been used", () => {
    const base = modelOf(["notes/a", "notes/b"], 1)
    const closed = visit(close(base, [base.tabs[0].key]), "overview")
    expect(routes(reopen(closed))).toEqual(["notes/a", "overview"])
  })

  it("does nothing when nothing was closed", () => {
    const base = modelOf(["a"], 0)
    expect(reopen(base)).toBe(base)
  })
})

describe("a route whose item is gone", () => {
  it("leaves every history and lands each tab on the entry before it", () => {
    let model = visit(visit(modelOf(["overview"], 0), "notes/x"), "notes/y")
    model = open(model, "notes/x")
    model = scrub(model, "notes/x", "notes")
    expect(model.tabs[0].history).toEqual(["overview", "notes/y"])
    expect(currentRoute(model.tabs[0])).toBe("notes/y")
    expect(model.tabs[1].history).toEqual(["notes"])
  })

  it("collapses entries that become neighbours", () => {
    let model = visit(visit(visit(modelOf(["notes"], 0), "notes/x"), "notes/y"), "notes/x")
    model = scrub(model, "notes/y", "notes")
    expect(model.tabs[0].history).toEqual(["notes", "notes/x"])
  })

  it("returns the same model when no history holds it", () => {
    const base = modelOf(["a"], 0)
    expect(scrub(base, "zzz", "a")).toBe(base)
  })

  it("drops tabs whose page no longer exists at a restore without remembering them", () => {
    const base = modelOf(["notes/live", "notes/dead", "flashcard-deck/live"], 1)
    const model = prune(base, (route) => route !== "notes/dead")
    expect(routes(model)).toEqual(["notes/live", "flashcard-deck/live"])
    expect(activeRoute(model)).toBe("flashcard-deck/live")
    expect(model.closed).toEqual([])
  })

  it("opens Home when every restored tab is gone", () => {
    const model = prune(modelOf(["notes/dead"], 0), () => false)
    expect(routes(model)).toEqual(["overview"])
  })
})

describe("shortcut targets", () => {
  const four = modelOf(["overview", "notes/a", "notes/b", "mindmap/m1"], 0)

  it("cycles both ways and wraps at the ends", () => {
    expect(currentRoute(cycleTarget(four, 1)!)).toBe("notes/a")
    expect(currentRoute(cycleTarget(four, -1)!)).toBe("mindmap/m1")
  })

  it("jumps by position and to the last tab, and finds nothing past the end", () => {
    expect(currentRoute(jumpTarget(four, 3)!)).toBe("notes/b")
    expect(currentRoute(jumpTarget(four, "last")!)).toBe("mindmap/m1")
    expect(jumpTarget(four, 8)).toBeUndefined()
  })

  it("names each neighbour once and never the active tab", () => {
    expect(neighbourTabs(four).map(currentRoute)).toEqual(["notes/a", "mindmap/m1"])
    expect(neighbourTabs(modelOf(["overview", "notes/a"], 0)).map(currentRoute)).toEqual(["notes/a"])
    expect(neighbourTabs(modelOf(["overview"], 0))).toEqual([])
  })
})
