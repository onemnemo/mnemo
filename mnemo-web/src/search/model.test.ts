import { describe, expect, it } from "vitest"

import type { GlobalSearchResponseDto, SearchResultItemDto, SearchResultGroupDto } from "@/api/types"

import {
  activeIndex,
  editedCutoff,
  GROUP_CAP,
  hostAnswerOf,
  mergeKind,
  NO_FILTERS,
  searchView,
  settledActive,
  tagList,
  taggedPages,
  tagView,
  titleHas,
  type Filters,
  type HostAnswer,
  type SearchInput,
} from "./model"
import type { Hit } from "./types"

function hit(partial: Partial<Hit> & Pick<Hit, "kind" | "title">): Hit {
  const entityId = partial.entityId ?? partial.title.toLowerCase().replace(/\W+/g, "-")
  return { id: `${partial.kind}:${entityId}`, entityId, ...partial }
}

const NOW = new Date("2026-11-17T12:00:00").getTime()
const DAY = 86_400_000

function item(partial: Partial<SearchResultItemDto> & Pick<SearchResultItemDto, "id" | "type" | "title">): SearchResultItemDto {
  return {
    providerId: "p",
    subtitle: null,
    preview: null,
    groupName: "",
    groupId: null,
    score: 1,
    href: null,
    flashcard: null,
    folderId: null,
    deckId: null,
    modifiedAt: null,
    ...partial,
  }
}

function group(groupKey: string, items: SearchResultItemDto[], extra: Partial<SearchResultGroupDto> = {}): SearchResultGroupDto {
  return {
    groupKey,
    groupDisplayName: groupKey,
    groupOrder: 1,
    resultType: "note",
    items,
    totalMatched: items.length,
    hasMore: false,
    ...extra,
  }
}

function response(...groups: SearchResultGroupDto[]): GlobalSearchResponseDto {
  return { groups }
}

function input(partial: Partial<SearchInput> & Pick<SearchInput, "pool" | "query">): SearchInput {
  return { host: null, filters: NO_FILTERS, now: NOW, ...partial }
}

const filters = (partial: Partial<Filters>): Filters => ({ ...NO_FILTERS, ...partial })

describe("hostAnswerOf", () => {
  it("maps bare Host ids to prefixed palette ids and reads the totals", () => {
    const answer = hostAnswerOf(
      "cell",
      response(
        group("notes", [item({ id: "n1", type: "note", title: "Cells", modifiedAt: "2026-11-16T10:00:00Z", preview: "the cell wall" })], {
          totalMatched: 9,
        }),
        group("flashcards", [
          item({
            id: "c1",
            type: "flashcard",
            title: "front",
            deckId: "d1",
            flashcard: { deckId: "d1", deckTitle: "Biology", frontText: "What is a cell?", backText: "The unit of life", tags: [] },
          }),
        ]),
        group("mindmaps", [item({ id: "m1", type: "mindmap", title: "Cell map" })]),
        group("settings", [item({ id: "Appearance.Theme", type: "setting", title: "Appearance.Theme" })]),
      ),
    )

    expect(answer.hits.map((h) => h.id)).toEqual(["note:n1", "card:c1", "map:m1"])
    expect(answer.hits[0]).toMatchObject({ snippet: "the cell wall", href: "#/notes/n1" })
    expect(answer.hits[1]).toMatchObject({ title: "What is a cell?", back: "The unit of life", deckId: "d1", context: "Biology" })
    expect(answer.totals).toEqual({ note: 9, card: 1, map: 1 })
  })

  it("ignores groups the palette does not list", () => {
    const answer = hostAnswerOf("a", response(group("decks", [item({ id: "d", type: "deck", title: "D" })])))
    expect(answer.hits).toEqual([])
  })
})

describe("mergeKind", () => {
  const pool = [hit({ kind: "note", title: "Alpha", entityId: "a" }), hit({ kind: "note", title: "Beta", entityId: "b" })]

  it("keeps pool order, then appends Host-only hits in Host order", () => {
    const host = [
      hit({ kind: "note", title: "Zed", entityId: "z", snippet: "z text" }),
      hit({ kind: "note", title: "Beta", entityId: "b", snippet: "beta text" }),
      hit({ kind: "note", title: "Yak", entityId: "y" }),
    ]
    expect(mergeKind(pool, host).map((h) => h.id)).toEqual(["note:a", "note:b", "note:z", "note:y"])
  })

  it("takes the Host snippet for a hit the pool already has", () => {
    const merged = mergeKind(pool, [hit({ kind: "note", title: "Beta", entityId: "b", snippet: "beta text" })])
    expect(merged[1].snippet).toBe("beta text")
    expect(merged[0].snippet).toBeUndefined()
  })

  it("fills a time the pool lacks from the Host", () => {
    const bare = [hit({ kind: "map", title: "M", entityId: "m" })]
    const merged = mergeKind(bare, [hit({ kind: "map", title: "M", entityId: "m", touchedAt: 5 })])
    expect(merged[0]).toMatchObject({ touchedAt: 5 })
  })
})

