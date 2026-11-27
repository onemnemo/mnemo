import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Node as PMNode } from 'prosemirror-model'

import { Menu, MenuContent, MenuTrigger } from '@/components/ui/menu'
import { restoreTextSelection, suppressTextSelection } from '@/lib/dnd/drag-select'
import { useT } from '@/i18n/useT'

import {
  TABLE_COL_W,
  columnCount,
  insertCols,
  insertRows,
  isSingleCell,
  landedAt,
  moveCol,
  moveRow,
  movesAnything,
  rectHolds,
  rowCells,
  setColumnWidth,
  tableRows,
  trimCols,
  trimRows,
} from './model'
import { DragGhost } from '../chrome/DragGhost'
import { trackDrag } from '../floating/drag-gesture'
import { AxisHandle } from './AxisHandle'
import { Rail } from './Rail'
import { selRect, type Sel, type TableCaret } from './table-selection'
import { AxisMenuItems, CellMenuItems } from './TableMenus'
import { useTableKeys } from './useTableKeys'
import { useTablePaste } from './useTablePaste'
import { useTableGrid } from './useTableGrid'

/**
 * Everything on a table that is not the text in it.
 *
 * A table is the only block with a second axis, and nearly every decision here
 * follows from that: the block gutter can say *this block*, but only the table
 * can say *this column*. So the table grows its own gutters, a strip above every
 * column and another beside every row, carrying the same three verbs the block
 * gutter carries, one rank down: hold it, act on it, add another.
 *
 * ## Chrome is either being reached for or it is not there
 *
 * The first version showed every grip and both rails the moment the pointer
 * touched the block: nine handles for a five-row table, all of them about
 * something you were not doing. What a table needs is the opposite, the controls
 * for the row you are in, the column you are in, and the edge you are near. So
 * hover is tracked once, in bands rather than pixels, and each piece of chrome
 * asks whether it is the one being reached for.
 *
 * There is also one handle per axis rather than one per column, and it travels.
 * Five handles fading in and out as the pointer crossed cell borders was motion
 * everywhere, none of it about anything; one that slides to the column you are in
 * is the same information with a single thing moving.
 *
 * ## Adding is one gesture
 *
 * Click the rail for one row, drag it for as many as you drag past, applied to
 * the table itself rather than to a preview of it. A click is the n = 1 case of
 * the drag, so there is nothing extra to learn and no second control, and
 * dragging back up takes the empty ones away again.
 *
 * ## A drag can always be put down again
 *
 * The handle, the rail and the resize strip all show their result on the table
 * as you go, so all three answer Escape and a lost pointer by handing the
 * pre-drag table straight back (see {@link trackDrag}). Without that the shape
 * the release was going to roll back is the shape you are left with.
 */

/** Travel before a press on a handle becomes a drag rather than a click. */
const DRAG_PX = 4
/** A press held longer than this before release is not a click, so it opens nothing. */
const CLICK_MS = 350
/** Where the drag ghost rides, from the pointer. */
const GHOST_DX = 14
const GHOST_DY = 12
/** The handle's short side. Its long side is the row or column it belongs to. */
const HANDLE = 12
/** Gap between the table's edge and the handle outside it. */
const GAP = 5
/** Most rows one drag of a rail can add. Columns are capped by the pane. */
const MAX_ADD = 20
/**
 * How far outside the table the edges still answer. The rails sit in this band,
 * so it has to cover them: a control that disappears while you are travelling
 * towards it is worse than one that was never there.
 */
const REACH = 28
export interface TableChromeProps {
  node: PMNode
  /** The positioned element every overlay is measured and drawn against. */
  frame: HTMLElement
  /**
   * The padded box the chrome hangs in, and where the pointer is tracked.
   *
   * Not the frame: the handles and the rails sit *outside* the table's own box,
   * and a `pointerleave` on the frame fires in the few pixels between the last
   * cell and the handle you are reaching for. Tracking on the padded box means
   * the whole band the chrome lives in counts as still being on the table.
   */
  scroll: HTMLElement
  editable: boolean
  replaceTable: (
    next: PMNode,
    options?: { caret?: { row: number; col: number }; addToHistory?: boolean },
  ) => void
  focusCell: (row: number, col: number, options?: { edge?: 'start' | 'end'; focus?: boolean }) => void
  /** Undo or redo through the editor's history. */
  runHistory: (kind: 'undo' | 'redo') => void
  /** Where the caret is in this table, read from the document rather than from the DOM. */
  caretCell: () => TableCaret | null
  /**
   * Whether an up or down arrow would leave the caret's textblock, asked of the
   * layout. A cell wraps and now holds explicit line breaks, so "the top line" is
   * a visual fact the document cannot answer; this is ProseMirror's own vertical
   * motion test, the same one it uses to decide the key itself.
   */
  atTextEdge: (dir: 'up' | 'down') => boolean
}

