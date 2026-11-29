import { create } from "zustand"

import type { OverviewLayoutDto, WidgetInstanceDto, WidgetSizeDto } from "@/api/types"

import { computePlacements, readingOrder, settleOrder } from "./layout/compute"
import { MAX_COLUMNS } from "./layout/metrics"
import { DEFAULT_BOARD_TEMPLATE, DEFAULT_PROFILE_ID, OVERVIEW_SCHEMA_VERSION, seedDefaultLayout } from "./defaults"
import {
  createDefaultSettings,
  nearestSupportedSize,
  sameSize,
  type ManifestLookup,
  type WidgetManifest,
} from "./widgets/manifest"

// Error is final for the session. Only an explicit retry leaves it.
export type BoardState = "loading" | "ready" | "error"

export interface DragPosition {
  x: number
  y: number
}

export type MoveDirection = "left" | "right" | "up" | "down"

export interface OverviewDeps {
  manifest: ManifestLookup
  // The session id lets a write from a left session be dropped.
  save: (layout: OverviewLayoutDto, sessionId: number) => void
  newInstanceId: () => string
}

/** The part of the state a layout is built from. */
export interface BoardSlice {
  schemaVersion: number
  profileId: string
  draft: readonly WidgetInstanceDto[]
  // Stored widgets this build cannot draw. They are written back untouched.
  kept: readonly WidgetInstanceDto[]
}

interface OverviewState extends OverviewDeps, BoardSlice {
  // A load never trusts the empty default lookup.
  configured: boolean
  boardState: BoardState
  isEditMode: boolean
  draft: WidgetInstanceDto[]
  snapshot: OverviewLayoutDto | null
  isLibraryOpen: boolean
  // Bumped when an earlier undo stops being valid.
  undoEpoch: number
  settingsId: string | null
  lastAddedId: string | null

  // The draft is untouched until release.
  dragged: string | null
  dragOrder: readonly string[] | null
  // A release where the drag began is not an edit.
  dragBase: readonly string[] | null
  dragPosition: DragPosition | null

  sessionId: number

  configure: (deps: Partial<OverviewDeps>) => void

  layoutLoaded: (layout: OverviewLayoutDto) => void
  layoutMissing: () => void
  layoutFailed: () => void
  retryLoad: () => void

  enterEdit: () => void
  openLibrary: () => void
  closeLibrary: () => void
  openSettings: (instanceId: string) => void
  closeSettings: () => void
  clearLastAdded: () => void
  done: () => void
  cancelEdit: () => void
  resetLayout: () => void
  // Only valid under the epoch the offer was made in.
  restoreLayout: (widgets: WidgetInstanceDto[], undoEpoch: number) => void
  leaveOverview: () => void

  addWidget: (manifest: WidgetManifest, size?: WidgetSizeDto) => void
  removeWidget: (instanceId: string) => void
  restoreWidget: (instance: WidgetInstanceDto, index: number, undoEpoch: number) => void
  moveWidget: (instanceId: string, direction: MoveDirection, columnCount: number) => number | "blocked" | null
  resizeWidget: (instanceId: string, size: WidgetSizeDto) => void
  applyConfig: (instanceId: string, values: Record<string, string>) => void

  // Order is the reading order the board shows. It differs from the list at narrow widths.
  beginDrag: (instanceId: string, order?: readonly string[]) => void
  setDragOrder: (order: readonly string[]) => void
  updateDragPosition: (x: number, y: number) => void
  completeDrag: () => void
  cancelDrag: () => void
}

const NO_DRAG = { dragged: null, dragOrder: null, dragBase: null, dragPosition: null }

const EMPTY_SESSION = {
  boardState: "loading" as BoardState,
  isEditMode: false,
  draft: [] as WidgetInstanceDto[],
  kept: [] as WidgetInstanceDto[],
  snapshot: null,
  schemaVersion: OVERVIEW_SCHEMA_VERSION,
  profileId: DEFAULT_PROFILE_ID,
  isLibraryOpen: false,
  settingsId: null as string | null,
  lastAddedId: null as string | null,
  ...NO_DRAG,
}

function cloneInstance(widget: WidgetInstanceDto): WidgetInstanceDto {
  return { ...widget, size: { ...widget.size }, settings: { ...widget.settings } }
}

export function buildLayout(board: BoardSlice): OverviewLayoutDto {
  return {
    schemaVersion: board.schemaVersion,
    profileId: board.profileId,
    widgets: [...board.draft, ...board.kept].map((widget, index) => ({ ...cloneInstance(widget), order: index })),
  }
}

