import type { Viewport } from '../model/scene'

const CELL_SIZE = 1024

const MARGIN_CELLS = 1

export interface CullBounds {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface CullableNode {
  readonly style: Pick<CSSStyleDeclaration, "display">
}

export interface CullTarget {
  readonly key: string
  bounds(): CullBounds | undefined
  /** Only style.display is written. */
  readonly nodes: readonly CullableNode[]
  readonly edgeId?: string
}

interface CellRange {
  readonly cx0: number
  readonly cy0: number
  readonly cx1: number
  readonly cy1: number
}

export interface Culler {
  update(viewport: Viewport, viewWidth: number, viewHeight: number): void
  lastStats(): CullStats
  rebuild(): void
  pin(keys: readonly string[]): void
  unpinAll(): void
  // Separate from the gesture pin because the two lifetimes overlap.
  hold(keys: readonly string[]): () => void
  setEnabled(enabled: boolean): void
  isEnabled(): boolean
  renderedCount(): number
  forEachRendered(visit: (key: string) => void): void
  renderedEdgeIds(): ReadonlySet<string>
}

function keyOf(cx: number, cy: number): string {
  return `${cx},${cy}`
}

export interface CullStats {
  readonly did: boolean
  readonly durationMs: number
  readonly scanned: number
  readonly shown: number
  readonly hidden: number
}

const IDLE_STATS: CullStats = { did: false, durationMs: 0, scanned: 0, shown: 0, hidden: 0 }

export function createCuller(targets: readonly CullTarget[], enabled: boolean): Culler {
  let stats: CullStats = IDLE_STATS
  let shownThisUpdate = 0
  let hiddenThisUpdate = 0
  const byKey = new Map<string, CullTarget>()
  for (const target of targets) byKey.set(target.key, target)

  const cells = new Map<string, string[]>()

  const index = (): void => {
    cells.clear()
    for (const target of targets) {
      const bounds = target.bounds()
      if (!bounds) continue
      const cx0 = Math.floor(bounds.x / CELL_SIZE)
      const cy0 = Math.floor(bounds.y / CELL_SIZE)
      const cx1 = Math.floor((bounds.x + bounds.width) / CELL_SIZE)
      const cy1 = Math.floor((bounds.y + bounds.height) / CELL_SIZE)
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let cy = cy0; cy <= cy1; cy++) {
          const cell = keyOf(cx, cy)
          const bucket = cells.get(cell)
          if (bucket) bucket.push(target.key)
          else cells.set(cell, [target.key])
        }
      }
    }
  }

  const refs = new Map<string, number>()
  let rendered = 0
  let isEnabled = enabled
  let range: CellRange | null = null
  let pinned: readonly string[] = []
  const held = new Map<string, number>()
  const visibleEdges = new Set<string>()

  const setDisplay = (key: string, value: string): void => {
    const target = byKey.get(key)
    if (!target) return
    // Counted here because retain runs once per cell and call sites would overstate the writes.
    if (value === '') shownThisUpdate += 1
    else hiddenThisUpdate += 1
    // Display rather than visibility because a hidden box still costs a paint walk.
    for (const node of target.nodes) node.style.display = value
  }

  const retain = (key: string): void => {
    const next = (refs.get(key) ?? 0) + 1
    refs.set(key, next)
    if (next === 1) {
      setDisplay(key, '')
      rendered += 1
      const edgeId = byKey.get(key)?.edgeId
      if (edgeId !== undefined) visibleEdges.add(edgeId)
    }
  }

  const release = (key: string): void => {
    const current = refs.get(key) ?? 0
    if (current === 0) return
    if (current === 1) {
      refs.delete(key)
      setDisplay(key, 'none')
      rendered -= 1
      const edgeId = byKey.get(key)?.edgeId
      if (edgeId !== undefined) visibleEdges.delete(edgeId)
      return
    }
    refs.set(key, current - 1)
  }

  const forEachCell = (r: CellRange, visit: (cx: number, cy: number) => void): void => {
    for (let cx = r.cx0; cx <= r.cx1; cx++) {
      for (let cy = r.cy0; cy <= r.cy1; cy++) visit(cx, cy)
    }
  }

  const contains = (r: CellRange, cx: number, cy: number): boolean =>
    cx >= r.cx0 && cx <= r.cx1 && cy >= r.cy0 && cy <= r.cy1

  const setAll = (value: string): void => {
    const hiding = value === 'none'
    visibleEdges.clear()
    for (const target of targets) {
      for (const node of target.nodes) node.style.display = value
      if (!hiding && target.edgeId !== undefined) visibleEdges.add(target.edgeId)
    }
    refs.clear()
    rendered = hiding ? 0 : targets.length
    range = null
  }

  index()
  setAll(isEnabled ? 'none' : '')

  return {
    lastStats: () => stats,

    update(viewport, viewWidth, viewHeight) {
      // Reset first. A skipped frame then reports zero work.
      stats = { ...IDLE_STATS }
      if (!isEnabled) return

      shownThisUpdate = 0
      hiddenThisUpdate = 0
      const startedAt = performance.now()
      const right = viewport.x + viewWidth / viewport.zoom
      const bottom = viewport.y + viewHeight / viewport.zoom
      const next: CellRange = {
        cx0: Math.floor(viewport.x / CELL_SIZE) - MARGIN_CELLS,
        cy0: Math.floor(viewport.y / CELL_SIZE) - MARGIN_CELLS,
        cx1: Math.floor(right / CELL_SIZE) + MARGIN_CELLS,
        cy1: Math.floor(bottom / CELL_SIZE) + MARGIN_CELLS,
      }

      const previous = range
      if (
        previous &&
        previous.cx0 === next.cx0 &&
        previous.cy0 === next.cy0 &&
        previous.cx1 === next.cx1 &&
        previous.cy1 === next.cy1
      ) {
        return
      }
      range = next

      // Retain entering cells before releasing leaving ones so a target in both never flickers hidden.
      let scanned = 0
      forEachCell(next, (cx, cy) => {
        if (previous && contains(previous, cx, cy)) return
        for (const key of cells.get(keyOf(cx, cy)) ?? []) {
          scanned += 1
          retain(key)
        }
      })
      if (previous) {
        forEachCell(previous, (cx, cy) => {
          if (contains(next, cx, cy)) return
          for (const key of cells.get(keyOf(cx, cy)) ?? []) {
            scanned += 1
            release(key)
          }
        })
      }

      stats = {
        did: true,
        durationMs: performance.now() - startedAt,
        scanned,
        shown: shownThisUpdate,
        hidden: hiddenThisUpdate,
      }
    },

    rebuild() {
      index()
      setAll(isEnabled ? 'none' : '')
      // Pins and holds must be reapplied or a node hides mid-gesture.
      if (!isEnabled) return
      for (const key of pinned) retain(key)
      for (const [key, count] of held) {
        for (let i = 0; i < count; i++) retain(key)
      }
    },

    pin(keys) {
      if (!isEnabled) return
      for (const key of pinned) release(key)
      pinned = [...keys]
      for (const key of pinned) retain(key)
    },

    unpinAll() {
      if (!isEnabled) return
      for (const key of pinned) release(key)
      pinned = []
    },

    hold(keys) {
      if (!isEnabled) return () => {}
      const mine = [...keys]
      for (const key of mine) {
        held.set(key, (held.get(key) ?? 0) + 1)
        retain(key)
      }
      let released = false
      return () => {
        if (released) return
        released = true
        for (const key of mine) {
          const count = held.get(key) ?? 0
          if (count <= 1) held.delete(key)
          else held.set(key, count - 1)
          release(key)
        }
      }
    },

    setEnabled(next) {
      if (next === isEnabled) return
      isEnabled = next
      pinned = []
      setAll(next ? 'none' : '')
    },

    renderedEdgeIds: () => visibleEdges,

    isEnabled: () => isEnabled,
    renderedCount: () => (isEnabled ? rendered : targets.length),

    forEachRendered(visit) {
      if (!isEnabled) {
        for (const target of targets) visit(target.key)
        return
      }
      for (const key of refs.keys()) visit(key)
    },
  }
}