/** Whether a node sits inside a spelling mark. */
function onProofMark(node: EventTarget | null): boolean {
  const element = node instanceof Element ? node : node instanceof Node ? node.parentElement : null
  return element?.closest('.proof-mark') != null
}

/** Which band a coordinate lands in, or -1 outside the run. */
function bandAt(edges: readonly number[], value: number): number {
  if (value < 0 || value >= edges[edges.length - 1]) return -1
  for (let i = 0; i < edges.length - 1; i++) if (value < edges[i + 1]) return i
  return -1
}

export function TableChrome({
  node,
  frame,
  scroll,
  editable,
  replaceTable,
  focusCell,
  runHistory,
  caretCell,
  atTextEdge,
}: TableChromeProps) {
  const t = useT()
  const rows = tableRows(node).length
  const cols = columnCount(node)

  const [sel, setSel] = useState<Sel | null>(null)
  const [near, setNear] = useState<{ row: number; col: number; right: boolean; bottom: boolean } | null>(null)
  /** A reorder in flight; `to` is the gap the run would land in. */
  const [move, setMove] = useState<{ kind: 'row' | 'col'; from: number; to: number } | null>(null)
  /** Which rail is being dragged, so it stays up while the pointer runs away. */
  const [growing, setGrowing] = useState<'row' | 'col' | null>(null)
  const [resizing, setResizing] = useState<number | null>(null)
  /** Where a right-click landed, in frame coordinates, so the menu opens there. */
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null)
  /**
   * The row or column whose handle menu is open. The handle carries its menu, so
   * a handle still following the pointer dragged the menu across the table and
   * pointed its items at whichever run the pointer crossed on the way to them.
   */
  const [pinned, setPinned] = useState<{ kind: 'row' | 'col'; at: number } | null>(null)
  const menuOpen = pinned !== null || menuAt !== null

  // A read-only table unmounts the handles, so a menu open at that moment never
  // reports its close and would leave hover frozen.
  useEffect(() => {
    if (editable) return
    setPinned(null)
    setMenuAt(null)
  }, [editable])

  /** The ghost that follows the pointer through a handle drag, and where the pointer last was. */
  const ghostRef = useRef<HTMLDivElement>(null)
  const pointerAt = useRef({ x: 0, y: 0 })
  /** Ends a running handle drag's guards, so a note switched mid-drag does not strand them. */
  const endHandleDrag = useRef<(() => void) | null>(null)
  /** Where each handle stands when there is nothing to point at. */
  const restCol = useRef(0)
  const restRow = useRef(0)
  /** The live node, for handlers bound once and read from during a drag. */
  const latest = useRef(node)
  latest.current = node
  /** Ends a running cell drag, so a note switched mid-drag does not strand its guard. */
  const endCellDrag = useRef<(() => void) | null>(null)

  const grid = useTableGrid(frame, [rows, cols, node.attrs.columnWidths, node.attrs.fullWidth])
  const ready = grid.x.length === cols + 1 && grid.y.length === rows + 1
  const width = grid.x[grid.x.length - 1]
  const height = grid.y[grid.y.length - 1]
  const rect = sel ? selRect(sel, node) : null

  const apply = useCallback((next: PMNode) => replaceTable(next), [replaceTable])
  const clearSelection = useCallback(() => setSel(null), [])

  useEffect(() => () => endHandleDrag.current?.(), [])

  const placeGhost = useCallback(() => {
    const ghost = ghostRef.current
    if (!ghost) return
    const { x, y } = pointerAt.current
    ghost.style.transform = `translate(${x + GHOST_DX}px, ${y + GHOST_DY}px)`
  }, [])
  const dragging = move !== null
  useLayoutEffect(() => {
    if (dragging) placeGhost()
  }, [dragging, placeGhost])

  /* -- hover ------------------------------------------------------------- */

  useEffect(() => {
    if (!editable) return
    // A menu is not modal, so the table under it still sees the pointer. The
    // chrome holds still until the menu closes.
    if (menuOpen) return
    const onMove = (event: PointerEvent): void => {
      if (growing) return
      const box = frame.getBoundingClientRect()
      const x = event.clientX - box.left
      const y = event.clientY - box.top
      // The margin either side counts as inside: the handles live out there.
      const inX = x > -(HANDLE + GAP + 4) && x < width + REACH
      const inY = y > -(HANDLE + GAP + 4) && y < height + REACH
      const next = {
        row: inX ? bandAt(grid.y, y) : -1,
        col: inY ? bandAt(grid.x, x) : -1,
        // The last column and everything to its right, so the rail is already
        // there by the time you reach the edge.
        right: inY && x >= grid.x[grid.x.length - 2] && x < width + REACH,
        bottom: inX && y >= grid.y[grid.y.length - 2] && y < height + REACH,
      }
      setNear((prev) =>
        prev &&
        prev.row === next.row &&
        prev.col === next.col &&
        prev.right === next.right &&
        prev.bottom === next.bottom
          ? prev
          : next,
      )
    }
    const onLeave = (): void => {
      if (!growing) setNear(null)
    }
    // On the padded box, not the frame: see the note on the `scroll` prop.
    scroll.addEventListener('pointermove', onMove)
    scroll.addEventListener('pointerleave', onLeave)
    return () => {
      scroll.removeEventListener('pointermove', onMove)
      scroll.removeEventListener('pointerleave', onLeave)
    }
  }, [frame, scroll, editable, growing, menuOpen, grid, width, height])

  /* -- cells: a range is a drag, not a modifier -------------------------- */

  useEffect(() => {
    const cellAt = (target: EventTarget | null): { row: number; col: number } | null => {
      const cell = target instanceof Element ? target.closest<HTMLElement>('[data-table-cell]') : null
      if (!cell) return null
      const row = cell.parentElement?.closest<HTMLElement>('[data-table-row]')
      if (!row) return null
      const rowIndex = Array.from(frame.querySelectorAll('[data-table-row]')).indexOf(row)
      const colIndex = Array.from(row.querySelectorAll('[data-table-cell]')).indexOf(cell)
      if (rowIndex < 0 || colIndex < 0) return null
      return { row: rowIndex, col: colIndex }
    }

    const onDown = (event: PointerEvent): void => {
      const start = cellAt(event.target)
      if (!start) return
      if (event.button === 2) {
        // Right-click keeps a range you already have. Otherwise the menu is about
        // one cell while the paint underneath it says four.
        setSel((prev) => {
          const held = prev ? selRect(prev, latest.current) : null
          return rectHolds(held, start.row, start.col)
            ? prev
            : { kind: 'cells', rect: { r0: start.row, c0: start.col, r1: start.row, c1: start.col } }
        })
        return
      }
      if (event.button !== 0) return

      setSel({ kind: 'cells', rect: { r0: start.row, c0: start.col, r1: start.row, c1: start.col } })

      let crossed = false
      const endDrag = (): void => {
        window.removeEventListener('pointermove', onPointerMove)
        window.removeEventListener('pointerup', endDrag)
        window.removeEventListener('pointercancel', endDrag)
        endCellDrag.current = null
        restoreTextSelection()
      }
      const onPointerMove = (moveEvent: PointerEvent): void => {
        const over = cellAt(document.elementFromPoint(moveEvent.clientX, moveEvent.clientY))
        if (!over) return
        if (!crossed) {
          if (over.row === start.row && over.col === start.col) return
          crossed = true
          // Two answers to one gesture, a ragged text range inside one cell and a
          // clean rectangle across four, is the thing to avoid. The moment the
          // drag leaves its own cell, the caret loses. Dropping the range once is
          // not enough by itself: the browser starts sweeping a fresh one under
          // the rectangle unless the same guard every other drag uses is up, and
          // that guard is a class rather than an inline style because WebKitGTK
          // ignores the unprefixed property written from script.
          ;(document.activeElement as HTMLElement | null)?.blur()
          window.getSelection()?.removeAllRanges()
          suppressTextSelection()
        }
        setSel({ kind: 'cells', rect: { r0: start.row, c0: start.col, r1: over.row, c1: over.col } })
      }
      endCellDrag.current = endDrag
      window.addEventListener('pointermove', onPointerMove)
      window.addEventListener('pointerup', endDrag)
      window.addEventListener('pointercancel', endDrag)
    }

    const onContextMenu = (event: MouseEvent): void => {
      if (!editable) return
      // A misspelled word's fixes are the editor menu's, and there is no other way to reach them in a cell.
      if (onProofMark(event.target)) return
      event.preventDefault()
      // Stopped here so the editor's own menu does not also open: two menus for
      // one press, one of them about the wrong thing.
      event.stopPropagation()
      const box = frame.getBoundingClientRect()
      setMenuAt({ x: event.clientX - box.left, y: event.clientY - box.top })
    }

    frame.addEventListener('pointerdown', onDown)
    // The whole padded box, so a right-click on the table's own margin (with a row
    // already held) still answers about that row rather than about nothing.
    scroll.addEventListener('contextmenu', onContextMenu)
    return () => {
      frame.removeEventListener('pointerdown', onDown)
      scroll.removeEventListener('contextmenu', onContextMenu)
      // A drag still running when the table goes away would otherwise keep both
      // its window listeners and the app-wide selection guard.
      endCellDrag.current?.()
    }
  }, [frame, scroll, editable])

  /* -- the context-menu key ---------------------------------------------- */

  /**
   * The keyboard's own way of asking for a menu, which is the only route a
   * keyboard has to any of the cell or table verbs.
   *
   * It cannot be handled beside the right-click, because the two arrive from
   * opposite directions. A press lands on a cell and bubbles *up* to the padded
   * box; the context-menu key targets whatever holds focus, which is the editor's
   * own root, an *ancestor* of the box. So that event never passes the listener
   * above at all, and the test for owning it is the mirror image: the target
   * contains this table rather than being contained by it, and the caret is in one
   * of its cells. Anything else is another block's business.
   *
   * The menu opens under the caret's own cell rather than at the coordinates on
   * the event, which for this key are meaningless.
   */
  useEffect(() => {
    if (!editable) return
    const onKeyboardMenu = (event: MouseEvent): void => {
      const target = event.target
      if (!(target instanceof Node) || !target.contains(frame)) return
      const here = caretCell()
      if (!here || onProofMark(window.getSelection()?.focusNode ?? null)) return
      event.preventDefault()
      event.stopPropagation()
      // Keep a range that already holds the caret's cell, for the same reason a
      // right-click does: the menu must be about what the paint says it is about.
      setSel((prev) =>
        rectHolds(prev ? selRect(prev, latest.current) : null, here.row, here.col)
          ? prev
          : { kind: 'cells', rect: { r0: here.row, c0: here.col, r1: here.row, c1: here.col } },
      )
      setMenuAt({ x: grid.x[here.col], y: grid.y[here.row + 1] })
    }
    document.addEventListener('contextmenu', onKeyboardMenu)
    return () => document.removeEventListener('contextmenu', onKeyboardMenu)
  }, [frame, editable, caretCell, grid])

  useTableKeys({
    frame,
    scroll,
    editable,
    sel,
    setSel,
    latest,
    apply,
    replaceTable,
    focusCell,
    runHistory,
    caretCell,
    atTextEdge,
  })

  useTablePaste({ frame, editable, setSel, caretCell })

  /* -- the pointer, when it lands somewhere else ------------------------- */

  /**
   * A press into another block drops whatever this table had selected.
   *
   * The keyboard gate above does this too, but only on the next keystroke, and a
   * black cell left standing in a table you clicked away from reads as though it
   * were still the thing being talked about. Capture, so it is decided before the
   * press reaches whatever it landed on.
   *
   * "Into another block" is the exact scope, and getting it wrong is what broke
   * every menu. A press has to be *inside the editor's own content* to count: the
   * table's menus are portalled onto the body, so a press on a menu item is not
   * in the editable root at all, and clearing the selection there swapped the cell
   * menu to its table-settings fallback out from under the pointer, so the item
   * released on nothing. So a press that is not in the editable root, or is in
   * this table's own box, is left alone; only one that landed in another block
   * clears the paint.
   */
  useEffect(() => {
    if (!editable) return
    const root = frame.closest('.ProseMirror')
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (scroll.contains(target)) return
      if (!root || !root.contains(target)) return
      setSel((prev) => (prev === null ? prev : null))
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [frame, scroll, editable])

  /* -- the handle: one control, three outcomes --------------------------- */

  /**
   * Press selects, a quick click opens, drag reorders.
   *
   * Not a bar that one click turns into a handle for a second click to open: that is two
   * presses on the same three millimetres of screen, the first of which does nothing you
   * can use. There is only one column it could be talking about by the time you have reached
   * for it, so the press does the selecting and the release that completes a click does the
   * opening. A press that travelled or was held past {@link CLICK_MS} opens nothing.
   */
  const onHandleDown = (event: ReactPointerEvent, kind: 'row' | 'col', at: number): void => {
    if (event.button !== 0) return
    setSel(kind === 'row' ? { kind: 'row', at } : { kind: 'col', at })
    // The document's caret goes into the run as well, without focus, because the
    // caret is what says which table the keyboard is talking to. Without this a
    // row grabbed from cold leaves the caret in whatever block it was last in, and
    // the verbs the selection exists for answer about that block instead.
    focusCell(kind === 'row' ? at : 0, kind === 'row' ? 0 : at, { focus: false })
    ;(document.activeElement as HTMLElement | null)?.blur()

    // A press on the handle of an open menu dismisses it, so the release must not open it again.
    const wasOpen = pinned?.kind === kind
    const pressedAt = performance.now()
    const startX = event.clientX
    const startY = event.clientY
    const box = frame.getBoundingClientRect()
    const edges = kind === 'col' ? grid.x : grid.y
    let to = -1
    let dragged = false

    const finish = (): void => {
      if (dragged) restoreTextSelection()
      endHandleDrag.current = null
    }

    const onPointerMove = (moveEvent: PointerEvent): void => {
      const now = kind === 'col' ? moveEvent.clientX : moveEvent.clientY
      pointerAt.current = { x: moveEvent.clientX, y: moveEvent.clientY }
      if (!dragged) {
        if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < DRAG_PX) return
        dragged = true
        suppressTextSelection()
      }
      placeGhost()
      const local = now - (kind === 'col' ? box.left : box.top)
      // The nearest boundary, not the nearest column: what a drop indicator points
      // at is the gap between two things.
      to = edges.reduce(
        (best, edge, index) => (Math.abs(edge - local) < Math.abs(edges[best] - local) ? index : best),
        0,
      )
      setMove((prev) => (prev && prev.to === to ? prev : { kind, from: at, to }))
    }

    const onUp = (): void => {
      finish()
      if (!dragged) {
        if (!wasOpen && performance.now() - pressedAt <= CLICK_MS) setPinned({ kind, at })
        return
      }
      setMove(null)
      if (to >= 0 && movesAnything(at, to)) {
        const table = latest.current
        const landed = landedAt(at, to)
        // The caret goes with the run, so the keyboard still has a table to talk to.
        replaceTable(kind === 'row' ? moveRow(table, at, to) : moveCol(table, at, to), {
          caret: kind === 'row' ? { row: landed, col: 0 } : { row: 0, col: landed },
        })
        setSel(kind === 'row' ? { kind: 'row', at: landed } : { kind: 'col', at: landed })
      }
    }

    // Nothing has moved yet: this drag only paints where the run would land, so
    // abandoning it is dropping that indicator and reordering nothing. The run
    // the press selected stays selected, which is what the press meant.
    const onAbort = (): void => {
      finish()
      setMove(null)
    }

    pointerAt.current = { x: startX, y: startY }
    const stop = trackDrag({ move: onPointerMove, end: onUp, abort: onAbort, grabbing: true })
    endHandleDrag.current = () => {
      stop()
      finish()
    }
  }

  // Hover was frozen while the menu was up, so it is stale by the time the menu
  // closes. The next pointer move puts back whatever is really under it.
  const onAxisMenu = (open: boolean, kind: 'row' | 'col', at: number): void => {
    setPinned(open ? { kind, at } : null)
    if (!open) setNear(null)
  }

  /* -- rails: one gesture, and a click is n = 1 -------------------------- */

  const onRailDown = (event: ReactPointerEvent, kind: 'row' | 'col'): void => {
    if (event.button !== 0) return
    event.preventDefault()

    const table = latest.current
    const start = kind === 'row' ? event.clientY : event.clientX
    // One step per thing added, at the size of the thing.
    const rowHeight = Math.max(28, height - (grid.y[grid.y.length - 2] ?? 0))
    const step = kind === 'row' ? rowHeight : TABLE_COL_W
    const at = kind === 'row' ? tableRows(table).length : columnCount(table)

    // Columns stop at the edge of the pane. A table dragged past it is a table you
    // cannot read, scrolled away from the rail that made it, and the drag that got
    // you there felt like nothing was happening. Rows have no such problem: the
    // page is already the thing that scrolls.
    const room = Math.floor((scroll.clientWidth - width - REACH) / TABLE_COL_W)
    const cap = kind === 'row' ? MAX_ADD : Math.max(1, Math.min(MAX_ADD, room))

    /**
     * How far back the drag may go: past its own starting point, into rows that
     * were already there, but only while they are empty. The rail is the size
     * handle for the table, and a size handle that can only grow is half a
     * control; what it must never do is take words away, so the trailing blank run
     * is exactly how far it reaches and the first row with anything in it stops it
     * dead.
     */
    const spare = (() => {
      let count = 0
      const body = tableRows(table)
      if (kind === 'row') {
        for (let i = body.length - 1; i >= 1; i--) {
          if (rowCells(body[i]).some((cell) => cell.textContent.trim().length > 0)) break
          count++
        }
      } else {
        for (let i = columnCount(table) - 1; i >= 1; i--) {
          if (body.some((row) => (rowCells(row)[i]?.textContent ?? '').trim().length > 0)) break
          count++
        }
      }
      return count
    })()

    let count = 0
    const shapeFor = (n: number): PMNode => {
      if (n === 0) return table
      if (n > 0) {
        return kind === 'row'
          ? insertRows(table, tableRows(table).length, n)
          : insertCols(table, columnCount(table), n)
      }
      return kind === 'row' ? trimRows(table, -n) : trimCols(table, -n)
    }
    const preview = (next: number): void => {
      if (next === count) return
      const grew = next > count
      count = next
      replaceTable(shapeFor(count), { addToHistory: false })
      // Keep the growing edge in view. A column added off the right of the pane is
      // a column you have to go looking for to find out whether the drag did
      // anything at all.
      if (kind === 'col' && grew) scroll.scrollLeft = scroll.scrollWidth
    }

    setGrowing(kind)
    preview(1)

    const onPointerMove = (moveEvent: PointerEvent): void => {
      const delta = (kind === 'row' ? moveEvent.clientY : moveEvent.clientX) - start
      preview(Math.max(-spare, Math.min(cap, 1 + Math.floor(delta / step))))
    }

    const onUp = (): void => {
      setGrowing(null)
      const final = shapeFor(count)
      // Put the pre-drag table back invisibly, then commit once: the twenty shapes
      // the drag passed through are not twenty things to undo.
      replaceTable(table, { addToHistory: false })
      if (count === 0) return
      // Land the caret in what was just made. A row you then have to click into is
      // half a feature.
      replaceTable(final, kind === 'row' && count > 0 ? { caret: { row: at, col: 0 } } : undefined)
    }

    // The preview is the table itself, so a gesture that never reaches its
    // release has to be handed the pre-drag shape back the same way an empty
    // one is. The first row is already on screen by now, and Escape is the way
    // back off it.
    const onAbort = (): void => {
      setGrowing(null)
      replaceTable(table, { addToHistory: false })
    }

    trackDrag({ move: onPointerMove, end: onUp, abort: onAbort })
  }

  /* -- resize ------------------------------------------------------------ */

  const onResizeDown = (event: ReactPointerEvent, at: number): void => {
    if (event.button !== 0) return
    event.preventDefault()
    const table = latest.current
    const startX = event.clientX
    const startWidth = grid.x[at + 1] - grid.x[at]
    setResizing(at)
    let last = startWidth

    const onPointerMove = (moveEvent: PointerEvent): void => {
      last = startWidth + (moveEvent.clientX - startX)
      replaceTable(setColumnWidth(table, at, last), { addToHistory: false })
    }
    const onUp = (): void => {
      setResizing(null)
      replaceTable(table, { addToHistory: false })
      if (Math.abs(last - startWidth) < 1) return
      replaceTable(setColumnWidth(table, at, last))
    }
    // The same rollback the release runs, with nothing committed after it.
    const onAbort = (): void => {
      setResizing(null)
      replaceTable(table, { addToHistory: false })
    }
    trackDrag({ move: onPointerMove, end: onUp, abort: onAbort })
  }

  /* -- paint ------------------------------------------------------------- */

  const band: CSSProperties | null =
    rect && ready && rect.r1 < rows && rect.c1 < cols
      ? {
          left: grid.x[rect.c0],
          width: grid.x[rect.c1 + 1] - grid.x[rect.c0],
          top: grid.y[rect.r0],
          height: grid.y[rect.r1 + 1] - grid.y[rect.r0],
        }
      : null

  // A caret already says where you are, so a single cell being typed in keeps the
  // ring and drops the wash. Anything larger keeps both: there is no caret to read
  // it from.
  const washed = Boolean(rect) && !(sel?.kind === 'cells' && rect !== null && isSingleCell(rect))

  /**
   * Whether a piece of chrome is being reached for.
   *
   * A data attribute rather than an inline transition. The timing is the app's
   * (`--duration-reveal` / `--duration-conceal`), and the asymmetry falls out of
   * which state the element is in, so the stylesheet owns it and reducing motion
   * reaches it. Written as a number in JS it could not be overridden at all.
   */
  const shown = (on: boolean): { 'data-shown'?: '' } => (on ? { 'data-shown': '' } : {})

  /**
   * Hover beats selection while the pointer is inside: the handle says where you
   * are, and the band already says what is selected. Once the pointer leaves, the
   * handle fades out where it stands rather than snapping home.
   */
  const axisAt = (kind: 'row' | 'col'): number => {
    if (pinned?.kind === kind) return pinned.at
    if (move?.kind === kind) return move.from
    const hovered = (kind === 'col' ? near?.col : near?.row) ?? -1
    if (hovered >= 0) return hovered
    return sel?.kind === kind ? sel.at : -1
  }
  const colAt = axisAt('col')
  const rowAt = axisAt('row')
  if (colAt >= 0) restCol.current = colAt
  if (rowAt >= 0) restRow.current = rowAt
  const colIdx = Math.min(restCol.current, Math.max(0, cols - 1))
  const rowIdx = Math.min(restRow.current, Math.max(0, rows - 1))

  if (!ready) return null

  return (
    <>
      <div className="notes-table-overlay">
        {band ? (
          <div
            className="notes-table-band"
            style={{ ...band, background: washed ? 'var(--sel-block)' : undefined }}
          />
        ) : null}
        {move ? (
          <div
            className="notes-table-source"
            style={
              move.kind === 'col'
                ? { left: grid.x[move.from], width: grid.x[move.from + 1] - grid.x[move.from], top: 0, height }
                : { top: grid.y[move.from], height: grid.y[move.from + 1] - grid.y[move.from], left: 0, width }
            }
          />
        ) : null}
        {move && movesAnything(move.from, move.to) ? (
          <div
            className="notes-table-drop"
            data-axis={move.kind}
            style={
              move.kind === 'col'
                ? { left: grid.x[move.to] - 1, width: 2, top: -6, height: height + 12 }
                : { top: grid.y[move.to] - 1, height: 2, left: -6, width: width + 12 }
            }
          />
        ) : null}
      </div>

      {move
        ? createPortal(
            <DragGhost
              ref={ghostRef}
              icon="common/grip-vertical"
              label={t('NotesEditor', move.kind === 'row' ? 'TableRowDragLabel' : 'TableColumnDragLabel', {
                0: move.from + 1,
              })}
            />,
            document.body,
          )
        : null}

      {editable ? (
        <>
          <div
            className="notes-table-handle-slot"
            {...shown(colAt >= 0)}
            style={{
              left: grid.x[colIdx],
              width: grid.x[colIdx + 1] - grid.x[colIdx],
              top: -(HANDLE + GAP),
              height: HANDLE,
            }}
          >
            <AxisHandle
              kind="col"
              at={colIdx}
              on={sel?.kind === 'col' && sel.at === colIdx}
              label={t('NotesEditor', 'TableColumnActions', { 0: colIdx + 1 })}
              open={pinned?.kind === 'col'}
              onDown={onHandleDown}
              onOpenChange={onAxisMenu}
            >
              <AxisMenuItems
                node={node}
                apply={apply}
                clearSelection={clearSelection}
                kind="col"
                at={colIdx}
              />
            </AxisHandle>
          </div>

          <div
            className="notes-table-handle-slot"
            {...shown(rowAt >= 0)}
            style={{
              top: grid.y[rowIdx],
              height: grid.y[rowIdx + 1] - grid.y[rowIdx],
              left: -(HANDLE + GAP),
              width: HANDLE,
            }}
          >
            <AxisHandle
              kind="row"
              at={rowIdx}
              on={sel?.kind === 'row' && sel.at === rowIdx}
              label={t('NotesEditor', 'TableRowActions', { 0: rowIdx + 1 })}
              open={pinned?.kind === 'row'}
              onDown={onHandleDown}
              onOpenChange={onAxisMenu}
            >
              <AxisMenuItems
                node={node}
                apply={apply}
                clearSelection={clearSelection}
                kind="row"
                at={rowIdx}
              />
            </AxisHandle>
          </div>

          {/* Only the two boundaries of the column you are in: a hit strip on every
              edge is nine invisible controls sitting on top of the text you are
              trying to click into. */}
          {Array.from({ length: cols }, (_unused, index) => {
            const live = resizing === index || near?.col === index || near?.col === index + 1
            return (
              <div
                key={`w${index}`}
                onPointerDown={(event) => onResizeDown(event, index)}
                className="notes-table-resize"
                // The state, not a utility class. The chrome layer's own rules sit
                // at a higher specificity than a utility, so a strip told to stand
                // down with one stayed in front of the text regardless.
                data-live={live ? '' : undefined}
                style={{ left: grid.x[index + 1] - 4, top: 0, height }}
              >
                <span data-on={resizing === index ? 'true' : undefined} />
              </div>
            )
          })}

          <Rail
            kind="col"
            label={t('NotesEditor', 'TableAddColumn')}
            shown={Boolean(near?.right) || growing === 'col'}
            style={{ left: width + GAP, top: 0, width: 14, height }}
            onPointerDown={(event) => onRailDown(event, 'col')}
          />
          <Rail
            kind="row"
            label={t('NotesEditor', 'TableAddRow')}
            shown={Boolean(near?.bottom) || growing === 'row'}
            style={{ left: 0, top: height + GAP, width: width || undefined, height: 14 }}
            onPointerDown={(event) => onRailDown(event, 'row')}
          />

          {/* A zero-size anchor where the press landed, so the styled menu can be
              raised at the pointer without a second menu implementation. */}
          <Menu
            open={menuAt !== null}
            onOpenChange={(open) => {
              if (open) return
              setMenuAt(null)
              setNear(null)
            }}
          >
            <MenuTrigger asChild>
              <span
                aria-hidden
                className="pointer-events-none absolute block size-0"
                style={{ left: menuAt?.x ?? 0, top: menuAt?.y ?? 0 }}
              />
            </MenuTrigger>
            <MenuContent align="start">
              {/* A held row or column is what the press is about; anything else is
                  about the cells under it. */}
              {sel && sel.kind !== 'cells' ? (
                <AxisMenuItems
                  node={node}
                  apply={apply}
                  clearSelection={clearSelection}
                  kind={sel.kind}
                  at={sel.at}
                />
              ) : (
                <CellMenuItems node={node} apply={apply} clearSelection={clearSelection} rect={rect} />
              )}
            </MenuContent>
          </Menu>
        </>
      ) : null}
    </>
  )
}
