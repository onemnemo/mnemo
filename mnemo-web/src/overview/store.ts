/**
 * Edit-mode state for the overview board, ported from OverviewViewModel's draft semantics.
 *
 * The board is one live list, not two parallel trees. Entering edit takes a deep clone of it as a
 * DTO and keeps editing the live list; Done serialises the live list and writes it; Cancel throws
 * the live list away and repopulates from the clone. That is why adds, removes, resizes, config
 * changes and drags all revert together and there is no partial undo.
 *
 * `order` is never read back off an instance. Both the snapshot and every save re-derive it from
 * list position, because list position is the only thing that knows the order.
 *
 * Persistence is a sink handed in from outside, not the api module: the store decides *when* a
 * write is owed, and nothing here should be able to reach the network. When a write is owed
 * outside edit mode it goes out immediately; inside edit mode it is Done's job alone.
 */

import { create } from "zustand"

import type { OverviewLayoutDto, WidgetInstanceDto, WidgetSizeDto } from "@/api/types"

import { computePlacements } from "./layout/compute"
import { MAX_COLUMNS } from "./layout/metrics"
import { DEFAULT_BOARD_TEMPLATE, DEFAULT_PROFILE_ID, OVERVIEW_SCHEMA_VERSION, seedDefaultLayout } from "./defaults"
import {
  createDefaultSettings,
  nearestSupportedSize,
  sameSize,
  type ManifestLookup,
  type WidgetManifest,
} from "./widgets/manifest"

/** The load outcome. `error` is terminal for the session; only an explicit retry leaves it. */
export type BoardState = "loading" | "ready" | "error"

/** A grid cell, or {-1,-1} for none. */
export interface Cell {
  column: number
  row: number
}

/** Where the dragged tile is drawn, in board coordinates. Null outside a drag. */
export interface DragPosition {
  x: number
  y: number
}

/**
 * What a release means, which is not the same thing at every width.
 *
 * `grid` writes the cells the board was actually showing when the pointer came up, for every tile
 * rather than only the dragged one. Writing the dragged tile's cell alone is not enough: while a
 * tile is held it is placed first and wins any cell it is dropped on, and the moment it stops
 * being the anchor the ordinary (row, column) processing order applies again, so a tile dropped to
 * the right of a wider neighbour on the same row loses the cell the ghost had just promised it and
 * slides down. Committing the resolved board makes what you released on what you get.
 *
 * `flow` is the narrow-grid drop: coordinates there describe a grid that is not on screen, so the
 * only thing a drag can express is order. Coordinates are put back and the tile moves in the list,
 * which is what makes widening the window bring the four-column arrangement back intact.
 */
export type DragDrop =
  | { kind: "grid"; cells: readonly Cell[] }
  | { kind: "flow"; index: number }

export type MoveDirection = "left" | "right" | "up" | "down"

/** Everything the store needs from the rest of the module, injected so none of it is imported. */
export interface OverviewDeps {
  /** The client-side widget registry, for size snapping and setting defaults. */
  manifest: ManifestLookup
  /**
   * Where a write goes. The session id travels with it so a response that arrives after the user
   * left Overview can be recognised as stale and dropped, rather than landing on a board that
   * belongs to a session the user already abandoned.
   */
  save: (layout: OverviewLayoutDto, sessionId: number) => void
  newInstanceId: () => string
}

/** The part of the state a layout is built from. */
export interface BoardSlice {
  schemaVersion: number
  profileId: string
  draft: readonly WidgetInstanceDto[]
}

interface OverviewState extends OverviewDeps, BoardSlice {
  boardState: BoardState
  isEditMode: boolean
  /**
   * The live board. Plain instance data rather than widget hosts: content view models are the
   * render layer's business, and the desktop's draft is instance data too.
   */
  draft: WidgetInstanceDto[]
  /** The committed board as of Customize, and the only thing Cancel restores from. */
  snapshot: OverviewLayoutDto | null
  isLibraryOpen: boolean
  /**
   * Bumped whenever an undo offered earlier stops being valid: Done, Cancel, Reset and leaving
   * Home. A restore carries the value it was offered under and is refused if it has moved.
   */
  undoEpoch: number
  /** The tile whose settings window is open, if any. */
  settingsId: string | null
  /** The tile the library added last, for the board to bring into view. Cleared once it has. */
  lastAddedId: string | null