describe("searchView", () => {
  const pool = [
    hit({ kind: "note", title: "Cell biology" }),
    hit({ kind: "note", title: "Cellular respiration" }),
    hit({ kind: "deck", title: "Cell deck" }),
    hit({ kind: "map", title: "Cell map" }),
    hit({ kind: "route", title: "Notes", entityId: "notes" }),
  ]

  it("lists notes, cards, decks, maps and destinations in that order", () => {
    const host: HostAnswer = {
      query: "cell",
      hits: [hit({ kind: "card", title: "What is a cell?", entityId: "c1", deckId: "d" })],
      totals: { card: 1 },
      capped: {},
    }
    const view = searchView(input({ pool: [...pool, hit({ kind: "route", title: "Cells page", entityId: "cells" })], host, query: "cell" }))
    expect(view.groups.map((g) => g.key)).toEqual(["note", "card", "deck", "map", "route"])
  })

  it("puts title matches first and appends Host-only note hits after them", () => {
    const host: HostAnswer = {
      query: "cell",
      hits: [hit({ kind: "note", title: "Lecture 3", entityId: "l3", snippet: "the cell cycle" })],
      totals: { note: 3 },
      capped: {},
    }
    const view = searchView(input({ pool, host, query: "cell" }))
    expect(view.groups[0].hits.map((h) => h.title)).toEqual(["Cell biology", "Cellular respiration", "Lecture 3"])
  })

  it("caps a group beside others and shows more behind its chip", () => {
    const many = Array.from({ length: 12 }, (_, i) => hit({ kind: "note", title: `Cell ${i}` }))
    const plain = searchView(input({ pool: many, query: "cell" }))
    expect(plain.groups[0].hits).toHaveLength(GROUP_CAP)
    const chip = searchView(input({ pool: many, query: "cell", filters: filters({ chip: "note" }) }))
    expect(chip.groups[0].hits).toHaveLength(12)
  })

  it("shows only the chosen kind, and no destinations", () => {
    const view = searchView(input({ pool, query: "cell", filters: filters({ chip: "deck" }) }))
    expect(view.groups.map((g) => g.key)).toEqual(["deck"])
  })

  it("keeps the row by id when Host rows arrive above it", () => {
    const before = searchView(input({ pool, query: "cell" })).flat
    const host: HostAnswer = {
      query: "cell",
      hits: [hit({ kind: "card", title: "A cell card", entityId: "c1" })],
      totals: { card: 1 },
      capped: {},
    }
    const after = searchView(input({ pool, host, query: "cell" })).flat
    const active = before.find((h) => h.title === "Cell deck")!.id
    const ids = (hits: Hit[]) => hits.map((h) => h.id)
    expect(activeIndex(ids(before), active)).toBe(2)
    expect(activeIndex(ids(after), active)).toBe(3)
    expect(after[activeIndex(ids(after), active)].title).toBe("Cell deck")
  })

  describe("counts", () => {
    it("uses the pool count until the Host answers, and leaves cards unknown", () => {
      const counts = searchView(input({ pool, query: "cell" })).counts
      expect(counts.note).toEqual({ n: 2, capped: false })
      expect(counts.card).toEqual({ n: null, capped: false })
      expect(counts.deck.n).toBe(1)
    })

    it("uses the Host total, not the rows on hand, once it answers", () => {
      const host: HostAnswer = { query: "cell", hits: [], totals: { note: 40, card: 12 }, capped: {} }
      const counts = searchView(input({ pool, host, query: "cell" })).counts
      expect(counts.note.n).toBe(40)
      expect(counts.card.n).toBe(12)
      expect(counts.map.n).toBe(1)
    })

    it("marks a capped card count", () => {
      const host: HostAnswer = { query: "cell", hits: [], totals: { card: 300 }, capped: { card: true } }
      const counts = searchView(input({ pool, host, query: "cell" })).counts
      expect(counts.card.capped).toBe(true)
    })

    it("counts the rows on hand once a filter is set", () => {
      const host: HostAnswer = { query: "cell", hits: [], totals: { note: 40 }, capped: {} }
      const counts = searchView(input({ pool, host, query: "cell", filters: filters({ titleOnly: true }) })).counts
      expect(counts.note).toEqual({ n: 2, capped: false })
    })

    it("counts a kind at zero when nothing of it matches", () => {
      const counts = searchView(input({ pool, query: "respiration" })).counts
      expect(counts.deck.n).toBe(0)
    })
  })

  describe("filters", () => {
    const dated = [
      hit({ kind: "note", title: "Today note", touchedAt: NOW - 1000 }),
      hit({ kind: "note", title: "Week note", touchedAt: NOW - 3 * DAY }),
      hit({ kind: "note", title: "Old note", touchedAt: NOW - 60 * DAY }),
      hit({ kind: "note", title: "Undated note" }),
      hit({ kind: "deck", title: "Note deck", touchedAt: NOW - 2 * DAY }),
    ]
    const titles = (f: Partial<Filters>, extra: Partial<SearchInput> = {}) =>
      searchView(input({ pool: dated, query: "note", filters: filters(f), ...extra })).flat.map((h) => h.title)

    it("limits to Today, Past week and Past month, leaving out anything undated", () => {
      expect(titles({ edited: "today" })).toEqual(["Today note"])
      expect(titles({ edited: "week" })).toEqual(["Week note", "Today note", "Note deck"])
      expect(titles({ edited: "month" })).toEqual(["Week note", "Today note", "Note deck"])
    })

    it("drops body and card text matches under Title only", () => {
      const host: HostAnswer = {
        query: "cell",
        hits: [
          hit({ kind: "note", title: "Lecture", entityId: "l", snippet: "the cell cycle" }),
          hit({ kind: "card", title: "Where is the cell wall?", entityId: "c" }),
          hit({ kind: "card", title: "Wall", entityId: "c2", back: "of the cell" }),
        ],
        totals: {},
        capped: {},
      }
      const view = searchView(
        input({ pool: [hit({ kind: "note", title: "Cell notes" })], host, query: "cell", filters: filters({ titleOnly: true }) }),
      )
      expect(view.flat.map((h) => h.title)).toEqual(["Cell notes", "Where is the cell wall?"])
    })

    it("joins a card to its deck's last studied time", () => {
      const pool = [hit({ kind: "deck", title: "Biology", entityId: "d1", touchedAt: NOW - 1000 })]
      const host: HostAnswer = {
        query: "cell",
        hits: [hit({ kind: "card", title: "A cell", entityId: "c1", deckId: "d1" })],
        totals: {},
        capped: {},
      }
      const view = searchView(input({ pool, host, query: "cell", filters: filters({ edited: "today" }) }))
      expect(view.flat.map((h) => h.id)).toEqual(["card:c1"])
    })
  })
})

