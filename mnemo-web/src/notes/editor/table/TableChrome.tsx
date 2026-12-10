import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Node as PMNode } from 'prosemirror-model'

import { Menu, MenuContent, MenuTrigger } from '@/components/ui/menu'
import { restoreTextSelection, suppressTextSelection } from '@/lib/dnd/drag-select'
import { useT } from '@/i18n/useT'

import {
  TABLE_COL_W,
  TABLE_MIN_COL_W,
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
  steppedColumnWidth,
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

const DRAG_PX = 4
const CLICK_MS = 350
const GHOST_DX = 14
const GHOST_DY = 12
const HANDLE = 12
const GAP = 5
const MAX_ADD = 20
const REACH = 28
export interface TableChromeProps {
  node: PMNode
  frame: HTMLElement
  // Pointer moves are tracked on the padded box because the handles sit outside the frame.
  scroll: HTMLElement
  editable: boolean
  replaceTable: (
    next: PMNode,
    options?: { caret?: { row: number; col: number }; addToHistory?: boolean },
  ) => void
  focusCell: (row: number, col: number, options?: { edge?: 'start' | 'end'; focus?: boolean }) => void
  runHistory: (kind: 'undo' | 'redo') => void
  caretCell: () => TableCaret | null
  atTextEdge: (dir: 'up' | 'down') => boolean
}

function onProofMark(node: EventTarget | null): boolean {
  const element = node instanceof Element ? node : node instanceof Node ? node.parentElement : null
  return element?.closest('.proof-mark') != null
}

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
  const [move, setMove] = useState<{ kind: 'row' | 'col'; from: number; to: number } | null>(null)
  const [growing, setGrowing] = useState<'row' | 'col' | null>(null)
  const [resizing, setResizing] = useState<number | null>(null)
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null)
  const [pinned, setPinned] = useState<{ kind: 'row' | 'col'; at: number } | null>(null)
  const menuOpen = pinned !== null || menuAt !== null

  useEffect(() => {
    if (editable) return
    setPinned(null)
    setMenuAt(null)
  }, [editable])

  const ghostRef = useRef<HTMLDivElement>(null)
  const pointerAt = useRef({ x: 0, y: 0 })
  // Ends a running drag if the note switches mid-drag so no guards are left.
  const endHandleDrag = useRef<(() => void) | null>(null)
  const restCol = useRef(0)
  const restRow = useRef(0)
  const latest = useRef(node)
  latest.current = node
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

  useEffect(() => {
    if (!editable) return
    if (menuOpen) return
    const onMove = (event: PointerEvent): void => {
      if (growing) return
      const box = frame.getBoundingClientRect()
      const x = event.clientX - box.left
      const y = event.clientY - box.top
      const inX = x > -(HANDLE + GAP + 4) && x < width + REACH
      const inY = y > -(HANDLE + GAP + 4) && y < height + REACH
      const next = {
        row: inX ? bandAt(grid.y, y) : -1,
        col: inY ? bandAt(grid.x, x) : -1,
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
    scroll.addEventListener('pointermove', onMove)
    scroll.addEventListener('pointerleave', onLeave)
    return () => {
      scroll.removeEventListener('pointermove', onMove)
      scroll.removeEventListener('pointerleave', onLeave)
    }
  }, [frame, scroll, editable, growing, menuOpen, grid, width, height])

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
        // Right-click keeps an existing range so the menu acts on what is painted.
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
          // The body guard stops a text range forming under the cell rectangle.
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
      // Spelling fixes are reachable from the editor menu only inside a cell.
      if (onProofMark(event.target)) return
      event.preventDefault()
      event.stopPropagation()
      const box = frame.getBoundingClientRect()
      setMenuAt({ x: event.clientX - box.left, y: event.clientY - box.top })
    }

    frame.addEventListener('pointerdown', onDown)
    scroll.addEventListener('contextmenu', onContextMenu)
    return () => {
      frame.removeEventListener('pointerdown', onDown)
      scroll.removeEventListener('contextmenu', onContextMenu)
      endCellDrag.current?.()
    }
  }, [frame, scroll, editable])

  useEffect(() => {
    if (!editable) return
    const onKeyboardMenu = (event: MouseEvent): void => {
      const target = event.target
      if (!(target instanceof Node) || !target.contains(frame)) return
      const here = caretCell()
      if (!here || onProofMark(window.getSelection()?.focusNode ?? null)) return
      event.preventDefault()
      event.stopPropagation()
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

  // A press outside the editor keeps the selection so the menu still targets the same row.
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

  const onHandleDown = (event: ReactPointerEvent, kind: 'row' | 'col', at: number): void => {
    if (event.button !== 0) return
    setSel(kind === 'row' ? { kind: 'row', at } : { kind: 'col', at })
    // Place the document caret in the run without focus so keyboard commands target this table.
    focusCell(kind === 'row' ? at : 0, kind === 'row' ? 0 : at, { focus: false })
    ;(document.activeElement as HTMLElement | null)?.blur()

    // A press on the handle of an open menu dismisses it so the release must not reopen it.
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
        replaceTable(kind === 'row' ? moveRow(table, at, to) : moveCol(table, at, to), {
          caret: kind === 'row' ? { row: landed, col: 0 } : { row: 0, col: landed },
        })
        setSel(kind === 'row' ? { kind: 'row', at: landed } : { kind: 'col', at: landed })
      }
    }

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

  const onAxisMenu = (open: boolean, kind: 'row' | 'col', at: number): void => {
    setPinned(open ? { kind, at } : null)
    if (!open) setNear(null)
  }

  const onRailDown = (event: ReactPointerEvent, kind: 'row' | 'col'): void => {
    if (event.button !== 0) return
    event.preventDefault()

    const table = latest.current
    const start = kind === 'row' ? event.clientY : event.clientX
    const rowHeight = Math.max(28, height - (grid.y[grid.y.length - 2] ?? 0))
    const step = kind === 'row' ? rowHeight : TABLE_COL_W
    const at = kind === 'row' ? tableRows(table).length : columnCount(table)

    // Columns stop at the pane edge because a wider table cannot be read. Rows scroll with the page.
    const room = Math.floor((scroll.clientWidth - width - REACH) / TABLE_COL_W)
    const cap = kind === 'row' ? MAX_ADD : Math.max(1, Math.min(MAX_ADD, room))

    // Stops at the first row with content. Words are never removed.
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
      replaceTable(table, { addToHistory: false })
      if (count === 0) return
      replaceTable(final, kind === 'row' && count > 0 ? { caret: { row: at, col: 0 } } : undefined)
    }

    const onAbort = (): void => {
      setGrowing(null)
      replaceTable(table, { addToHistory: false })
    }

    trackDrag({ move: onPointerMove, end: onUp, abort: onAbort })
  }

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
    const onAbort = (): void => {
      setResizing(null)
      replaceTable(table, { addToHistory: false })
    }
    trackDrag({ move: onPointerMove, end: onUp, abort: onAbort })
  }

  const onResizeKey = (event: ReactKeyboardEvent, at: number): void => {
    const width = grid.x[at + 1] - grid.x[at]
    const next = steppedColumnWidth(event.key, event.shiftKey, width)
    if (next === null) return
    event.preventDefault()
    event.stopPropagation()
    if (next !== Math.round(width)) replaceTable(setColumnWidth(latest.current, at, next))
  }

  const band: CSSProperties | null =
    rect && ready && rect.r1 < rows && rect.c1 < cols
      ? {
          left: grid.x[rect.c0],
          width: grid.x[rect.c1 + 1] - grid.x[rect.c0],
          top: grid.y[rect.r0],
          height: grid.y[rect.r1 + 1] - grid.y[rect.r0],
        }
      : null

  const washed = Boolean(rect) && !(sel?.kind === 'cells' && rect !== null && isSingleCell(rect))

  const shown = (on: boolean): { 'data-shown'?: '' } => (on ? { 'data-shown': '' } : {})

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

          {Array.from({ length: cols }, (_unused, index) => {
            const live = resizing === index || near?.col === index || near?.col === index + 1
            const colWidth = Math.round(grid.x[index + 1] - grid.x[index])
            return (
              <div
                key={`w${index}`}
                onPointerDown={(event) => onResizeDown(event, index)}
                onKeyDown={editable ? (event) => onResizeKey(event, index) : undefined}
                role="separator"
                aria-orientation="vertical"
                aria-label={t('NotesEditor', 'TableColumnWidth', { 0: index + 1 })}
                aria-valuenow={colWidth}
                aria-valuemin={TABLE_MIN_COL_W}
                aria-valuemax={Math.round(width)}
                aria-valuetext={t('NotesEditor', 'TableColumnWidthValue', { 0: colWidth })}
                tabIndex={editable ? 0 : undefined}
                contentEditable={false}
                className="notes-table-resize"
                // State rather than a utility class because the chrome rules outrank utilities.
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
