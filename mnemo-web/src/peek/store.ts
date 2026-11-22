import { create } from "zustand"

import type { CardViewDto } from "@/api/types"

/** The side peek's shared state. One item at a time, and only the shape is persisted. */

/** Overlay covers the canvas and leaves a strip of it; docked takes a column of its own. */
export type PeekPlacement = "overlay" | "docked"

/** What the peek is showing. A card carries its own view because no endpoint serves one card. */
export type PeekItem =
  | { readonly kind: "note"; readonly id: string }
  | { readonly kind: "map"; readonly id: string }
  | { readonly kind: "deck"; readonly id: string }
  | {
      readonly kind: "card"
      readonly id: string
      readonly deckId: string
      readonly deckName: string
      readonly view: CardViewDto
    }

export const PEEK_MIN_WIDTH = 400
export const PEEK_MAX_WIDTH = 760
export const PEEK_DEFAULT_WIDTH = 520
/** The canvas an overlay leaves showing, all of it or none. */
export const PEEK_CANVAS_STRIP = 96
export const PEEK_BACK_LIMIT = 20
export const PEEK_MIN_PAGE_COLUMN = 480

export interface PeekBackEntry {
  readonly item: PeekItem
  readonly title: string
}

const REMOVED_KEYS = ["mnemo.peek.side", "mnemo.peek.pinned", "mnemo.peek.alpha"] as const

const KEYS = {
  width: "mnemo.peek.width",
  placement: "mnemo.peek.placement",
  collapsed: "mnemo.peek.collapsed",
} as const

/** Keeps a dragged or restored width inside the range the panel still reads well at. */
export function clampPeekWidth(px: number): number {
  return Math.min(PEEK_MAX_WIDTH, Math.max(PEEK_MIN_WIDTH, Math.round(px)))
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Non-fatal: the choice still applies for this session.
  }
}

function readNumber(key: string, fallback: number, clamp: (value: number) => number): number {
  const raw = read(key)
  if (raw === null) return fallback
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? clamp(parsed) : fallback
}

function readFlag(key: string): boolean {
  return read(key) === "true"
}

function dropRemovedKeys(): void {
  try {
    for (const key of REMOVED_KEYS) localStorage.removeItem(key)
  } catch {
    // Non-fatal: the keys are read by nothing.
  }
}

function readPlacement(): PeekPlacement {
  return read(KEYS.placement) === "docked" ? "docked" : "overlay"
}

interface PeekState {
  /** What the peek is showing, or null when it is closed. Never persisted. */
  item: PeekItem | null
  /** Bumped on every open and item switch. Renderers key on it so a new item is a clean remount. */
  nonce: number
  back: readonly PeekBackEntry[]
  title: string

  width: number
  placement: PeekPlacement
  collapsed: boolean

  openPeek: (item: PeekItem) => void
  replacePeek: (item: PeekItem) => void
  goBack: () => void
  setTitle: (title: string) => void
  closePeek: () => void

  setWidth: (px: number) => void
  setPlacement: (placement: PeekPlacement) => void
  toggleCollapsed: () => void
}

dropRemovedKeys()

export const usePeekStore = create<PeekState>((set, get) => ({
  item: null,
  nonce: 0,
  back: [],
  title: "",

  width: readNumber(KEYS.width, PEEK_DEFAULT_WIDTH, clampPeekWidth),
  placement: readPlacement(),
  collapsed: readFlag(KEYS.collapsed),

  openPeek: (item) => {
    set((s) => ({ item, nonce: s.nonce + 1, collapsed: false, back: [], title: "" }))
  },

  replacePeek: (item) => {
    const { item: current } = get()
    if (current === null) {
      get().openPeek(item)
      return
    }
    if (sameItem(current, item)) return
    set((s) => ({
      item,
      nonce: s.nonce + 1,
      collapsed: false,
      title: "",
      back: [...s.back, { item: current, title: s.title }].slice(-PEEK_BACK_LIMIT),
    }))
  },

  goBack: () => {
    const { back } = get()
    const last = back[back.length - 1]
    if (!last) return
    set((s) => ({ item: last.item, nonce: s.nonce + 1, title: "", back: back.slice(0, -1) }))
  },

  setTitle: (title) => {
    if (get().title !== title) set({ title })
  },

  closePeek: () => set({ item: null, back: [], title: "" }),

  setWidth: (px) => {
    const width = clampPeekWidth(px)
    set({ width })
    write(KEYS.width, String(width))
  },

  setPlacement: (placement) => {
    set({ placement })
    write(KEYS.placement, placement)
  },

  toggleCollapsed: () => {
    const collapsed = !get().collapsed
    set({ collapsed })
    write(KEYS.collapsed, String(collapsed))
  },
}))

function sameItem(a: PeekItem, b: PeekItem): boolean {
  return a.kind === b.kind && a.id === b.id
}

export function dockedTooNarrow(row: number, width: number): boolean {
  return row > 0 && row - width < PEEK_MIN_PAGE_COLUMN
}

/** Floating closes on Escape. Docked closes only while focus is inside the peek. */
export function escapeClosesPeek(focusInside: boolean, floating?: boolean): boolean {
  const { placement, collapsed } = usePeekStore.getState()
  if (collapsed) return false
  const floats = floating ?? placement === "overlay"
  return floats || focusInside
}

/** Opens a note in the peek. The entry the tree row and the tab menu both call. */
export function openNoteInPeek(noteId: string): void {
  usePeekStore.getState().openPeek({ kind: "note", id: noteId })
}

export function followNoteInPeek(noteId: string): void {
  usePeekStore.getState().replacePeek({ kind: "note", id: noteId })
}

/** Opens a map in the peek. */
export function openMapInPeek(mapId: string): void {
  usePeekStore.getState().openPeek({ kind: "map", id: mapId })
}

/** Opens a deck in the peek. The entry the deck rows, their menus and the palette call. */
export function openDeckInPeek(deckId: string): void {
  usePeekStore.getState().openPeek({ kind: "deck", id: deckId })
}

/** A dead item is dropped, and the peek goes back when it can instead of closing. */
export function closePeekForItem(kind: PeekItem["kind"], id: string): void {
  const { item, back } = usePeekStore.getState()
  if (!item || item.kind !== kind || !("id" in item) || item.id !== id) return
  const live = back.filter((entry) => !(entry.item.kind === kind && "id" in entry.item && entry.item.id === id))
  const last = live[live.length - 1]
  if (!last) {
    usePeekStore.getState().closePeek()
    return
  }
  usePeekStore.setState((s) => ({ item: last.item, nonce: s.nonce + 1, title: "", back: live.slice(0, -1) }))
}