describe("tagView", () => {
  const pool = [
    hit({ kind: "deck", title: "Cycle deck", tags: ["biology"] }),
    hit({ kind: "note", title: "Cycle", tags: ["Biochem", "exam"] }),
    hit({ kind: "note", title: "Plain" }),
  ]

  it("lists pages and then decks with a matching tag, ignoring titles", () => {
    const groups = tagView(pool, "bio")
    expect(groups.map((g) => g.key)).toEqual(["note", "deck"])
    expect(groups.flatMap((g) => g.hits.map((h) => h.title))).toEqual(["Cycle", "Cycle deck"])
    expect(tagView(pool, "plain")).toEqual([])
  })

  it("matches any tag of a page, case-insensitively", () => {
    expect(tagView(pool, "EXAM")[0].hits.map((h) => h.title)).toEqual(["Cycle"])
  })
})

describe("tagList", () => {
  it("counts the tags in use across pages and decks, most used first, merging spellings", () => {
    const pool = [
      hit({ kind: "note", title: "A", tags: ["Bio", "exam"] }),
      hit({ kind: "note", title: "B", tags: ["bio"] }),
      hit({ kind: "deck", title: "C", tags: ["bio", "lang"] }),
      hit({ kind: "map", title: "D", tags: ["ignored"] }),
      hit({ kind: "note", title: "E" }),
    ]
    expect(tagList(pool)).toEqual([
      { tag: "Bio", count: 3 },
      { tag: "exam", count: 1 },
      { tag: "lang", count: 1 },
    ])
  })

  it("is empty when nothing is tagged", () => {
    expect(tagList([hit({ kind: "note", title: "A" })])).toEqual([])
  })
})