function settled(draft: readonly WidgetInstanceDto[], anchorIndex = -1): WidgetInstanceDto[] {
  const order = readingOrder(draft, computePlacements(draft, MAX_COLUMNS, anchorIndex))
  return packedDraft(draft, order)
}

function packedDraft(draft: readonly WidgetInstanceDto[], order: readonly string[]): WidgetInstanceDto[] {
  const { order: ids, cells } = settleOrder(draft, order)
  const byId = new Map(draft.map((widget) => [widget.instanceId, widget]))
  return ids.map((id, k) => ({ ...(byId.get(id) as WidgetInstanceDto), column: cells[k].column, row: cells[k].row }))
}

const sameBoard = (a: readonly WidgetInstanceDto[], b: readonly WidgetInstanceDto[]) =>
  a.length === b.length && a.every((w, i) => w.instanceId === b[i].instanceId && w.column === b[i].column && w.row === b[i].row)

const seededNothing = (seeded: OverviewLayoutDto) => seeded.widgets.length === 0 && DEFAULT_BOARD_TEMPLATE.length > 0

function isPermutation(order: readonly string[], draft: readonly WidgetInstanceDto[]): boolean {
  const known = new Set(draft.map((widget) => widget.instanceId))
  return order.length === known.size && order.every((id) => known.has(id))
}

// A null lookup draws every stored widget as it is.
function boardFrom(
  layout: OverviewLayoutDto,
  manifest: ManifestLookup | null,
): { draft: WidgetInstanceDto[]; kept: WidgetInstanceDto[] } {
  const draft: WidgetInstanceDto[] = []
  const kept: WidgetInstanceDto[] = []
  for (const widget of [...layout.widgets].sort((a, b) => a.order - b.order)) {
    const found = manifest?.(widget.widgetId)
    if (manifest === null) draft.push(cloneInstance(widget))
    else if (found) draft.push({ ...cloneInstance(widget), size: nearestSupportedSize(found, widget.size) })
    else kept.push(cloneInstance(widget))
  }
  return { draft: kept.length === 0 ? draft : settled(draft), kept }
}

// A failed load must not write its empty draft over the stored row.
function persist(get: () => OverviewState): void {
  const state = get()
  if (state.boardState !== "ready") return
  state.save(buildLayout(state), state.sessionId)
}