  /** Drag substate. Only ever set while `isEditMode` is true. */
  dragged: string | null
  dragOrigin: Cell
  /** Index of the dragged tile, which the layout engine places first. -1 = none. */
  anchorIndex: number
  /**
   * The dragged tile's own top-left, free of the grid, so it follows the pointer pixel for pixel
   * while the ghost behind it snaps to whichever cell it would land in.
   */
  dragPosition: DragPosition | null

  /** Bumped on leaving Overview, so a write issued by the abandoned session is identifiable. */
  sessionId: number

  configure: (deps: Partial<OverviewDeps>) => void

  layoutLoaded: (layout: OverviewLayoutDto) => void
  layoutMissing: () => void
  layoutFailed: () => void
  retryLoad: () => void

  enterEdit: () => void
  openLibrary: () => void
  closeLibrary: () => void
  /** Opens the settings window for one tile, in edit mode only. */
  openSettings: (instanceId: string) => void
  closeSettings: () => void
  clearLastAdded: () => void
  done: () => void
  cancelEdit: () => void
  /** Puts the starter board back, as an edit: Escape still reverts it and Done is what commits it. */
  resetLayout: () => void
  /** Puts back the whole draft a reset replaced, sizes, cells and settings as they were. Only under the epoch the offer was made in. */
  restoreLayout: (widgets: WidgetInstanceDto[], undoEpoch: number) => void
  leaveOverview: () => void

  /** `size` is the span picked on the gallery card; absent means the manifest's default. */
  addWidget: (manifest: WidgetManifest, size?: WidgetSizeDto) => void
  removeWidget: (instanceId: string) => void
  /** Puts a removed instance back at its old list position with its own size, cell and settings. */
  restoreWidget: (instance: WidgetInstanceDto, index: number, undoEpoch?: number) => void
  /**
   * Moves a tile one step for the keyboard: a column left or right, a row up or down on the grid,
   * or one place in flow order on a narrow board. Returns the tile's new 1-based place in reading
   * order, null when the tile is already at that edge or the move is not possible, or "blocked"
   * when the step is taken back because the tile would settle into the cell it left.
   */
  moveWidget: (instanceId: string, direction: MoveDirection, columnCount: number) => number | "blocked" | null
  resizeWidget: (instanceId: string, size: WidgetSizeDto) => void
  applyConfig: (instanceId: string, values: Record<string, string>) => void

  beginDrag: (instanceId: string) => void
  updateDragTarget: (column: number, row: number) => void
  updateDragPosition: (x: number, y: number) => void
  /** Drops the tile. See {@link DragDrop} for what the two kinds of drop mean. */
  completeDrag: (drop: DragDrop) => void
  cancelDrag: () => void
}

const NO_CELL: Cell = { column: -1, row: -1 }

const NO_DRAG = { dragged: null, dragOrigin: NO_CELL, anchorIndex: -1, dragPosition: null }

// Everything a visit to Overview owns. Leaving the page re-spreads it, which is what makes
// navigating away mid-edit equivalent to Cancel without anyone having to remember to cancel.
// The injected dependencies are configuration, not session state, so they are not in here.
const EMPTY_SESSION = {
  boardState: "loading" as BoardState,
  isEditMode: false,
  draft: [] as WidgetInstanceDto[],
  snapshot: null,
  schemaVersion: OVERVIEW_SCHEMA_VERSION,
  profileId: DEFAULT_PROFILE_ID,
  isLibraryOpen: false,
  settingsId: null as string | null,
  lastAddedId: null as string | null,
  ...NO_DRAG,
}

/** Deep copy of one instance, so a draft edit can never reach into the snapshot's objects. */
function cloneInstance(widget: WidgetInstanceDto): WidgetInstanceDto {
  return { ...widget, size: { ...widget.size }, settings: { ...widget.settings } }
}

/**
 * The board as it would be persisted. Used for the edit snapshot and for every write, because the
 * two must agree on what the board *is* for Cancel to be able to restore it exactly.
 */
export function buildLayout(board: BoardSlice): OverviewLayoutDto {
  return {
    schemaVersion: board.schemaVersion,
    profileId: board.profileId,
    widgets: board.draft.map((widget, index) => ({ ...cloneInstance(widget), order: index })),
  }
}