describe("helpers", () => {
  it("starts Today at local midnight", () => {
    const start = new Date(editedCutoff("today", NOW))
    expect([start.getHours(), start.getMinutes()]).toEqual([0, 0])
    expect(editedCutoff("week", NOW)).toBe(NOW - 7 * DAY)
  })

  it("matches titles on every word", () => {
    const h = hit({ kind: "note", title: "The Krebs Cycle" })
    expect(titleHas(h, ["krebs", "cycle"])).toBe(true)
    expect(titleHas(h, ["krebs", "glycolysis"])).toBe(false)
  })

  it("has no active row until one is chosen", () => {
    expect(activeIndex(["a", "b"], null)).toBe(-1)
    expect(activeIndex(["a", "b"], "gone")).toBe(-1)
    expect(activeIndex(["a", "b"], "b")).toBe(1)
  })

  it("activates the first row only when asked to, and keeps a valid one", () => {
    expect(settledActive(["a", "b"], null, true)).toBe("a")
    expect(settledActive(["a", "b"], null, false)).toBeNull()
    expect(settledActive(["a", "b"], "b", true)).toBe("b")
    expect(settledActive(["a", "b"], "gone", true)).toBe("a")
    expect(settledActive([], null, true)).toBeNull()
  })

  it("drops identical cards of one deck", () => {
    const card = (id: string, deckId: string, front: string) =>
      item({ id, type: "flashcard", title: front, deckId, flashcard: { deckId, deckTitle: "D", frontText: front, backText: "b", tags: [] } })
    const answer = hostAnswerOf("x", response(group("flashcards", [card("1", "d1", "Q"), card("2", "d1", "Q"), card("3", "d2", "Q")])))
    expect(answer.hits.map((h) => h.id)).toEqual(["card:1", "card:3"])
  })

  it("lists a database once, ahead of pages that fit no better, and gives its page back under Notes", () => {
    const pool = [
      hit({ kind: "note", title: "Reading list", entityId: "host" }),
      hit({ kind: "note", title: "Reading list of 2025", entityId: "old" }),
      hit({ kind: "database", title: "Reading list", entityId: "db", pageNoteId: "host" }),
    ]
    const keys = (view: ReturnType<typeof searchView>) => view.groups.map((g) => [g.key, g.hits.map((h) => h.entityId)])
    expect(keys(searchView(input({ pool, query: "reading" })))).toEqual([["database", ["db"]], ["note", ["old"]]])
    expect(keys(searchView(input({ pool, query: "reading", filters: filters({ chip: "note" }) })))).toEqual([["note", ["host", "old"]]])
    expect(keys(searchView(input({ pool, query: "reading list of" })))).toEqual([["note", ["old"]]])
  })

  it("fills a page the Host found by its text from the pool and drops hidden ones", () => {
    const pool = [hit({ kind: "note", title: "Dune", entityId: "r1", place: "Reading list", emoji: "📕" })]
    const host: HostAnswer = {
      query: "spice",
      hits: [
        hit({ kind: "note", title: "Dune", entityId: "r1", snippet: "the spice" }),
        hit({ kind: "note", title: "Lost", entityId: "r2", snippet: "spice too" }),
      ],
      totals: { note: 2 },
      capped: {},
    }
    const view = searchView(input({ pool, host, query: "spice", hidden: new Set(["r2"]) }))
    expect(view.flat).toHaveLength(1)
    expect(view.flat[0]).toMatchObject({ entityId: "r1", place: "Reading list", emoji: "📕", snippet: "the spice" })
    expect(view.counts.note.n).toBe(1)
  })

  it("does not find a row by the name of its database", () => {
    const pool = [hit({ kind: "note", title: "Dune", entityId: "r1", place: "Reading list" })]
    expect(searchView(input({ pool, query: "reading" })).flat).toEqual([])
  })
})

describe("taggedPages", () => {
  const pool = [
    hit({ kind: "note", title: "Eigenvalues", tags: ["Maths"], touchedAt: 1 }),
    hit({ kind: "note", title: "Matrix rank", tags: ["maths", "exam"], touchedAt: 3 }),
    hit({ kind: "note", title: "Photosynthesis", tags: ["biology"], touchedAt: 2 }),
    hit({ kind: "deck", title: "Maths deck", tags: ["maths"], touchedAt: 4 }),
  ]

  it("keeps pages with the tag in any case, latest first, and leaves out decks", () => {
    expect(taggedPages(pool, "maths", "").map((each) => each.title)).toEqual(["Matrix rank", "Eigenvalues"])
  })

  it("narrows by every word of the query in the title", () => {
    expect(taggedPages(pool, "maths", "eigen").map((each) => each.title)).toEqual(["Eigenvalues"])
    expect(taggedPages(pool, "maths", "matrix eigen")).toEqual([])
  })
})