export const useOverviewStore = create<OverviewState>((set, get) => ({
  ...EMPTY_SESSION,
  sessionId: 0,
  undoEpoch: 0,

  configured: false,
  manifest: () => undefined,
  // A write before configure() supplies a sink is a mount-order bug. It is logged.
  save: () => console.error("[overview] a board write was dropped: no save sink is configured"),
  newInstanceId: () => crypto.randomUUID(),

  configure: (deps) => set({ ...deps, configured: get().configured || deps.manifest !== undefined }),

  layoutLoaded: (layout) =>
    set((state) => {
      // A load can arrive mid-edit. The live board stays with the session until Done or Cancel.
      if (state.isEditMode) return {}
      // Without a lookup every tile reads as unknown. All of them are drawn.
      if (!state.configured) {
        console.error("[overview] keeping every stored widget: the manifest lookup was not configured before the load")
      }
      return {
        boardState: "ready",
        schemaVersion: layout.schemaVersion,
        profileId: layout.profileId,
        ...boardFrom(layout, state.configured ? state.manifest : null),
      }
    }),

  layoutMissing: () => {
    const state = get()
    // Only a load still in flight may seed. Seeding over a failed read would lose data.
    if (state.boardState !== "loading") return

    const seeded = seedDefaultLayout(state.manifest, state.newInstanceId)
    // Nothing resolving means the lookup was not wired up. An empty board is never saved.
    // A stored row of zero widgets would read back as a cleared board.
    const nothingSeeded = seededNothing(seeded)

    set({
      boardState: "ready",
      schemaVersion: seeded.schemaVersion,
      profileId: seeded.profileId,
      draft: seeded.widgets.map(cloneInstance),
      kept: [],
    })

    if (nothingSeeded) {
      console.error("[overview] not seeding a starter board: no template widget resolved against the manifest")
      return
    }

    // The only load path that writes. A profile with no stored row gets the starter board on disk.
    persist(get)
  },

  // A failed read leaves no draft, snapshot or write.
  layoutFailed: () =>
    set({ ...EMPTY_SESSION, boardState: "error" }),

  // Only from error. A retry against a loaded board would blank the board the user is reading.
  retryLoad: () => set((state) => (state.boardState === "error" ? { boardState: "loading" } : {})),

  enterEdit: () =>
    set((state) => {
      // An unread board must not be editable. Done would then have a board to write.
      if (state.isEditMode || state.boardState !== "ready") return {}
      return { isEditMode: true, snapshot: buildLayout(state), draft: settled(state.draft) }
    }),

  openLibrary: () => {
    if (get().boardState !== "ready") return
    get().enterEdit()
    set({ isLibraryOpen: true })
  },

  closeLibrary: () => set({ isLibraryOpen: false }),

  openSettings: (instanceId) => {
    const state = get()
    if (!state.isEditMode || !state.draft.some((widget) => widget.instanceId === instanceId)) return
    set({ settingsId: instanceId })
  },

  closeSettings: () => set({ settingsId: null }),

  clearLastAdded: () => set({ lastAddedId: null }),

  resetLayout: () => {
    const state = get()
    // Edit session only. Reset is an edit. Cancel undoes it and only Done saves it.
    if (!state.isEditMode) return

    const seeded = seedDefaultLayout(state.manifest, state.newInstanceId)
    if (seededNothing(seeded)) {
      console.error("[overview] not resetting the board: no template widget resolved against the manifest")
      return
    }

    state.cancelDrag()
    set({ draft: seeded.widgets.map(cloneInstance), undoEpoch: state.undoEpoch + 1 })
  },

  done: () => {
    if (!get().isEditMode) return
    // Done cancels a drag still in flight. No cell is saved that the pointer never released on.
    get().cancelDrag()
    set((state) => ({ isEditMode: false, snapshot: null, isLibraryOpen: false, settingsId: null, undoEpoch: state.undoEpoch + 1 }))
    persist(get)
  },

  cancelEdit: () => {
    const state = get()
    if (!state.isEditMode) return

    state.cancelDrag()
    const snapshot = state.snapshot
    const keptIds = new Set(state.kept.map((widget) => widget.instanceId))
    // Restored in the same update that leaves edit mode. The edited draft never shows in view mode.
    set({
      isEditMode: false,
      snapshot: null,
      isLibraryOpen: false,
      settingsId: null,
      undoEpoch: state.undoEpoch + 1,
      ...(snapshot === null
        ? {}
        : {
            schemaVersion: snapshot.schemaVersion,
            profileId: snapshot.profileId,
            draft: snapshot.widgets.filter((widget) => !keptIds.has(widget.instanceId)).map(cloneInstance),
          }),
    })
  },

  restoreLayout: (widgets, undoEpoch) => {
    const state = get()
    if (state.boardState !== "ready" || !state.isEditMode || undoEpoch !== state.undoEpoch) return
    state.cancelDrag()
    // Undoing a reset ends the undo offers made after it.
    set({ draft: widgets.map(cloneInstance), undoEpoch: state.undoEpoch + 1 })
  },

  leaveOverview: () => set((state) => ({ ...EMPTY_SESSION, sessionId: state.sessionId + 1, undoEpoch: state.undoEpoch + 1 })),

  addWidget: (manifest, size) => {
    const state = get()
    if (state.boardState !== "ready") return

    const instance: WidgetInstanceDto = {
      instanceId: state.newInstanceId(),
      widgetId: manifest.widgetId,
      // Snapped because the argument comes from outside and an unsupported span is not valid.
      size: size === undefined ? { ...manifest.defaultSize } : nearestSupportedSize(manifest, size),
      // Unassigned on both axes until the engine places it in a free cell.
      column: -1,
      row: -1,
      order: state.draft.length,
      settings: createDefaultSettings(manifest),
    }

    set({ draft: settled([...state.draft, instance]), lastAddedId: instance.instanceId })
    if (!state.isEditMode) persist(get)
  },

  removeWidget: (instanceId) => {
    const state = get()
    if (state.boardState !== "ready") return

    const remaining = state.draft.filter((widget) => widget.instanceId !== instanceId)
    if (remaining.length === state.draft.length) return

    set({ draft: settled(remaining) })
    // In edit mode a removal waits for Done and Cancel undoes it. Outside edit mode it saves at once.
    if (!state.isEditMode) persist(get)
  },

  restoreWidget: (instance, index, undoEpoch) => {
    const state = get()
    if (state.boardState !== "ready") return
    if (undoEpoch !== state.undoEpoch) return
    // The widget is already back or was never gone because Cancel restored the snapshot first.
    if (state.draft.some((widget) => widget.instanceId === instance.instanceId)) return
    // A widget that allows only one is not put back beside one that has taken its place.
    const manifest = state.manifest(instance.widgetId)
    if (manifest && manifest.allowMultiple !== true && state.draft.some((widget) => widget.widgetId === instance.widgetId)) return

    const draft = [...state.draft]
    draft.splice(Math.min(Math.max(index, 0), draft.length), 0, cloneInstance(instance))
    set({ draft: settled(draft, draft.findIndex((widget) => widget.instanceId === instance.instanceId)) })
    if (!state.isEditMode) persist(get)
  },

  moveWidget: (instanceId, direction, columnCount) => {
    const state = get()
    if (state.boardState !== "ready" || !state.isEditMode) return null

    const from = state.draft.findIndex((widget) => widget.instanceId === instanceId)
    if (from < 0) return null

    // Moves are in reading order and go through the same dense pack a drop does. No gap can be made.
    const placements = computePlacements(state.draft, columnCount, -1)
    const order = readingOrder(state.draft, placements)
    const at = order.indexOf(instanceId)
    const current = placements[from]
    const placeOf = (id: string) => placements[state.draft.findIndex((widget) => widget.instanceId === id)]

    let to = at
    if (direction === "left" || direction === "right") {
      to = at + (direction === "left" ? -1 : 1)
    } else {
      const sign = direction === "up" ? -1 : 1
      const rows = new Set(order.map((id) => placeOf(id).row).filter((row) => (row - current.row) * sign > 0))
      if (rows.size > 0) {
        const row = sign < 0 ? Math.max(...rows) : Math.min(...rows)
        const nearest = order
          .filter((id) => placeOf(id).row === row)
          .reduce((best, id) =>
            Math.abs(placeOf(id).column - current.column) < Math.abs(placeOf(best).column - current.column) ? id : best,
          )
        to = order.indexOf(nearest)
      }
    }
    if (to < 0 || to >= order.length || to === at) return null

    const moved = order.filter((id) => id !== instanceId)
    moved.splice(to, 0, instanceId)
    const draft = packedDraft(state.draft, moved)
    if (sameBoard(draft, state.draft)) return "blocked"

    set({ draft })
    return readingOrder(draft, computePlacements(draft, columnCount, -1)).indexOf(instanceId) + 1
  },

  resizeWidget: (instanceId, size) => {
    const state = get()
    if (state.boardState !== "ready") return

    const target = state.draft.find((widget) => widget.instanceId === instanceId)
    const manifest = target && state.manifest(target.widgetId)
    if (!target || !manifest || !manifest.supportedSizes.some((supported) => sameSize(supported, size))) return

    const resized = state.draft.map((widget) => (widget === target ? { ...widget, size: { ...size } } : widget))
    set({ draft: settled(resized, resized.findIndex((widget) => widget.instanceId === instanceId)) })
    if (!state.isEditMode) persist(get)
  },

  applyConfig: (instanceId, values) => {
    const state = get()
    if (state.boardState !== "ready") return

    const target = state.draft.find((widget) => widget.instanceId === instanceId)
    if (!target) return

    // Merged. Keys the config modal did not submit are kept.
    set({
      draft: state.draft.map((widget) =>
        widget === target ? { ...widget, settings: { ...widget.settings, ...values } } : widget,
      ),
    })
    if (!state.isEditMode) persist(get)
  },

  beginDrag: (instanceId, order) =>
    set((state) => {
      if (!state.isEditMode) return {}
      if (!state.draft.some((widget) => widget.instanceId === instanceId)) return {}

      const usable = order !== undefined && isPermutation(order, state.draft)
      const start = usable ? order : readingOrder(state.draft, computePlacements(state.draft, MAX_COLUMNS, -1))
      return {
        dragged: instanceId,
        dragOrder: start,
        dragBase: start,
        dragPosition: null,
      }
    }),

  setDragOrder: (order) =>
    set((state) => (state.dragged === null ? {} : { dragOrder: order })),

  updateDragPosition: (x, y) => set({ dragPosition: { x, y } }),

  completeDrag: () =>
    set((state) => {
      const { dragOrder, dragBase } = state
      if (state.dragged === null || dragOrder === null || dragBase === null) return NO_DRAG
      if (dragOrder.every((id, i) => id === dragBase[i])) return NO_DRAG
      // A list that changed under the gesture is not one this can commit cells for.
      if (!isPermutation(dragOrder, state.draft)) return NO_DRAG

      const draft = packedDraft(state.draft, dragOrder)
      return sameBoard(draft, state.draft) ? NO_DRAG : { ...NO_DRAG, draft }
    }),

  cancelDrag: () => set(NO_DRAG),
}))