/** The draft with every tile's cell set to where gravity puts it, so a stored board has no holes. */
function settled(draft: readonly WidgetInstanceDto[], anchorIndex = -1): WidgetInstanceDto[] {
  const placements = computePlacements(draft, MAX_COLUMNS, anchorIndex)
  return draft.map((widget, index) => ({ ...widget, column: placements[index].column, row: placements[index].row }))
}

/** The draft a stored layout populates: cloned, in stored order, sizes snapped to the manifests. */
function draftFrom(layout: OverviewLayoutDto, manifest: ManifestLookup): WidgetInstanceDto[] {
  return [...layout.widgets]
    .sort((a, b) => a.order - b.order)
    .map((widget) => {
      const found = manifest(widget.widgetId)
      // An unknown widget id keeps its stored size verbatim. There is nothing to snap against, and
      // the unavailable tile still has to round-trip the row it came from unchanged.
      return { ...cloneInstance(widget), size: found ? nearestSupportedSize(found, widget.size) : { ...widget.size } }
    })
}

/**
 * Hands the current board to the save sink, unless the board is not one we read successfully.
 *
 * This guard is the reason a failed load cannot destroy anything: the stored row is intact and
 * unknown to us, and the empty draft standing in for it is not a board anyone authored. Every
 * write goes through here so a future mutation cannot acquire its own way out.
 *
 * It reads the state it is about to write, though, so it only covers callers that have not already
 * changed `boardState`. A transition that moves the board into "ready" has to check its own
 * precondition before it does that, not lean on this.
 */
function persist(get: () => OverviewState): void {
  const state = get()
  if (state.boardState !== "ready") return
  state.save(buildLayout(state), state.sessionId)
}

