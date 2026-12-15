import { create } from "zustand"

import type { CardViewDto } from "@/api/types"

// Only width, placement and fold persist. The item never does.
export type PeekPlacement = "overlay" | "docked"

// A card carries its own view since no endpoint serves one card.
export type PeekItem =
  | {
      readonly kind: "note"
      readonly id: string
      /** Set on a row opened from a database view. The peek can step through those rows. */
      readonly row?: { readonly databaseId: string; readonly source: string }
      /** The peek came here from the row before or after, so the next step may follow at once. */
      readonly stepped?: boolean
    }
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
// Pixels of canvas left showing by an overlay.
export const PEEK_CANVAS_STRIP = 96
export const PEEK_BACK_LIMIT = 20
export const PEEK_MIN_PAGE_COLUMN = 480

export interface PeekBackEntry {
  readonly item: PeekItem
  readonly title: string
}

const KEYS = {
  width: "mnemo.peek.width",
  placement: "mnemo.peek.placement",
  collapsed: "mnemo.peek.collapsed",
} as const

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
    // Non-fatal. The choice still applies for this session.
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

function readPlacement(): PeekPlacement {
  return read(KEYS.placement) === "docked" ? "docked" : "overlay"
}

interface PeekState {
  // Never persisted.
  item: PeekItem | null
  // Renderers key on it so a new item is a clean remount.
  nonce: number
  back: readonly PeekBackEntry[]
  title: string

  width: number
  placement: PeekPlacement
  collapsed: boolean

  openPeek: (item: PeekItem) => void
  replacePeek: (item: PeekItem) => void
  /** Shows another row of the same view, keeping the way back. */
  stepPeek: (id: string) => void
  goBack: () => void
  setTitle: (title: string) => void
  closePeek: () => void

  setWidth: (px: number) => void
  setPlacement: (placement: PeekPlacement) => void
  toggleCollapsed: () => void
}

let flush: (() => void) | null = null

/** Registers what saves the text still being typed in the peek. It runs before the peek shows anything else. */
export function setPeekFlush(run: (() => void) | null): void {
  flush = run
}

export const usePeekStore = create<PeekState>((set, get) => ({
  item: null,
  nonce: 0,
  back: [],
  title: "",

  width: readNumber(KEYS.width, PEEK_DEFAULT_WIDTH, clampPeekWidth),
  placement: readPlacement(),
  collapsed: readFlag(KEYS.collapsed),

  openPeek: (item) => {
    flush?.()
    set((s) => ({ item, nonce: s.nonce + 1, collapsed: false, back: [], title: "" }))
  },

  replacePeek: (item) => {
    const { item: current } = get()
    if (current === null) {
      get().openPeek(item)
      return
    }
    if (sameItem(current, item)) return
    flush?.()
    set((s) => ({
      item,
      nonce: s.nonce + 1,
      collapsed: false,
      title: "",
      back: [...s.back, { item: current, title: s.title }].slice(-PEEK_BACK_LIMIT),
    }))
  },

  stepPeek: (id) => {
    const { item } = get()
    if (item?.kind !== "note" || item.id === id) return
    flush?.()
    set((s) => ({ item: { ...item, id, stepped: true }, nonce: s.nonce + 1, title: "" }))
  },

  goBack: () => {
    const { back } = get()
    const last = back[back.length - 1]
    if (!last) return
    flush?.()
    set((s) => ({ item: last.item, nonce: s.nonce + 1, title: "", back: back.slice(0, -1) }))
  },

  setTitle: (title) => {
    if (get().title !== title) set({ title })
  },

  closePeek: () => {
    flush?.()
    set({ item: null, back: [], title: "" })
  },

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

function sameItem(a: Pick<PeekItem, "kind" | "id">, b: Pick<PeekItem, "kind" | "id">): boolean {
  return a.kind === b.kind && a.id === b.id
}

export function dockedTooNarrow(row: number, width: number): boolean {
  return row > 0 && row - width < PEEK_MIN_PAGE_COLUMN
}

export function openNoteInPeek(noteId: string): void {
  usePeekStore.getState().openPeek({ kind: "note", id: noteId })
}

/** Opens a row from the view `source`. The peek can then step through the rows of that view. */
export function openRowInPeek(noteId: string, databaseId: string, source: string): void {
  usePeekStore.getState().openPeek({ kind: "note", id: noteId, row: { databaseId, source } })
}

export function followNoteInPeek(noteId: string): void {
  usePeekStore.getState().replacePeek({ kind: "note", id: noteId })
}

export function openMapInPeek(mapId: string): void {
  usePeekStore.getState().openPeek({ kind: "map", id: mapId })
}

export function openDeckInPeek(deckId: string): void {
  usePeekStore.getState().openPeek({ kind: "deck", id: deckId })
}

// A dead item is dropped and the peek goes back when it can instead of closing.
export function closePeekForItem(kind: PeekItem["kind"], id: string): void {
  const { item, back } = usePeekStore.getState()
  if (!item || !sameItem(item, { kind, id })) return
  const live = back.filter((entry) => !sameItem(entry.item, { kind, id }))
  const last = live[live.length - 1]
  if (!last) {
    usePeekStore.getState().closePeek()
    return
  }
  usePeekStore.setState((s) => ({ item: last.item, nonce: s.nonce + 1, title: "", back: live.slice(0, -1) }))
}
