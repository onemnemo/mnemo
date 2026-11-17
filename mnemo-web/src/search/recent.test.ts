// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest"

import { tabs, useTabs } from "@/app/tabs/store"
import { modelOf } from "@/app/tabs/model"

import { pushRecent, readRecent, RECENT_LIMIT, resolveRecent, startRecentRecording } from "./recent"
import type { Hit } from "./types"

beforeEach(() => localStorage.clear())

describe("pushRecent", () => {
  it("puts the newest first and never lists an item twice", () => {
    let list = pushRecent([], { kind: "note", id: "a" })
    list = pushRecent(list, { kind: "deck", id: "b" })
    list = pushRecent(list, { kind: "note", id: "a" })
    expect(list).toEqual([
      { kind: "note", id: "a" },
      { kind: "deck", id: "b" },
    ])
  })

  it("keeps at most eight", () => {
    let list: ReturnType<typeof pushRecent> = []
    for (let i = 0; i < 12; i++) list = pushRecent(list, { kind: "note", id: `n${i}` })
    expect(list).toHaveLength(RECENT_LIMIT)
    expect(list[0].id).toBe("n11")
  })

  it("tells a note from a deck with the same id", () => {
    const list = pushRecent([{ kind: "note", id: "x" }], { kind: "deck", id: "x" })
    expect(list).toHaveLength(2)
  })
})

describe("readRecent", () => {
  it("returns nothing for a missing, broken or mistyped entry", () => {
    expect(readRecent()).toEqual([])
    localStorage.setItem("mnemo.palette.recent", "{nope")
    expect(readRecent()).toEqual([])
    localStorage.setItem("mnemo.palette.recent", JSON.stringify([{ kind: "note", id: "a" }, { kind: "card", id: "c" }, 4]))
    expect(readRecent()).toEqual([{ kind: "note", id: "a" }])
  })
})

describe("resolveRecent", () => {
  const pool: Hit[] = [{ id: "note:a", kind: "note", entityId: "a", title: "A" }]

  it("drops items the pool no longer has", () => {
    expect(
      resolveRecent(
        [
          { kind: "note", id: "gone" },
          { kind: "note", id: "a" },
        ],
        pool,
      ).map((hit) => hit.title),
    ).toEqual(["A"])
  })
})

describe("startRecentRecording", () => {
  it("records the pages, decks and maps the active tab lands on, and nothing else", () => {
    const stop = startRecentRecording()
    tabs.start(modelOf(["overview"], 0))
    tabs.visit("notes/n1")
    tabs.visit("settings/trash")
    tabs.visit("flashcard-deck/d1")
    tabs.visit("mindmap/m1")
    stop()
    expect(readRecent()).toEqual([
      { kind: "map", id: "m1" },
      { kind: "deck", id: "d1" },
      { kind: "note", id: "n1" },
    ])
    useTabs.setState({ ready: false })
  })
})