export const useOverviewStore = create<OverviewState>((set, get) => ({
  ...EMPTY_SESSION,
  sessionId: 0,
  undoEpoch: 0,

  manifest: () => undefined,
  // Reaching a write before configure() has handed the store a sink is a mount-order bug, and a
  // board that quietly stops sticking is the one failure nothing else in here surfaces.
  save: () => console.error("[overview] a board write was dropped: no save sink is configured"),
  newInstanceId: () => crypto.randomUUID(),

  configure: (deps) => set(deps),

  layoutLoaded: (layout) =>
    set((state) => {
      // A load can land mid-session, because every immediate write invalidates the layout query and
      // the user only has to press Customize before the refetch answers. Swapping the draft then
      // would leave edit mode on with a snapshot of a board that is no longer underneath it, and
      // Done would write the refetched board over the whole session's work. The live board belongs
      // to the edit session until Done or Cancel says otherwise.
      if (state.isEditMode) return {}
      return {
        boardState: "ready",
        schemaVersion: layout.schemaVersion,
        profileId: layout.profileId,
        draft: draftFrom(layout, state.manifest),
      }
    }),

  layoutMissing: () => {
    const state = get()
    // Only a load still in flight can be answered with "never saved". A failed read arrives without
    // a board too, and the row behind it is intact and unknown to us, so seeding over it is the one
    // outcome that turns a transient read failure into permanent loss. This has to be checked
    // before the state changes: flipping to "ready" first walks the write straight past the guard
    // on persist, which reads the state it is about to send.
    if (state.boardState !== "loading") return

    const seeded = seedDefaultLayout(state.manifest, state.newInstanceId)
    // Nothing resolving against the manifest means the lookup was not wired up before the load
    // answered, not that first run produces an empty board. Showing one is recoverable; writing one
    // is not, because a stored row of zero widgets reads back as a board the user deliberately
    // cleared and the starter board would never seed again.
    const seededNothing = seeded.widgets.length === 0 && DEFAULT_BOARD_TEMPLATE.length > 0

    set({
      boardState: "ready",
      schemaVersion: seeded.schemaVersion,
      profileId: seeded.profileId,
      draft: seeded.widgets.map(cloneInstance),
    })

    if (seededNothing) {
      console.error("[overview] not seeding a starter board: no template widget resolved against the manifest")
      return
    }

    // The only load path that writes. A profile with no stored row gets the starter board on disk
    // on its first visit, so the desktop and the web app agree on what first run produced.
    persist(get)
  },

  // No draft, no snapshot, no write, now or later.
  layoutFailed: () =>
    set({ ...EMPTY_SESSION, boardState: "error" }),

  // Only from error: a retry against a board that loaded would blank a board the user is reading.
  retryLoad: () => set((state) => (state.boardState === "error" ? { boardState: "loading" } : {})),

  enterEdit: () =>
    set((state) => {
      // An unread board must not be editable, because Done would then have a board to write.
      if (state.isEditMode || state.boardState !== "ready") return {}
      return { isEditMode: true, snapshot: buildLayout(state) }
    }),

  // Both the "Add widget" button and the empty state's "Add First Widget" are this one command:
  // it forces edit mode when the board is not already in it, then shows the library.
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
    // Edit session only. Reset is an edit like any other, which is what makes it undoable: it goes
    // into the draft, cancelEdit puts the snapshot back, and only Done writes it.
    if (!state.isEditMode) return

    const seeded = seedDefaultLayout(state.manifest, state.newInstanceId)
    // Same guard as the first-run seed: nothing resolving means the manifest lookup is not wired
    // up, not that the starter board is empty, and clearing the board over that would be a loss
    // the user never asked for.
    if (seeded.widgets.length === 0 && DEFAULT_BOARD_TEMPLATE.length > 0) {
      console.error("[overview] not resetting the board: no template widget resolved against the manifest")
      return
    }

    state.cancelDrag()
    set({ draft: seeded.widgets.map(cloneInstance), undoEpoch: state.undoEpoch + 1 })
  },

  done: () => {
    if (!get().isEditMode) return
    // Defensive, as on the desktop: Done with a drag still live reverts that drag rather than
    // committing a cell the pointer never released on.
    get().cancelDrag()
    set((state) => ({ isEditMode: false, snapshot: null, isLibraryOpen: false, settingsId: null, undoEpoch: state.undoEpoch + 1 }))
    persist(get)
  },

  cancelEdit: () => {
    const state = get()
    if (!state.isEditMode) return

    state.cancelDrag()
    const snapshot = state.snapshot
    // Restored in the same update that leaves edit mode. The desktop flips its edit flag first and
    // rebuilds the board afterwards, so it can paint the edited draft in view chrome for a frame;
    // there is no reason to reproduce that flash here.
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
            draft: snapshot.widgets.map(cloneInstance),
          }),
    })
  },

  restoreLayout: (widgets, undoEpoch) => {
    const state = get()
    if (state.boardState !== "ready" || !state.isEditMode || undoEpoch !== state.undoEpoch) return
    state.cancelDrag()
    // Undoing a reset ends every offer made after it, such as an Undo for a tile removed from the reset board.
    set({ draft: widgets.map(cloneInstance), undoEpoch: state.undoEpoch + 1 })
  },

  leaveOverview: () => set((state) => ({ ...EMPTY_SESSION, sessionId: state.sessionId + 1, undoEpoch: state.undoEpoch + 1 })),

  addWidget: (manifest, size) => {
    const state = get()
    if (state.boardState !== "ready") return

    const instance: WidgetInstanceDto = {
      instanceId: state.newInstanceId(),
      widgetId: manifest.widgetId,
      // Snapped even though the gallery only ever offers spans off this manifest: the argument
      // comes from outside, and a span the widget does not support is not a span it can be.
      size: size === undefined ? { ...manifest.defaultSize } : nearestSupportedSize(manifest, size),
      // Unassigned on both axes: a new tile has no cell until the engine drops it into a free one.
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
    // In edit mode a removal is part of the draft, persisted by Done and undone by Cancel. Outside
    // it, the only remove affordance is the unavailable tile's, and that commits straight away.
    if (!state.isEditMode) persist(get)
  },

  restoreWidget: (instance, index, undoEpoch) => {
    const state = get()
    if (state.boardState !== "ready") return
    if (undoEpoch !== undefined && undoEpoch !== state.undoEpoch) return
    // Already back, or never gone because Cancel restored the snapshot first.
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

    if (columnCount < MAX_COLUMNS) {
      // Coordinates describe a grid that is not on screen here, so the only move is in the order.
      const step = direction === "left" || direction === "up" ? -1 : 1
      const span = direction === "up" || direction === "down" ? Math.max(1, columnCount) : 1
      const to = Math.min(state.draft.length - 1, Math.max(0, from + step * span))
      if (to === from) return null
      const draft = [...state.draft]
      const [moved] = draft.splice(from, 1)
      draft.splice(to, 0, moved)
      set({ draft })
      return to + 1
    }

    const placements = computePlacements(state.draft, columnCount, -1)
    const current = placements[from]
    const usedRows = Math.max(...placements.map((placement) => placement.row + placement.rowSpan))
    const column = Math.min(columnCount - current.columnSpan, Math.max(0, current.column + (direction === "right" ? 1 : direction === "left" ? -1 : 0)))
    const row = Math.min(usedRows - current.rowSpan, Math.max(0, current.row + (direction === "down" ? 1 : direction === "up" ? -1 : 0)))
    if (column === current.column && row === current.row) return null

    // The same resolution a drag drop commits: the moved tile is placed first and wins its cell.
    const moved = state.draft.map((widget, index) => (index === from ? { ...widget, column, row } : widget))
    const resolved = computePlacements(moved, columnCount, from)
    if (resolved[from].column === current.column && resolved[from].row === current.row) return "blocked"
    set({ draft: moved.map((widget, index) => ({ ...widget, column: resolved[index].column, row: resolved[index].row })) })

    const mine = resolved[from]
    return resolved.filter((p) => p.row < mine.row || (p.row === mine.row && p.column < mine.column)).length + 1
  },

  resizeWidget: (instanceId, size) => {
    const state = get()
    if (state.boardState !== "ready") return

    const target = state.draft.find((widget) => widget.instanceId === instanceId)
    const manifest = target && state.manifest(target.widgetId)
    // Silently ignored, as on the desktop: an unavailable widget offers no chips, and a span the
    // manifest does not list is not a span this widget can be.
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

    // Merged rather than replaced: the config modal only submits the keys it rendered, and a key
    // it did not know about still belongs to the instance.
    set({
      draft: state.draft.map((widget) =>
        widget === target ? { ...widget, settings: { ...widget.settings, ...values } } : widget,
      ),
    })
    if (!state.isEditMode) persist(get)
  },

  beginDrag: (instanceId) =>
    set((state) => {
      // Drag substate exists only inside an edit session; the whole tile is edit-mode chrome.
      if (!state.isEditMode) return {}

      const index = state.draft.findIndex((widget) => widget.instanceId === instanceId)
      if (index < 0) return {}

      const target = state.draft[index]
      return {
        dragged: instanceId,
        dragOrigin: { column: target.column, row: target.row },
        anchorIndex: index,
        // Position stays null until the gesture reports one. The tile then keeps its placed rect
        // for that first frame rather than jumping to a corner nobody grabbed it by.
        dragPosition: null,
      }
    }),

  // The target cell is written straight onto the dragged tile, which is what re-runs placement.
  updateDragTarget: (column, row) =>
    set((state) => {
      if (state.dragged === null) return {}

      const target = state.draft.find((widget) => widget.instanceId === state.dragged)
      // Most moves within a drag land on the cell the tile is already in, and a new draft array for
      // one of those would re-render every tile on the board sixty times a second for no change.
      if (target === undefined || (target.column === column && target.row === row)) return {}

      return {
        draft: state.draft.map((widget) => (widget === target ? { ...widget, column, row } : widget)),
      }
    }),

  updateDragPosition: (x, y) => set({ dragPosition: { x, y } }),

  completeDrag: (drop) =>
    set((state) => {
      if (state.dragged === null) return NO_DRAG

      if (drop.kind === "grid") {
        // A short list is not a board this can commit: writing part of it would leave the rest
        // holding coordinates from a layout that no longer exists.
        if (drop.cells.length !== state.draft.length) return NO_DRAG
        return {
          ...NO_DRAG,
          draft: state.draft.map((widget, index) => ({ ...widget, ...drop.cells[index] })),
        }
      }

      const from = state.draft.findIndex((widget) => widget.instanceId === state.dragged)
      if (from < 0) return NO_DRAG

      const draft = state.draft.map((widget) =>
        widget.instanceId === state.dragged ? { ...widget, ...state.dragOrigin } : widget,
      )
      const [moved] = draft.splice(from, 1)
      draft.splice(Math.max(0, Math.min(draft.length, drop.index)), 0, moved)

      return { ...NO_DRAG, draft }
    }),

  cancelDrag: () =>
    set((state) => ({
      draft:
        state.dragged === null
          ? state.draft
          : state.draft.map((widget) =>
              widget.instanceId === state.dragged ? { ...widget, ...state.dragOrigin } : widget,
            ),
      ...NO_DRAG,
    })),
}))
