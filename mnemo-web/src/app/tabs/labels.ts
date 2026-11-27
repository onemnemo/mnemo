import { STUDY_ALL } from "@/flashcards/session/study-all"
import type { LibraryItem } from "@/library/types"
import { ITEM_ICON } from "@/search/entity"

import { itemOfRoute, routeKeyOf, routeParamsOf } from "./route"

/** What a tab shows: a glyph, and a title the library or a fixed label supplies. */
export interface TabItem {
  /** The tab's key. */
  readonly id: string
  readonly route: string
  readonly title: string
  readonly icon: string
  /** A page's own emoji, drawn in place of the glyph. */
  readonly emoji: string | null
  /** Titles of the notes above this one, topmost first. */
  readonly parents: readonly string[]
}

/** Fixed labels the resolver needs, translated by the caller so this stays free of React. */
export interface TabLabels {
  home: string
  notes: string
  decks: string
  maps: string
  browse: string
  trash: string
  untitledNote: string
  untitledMap: string
  study: string
  studyAll: string
  studyOf: (deck: string) => string
  test: string
  testOf: (deck: string) => string
}

const ICON = {
  home: "house",
  note: ITEM_ICON.note,
  deck: ITEM_ICON.deck,
  map: ITEM_ICON.map,
  trash: "trash-2",
  study: "graduation-cap",
  browse: "search",
} as const

function describe(
  route: string,
  items: ReadonlyMap<string, LibraryItem>,
  labels: TabLabels,
): Pick<TabItem, "title" | "icon" | "emoji" | "parents"> {
  const key = routeKeyOf(route)
  const [first] = routeParamsOf(route)
  const bare = (title: string, icon: string) => ({ title, icon, emoji: null, parents: [] as string[] })

  switch (key) {
    case "notes": {
      const item = first ? items.get(`note:${first}`) : undefined
      if (!first) return bare(labels.notes, ICON.note)
      const parents: string[] = []
      for (let at = item?.parentNoteId; at; ) {
        const parent = items.get(`note:${at}`)
        if (!parent || parents.length > 12) break
        parents.unshift(parent.title.trim() || labels.untitledNote)
        at = parent.parentNoteId
      }
      return {
        title: item?.title.trim() || labels.untitledNote,
        icon: ICON.note,
        emoji: item?.icon ?? null,
        parents,
      }
    }
    case "flashcards":
      return bare(labels.decks, ICON.deck)
    case "flashcard-deck":
      return bare(items.get(`deck:${first}`)?.title.trim() || labels.decks, ICON.deck)
    case "flashcard-browse":
      return bare(labels.browse, ICON.browse)
    case "flashcard-session": {
      if (first === STUDY_ALL) return bare(labels.studyAll, ICON.study)
      const name = items.get(`deck:${first}`)?.title.trim()
      return bare(name ? labels.studyOf(name) : labels.study, ICON.study)
    }
    case "flashcard-test": {
      const name = items.get(`deck:${first}`)?.title.trim()
      return bare(name ? labels.testOf(name) : labels.test, ICON.study)
    }
    case "mindmap":
      return first ? bare(items.get(`map:${first}`)?.title.trim() || labels.untitledMap, ICON.map) : bare(labels.maps, ICON.map)
    case "trash":
      return bare(labels.trash, ICON.trash)
    default:
      return bare(labels.home, ICON.home)
  }
}

/** The library keyed the way `describe` looks items up. */
export function indexLibrary(items: readonly LibraryItem[]): Map<string, LibraryItem> {
  return new Map(items.map((item) => [`${item.kind}:${item.id}`, item]))
}

export function describeTab(
  id: string,
  route: string,
  items: ReadonlyMap<string, LibraryItem>,
  labels: TabLabels,
): TabItem {
  return { id, route, ...describe(route, items, labels) }
}

/** Whether a route's item is gone from a library that has loaded. Routes without an item are never dead. */
export function isDeadRoute(route: string, items: ReadonlyMap<string, LibraryItem>): boolean {
  const target = itemOfRoute(route)
  return target !== null && !items.has(`${target.kind}:${target.id}`)
}
