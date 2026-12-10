import { useEffect, type Dispatch, type RefObject, type SetStateAction } from 'react'
import type { Node as PMNode } from 'prosemirror-model'

import { gridToTsv, linesToHtml, writeGridToClipboard } from '../../clipboard/table-grid'
import {
  clearRect,
  columnCount,
  insertRows,
  isSingleCell,
  normalizeRect,
  readRectLines,
  readRectText,
  tableRows,
} from './model'
import { selRect, type Sel, type TableCaret } from './table-selection'

const ARROWS: Readonly<Record<string, { row: number; col: number; back: boolean }>> = {
  ArrowUp: { row: -1, col: 0, back: true },
  ArrowDown: { row: 1, col: 0, back: false },
  ArrowLeft: { row: 0, col: -1, back: true },
  ArrowRight: { row: 0, col: 1, back: false },
}

interface TableKeysOptions {
  frame: HTMLElement
  scroll: HTMLElement
  editable: boolean
  sel: Sel | null
  setSel: Dispatch<SetStateAction<Sel | null>>
  latest: RefObject<PMNode>
  apply: (next: PMNode) => void
  replaceTable: (
    next: PMNode,
    options?: { caret?: { row: number; col: number }; addToHistory?: boolean },
  ) => void
  focusCell: (row: number, col: number, options?: { edge?: 'start' | 'end'; focus?: boolean }) => void
  runHistory: (kind: 'undo' | 'redo') => void
  caretCell: () => TableCaret | null
  atTextEdge: (dir: 'up' | 'down') => boolean
}

// Bound on the document in the capture phase so it runs before ProseMirror's key handler.
export function useTableKeys({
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
}: TableKeysOptions): void {
  useEffect(() => {
    if (!editable) return

    const goTo = (row: number, col: number, edge: 'start' | 'end' = 'start'): void => {
      focusCell(row, col, { edge })
      setSel({ kind: 'cells', rect: { r0: row, c0: col, r1: row, c1: col } })
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target
      if (!(target instanceof Node) || !(target.contains(frame) || scroll.contains(target))) return
      // A focused resize strip handles its own keys even while the caret sits in a cell.
      if (target instanceof Element && target.closest('.notes-table-resize')) return

      const table = latest.current
      const rowCount = tableRows(table).length
      const colCount = columnCount(table)
      const here = caretCell()

      if (!here) {
        if (sel) setSel(null)
        return
      }

      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        const key = event.key.toLowerCase()
        if ((key === 'c' || key === 'x') && sel) {
          const rect = selRect(sel, table)
          if (!(sel.kind === 'cells' && isSingleCell(rect))) {
            event.preventDefault()
            event.stopPropagation()
            void writeGridToClipboard({
              text: gridToTsv(readRectText(table, rect)),
              html: linesToHtml(readRectLines(table, rect)),
            }).then((written) => {
              // A cut that never reached the clipboard must not lose the cells.
              if (key === 'x' && written) apply(clearRect(latest.current, rect))
            })
            return
          }
        }
        if ((key === 'z' || key === 'y') && sel) {
          // A held run took focus out of the editor so the key never reaches it.
          const root = frame.closest<HTMLElement>('.ProseMirror')
          if (root && !root.contains(document.activeElement)) {
            event.preventDefault()
            event.stopPropagation()
            focusCell(here.row, here.col, { edge: 'end' })
            runHistory(key === 'y' || event.shiftKey ? 'redo' : 'undo')
            return
          }
        }
        if (key === 'v' && sel) {
          // A paste goes to the focused element. Focus moves into the run's first cell first.
          const rect = selRect(sel, table)
          const single = sel.kind === 'cells' && isSingleCell(rect)
          if (!single || !frame.closest('.ProseMirror')?.contains(document.activeElement)) {
            focusCell(rect.r0, rect.c0, { edge: 'end' })
          }
          return
        }
      }

      if (event.key === 'Escape') {
        if (!sel) return
        event.stopPropagation()
        setSel(null)
        return
      }

      if (event.key === 'Delete' || event.key === 'Backspace') {
        const range = sel ? selRect(sel, table) : null
        if (!range || (sel?.kind === 'cells' && isSingleCell(range))) return
        event.preventDefault()
        event.stopPropagation()
        apply(clearRect(table, range))
        return
      }

      if (event.key === 'Tab') {
        event.preventDefault()
        event.stopPropagation()
        let row = here.row
        let col = here.col + (event.shiftKey ? -1 : 1)
        if (col < 0) {
          col = colCount - 1
          row -= 1
        }
        if (col >= colCount) {
          col = 0
          row += 1
        }
        if (row < 0) return
        if (row >= rowCount) {
          replaceTable(insertRows(table, rowCount, 1), { caret: { row, col: 0 } })
          setSel({ kind: 'cells', rect: { r0: row, c0: 0, r1: row, c1: 0 } })
          return
        }
        goTo(row, col)
        return
      }

      const arrow = ARROWS[event.key]
      if (arrow) {
        // Up and down ask the layout since a wrapped cell has lines the document does not model.
        const leaving =
          arrow.col === 0
            ? atTextEdge(arrow.row < 0 ? 'up' : 'down')
            : arrow.back
              ? here.atStart
              : here.atEnd
        const held = sel?.kind === 'cells' ? normalizeRect(sel.rect) : null
        const ranged = held !== null && !isSingleCell(held)

        if (event.shiftKey) {
          if (event.ctrlKey || event.metaKey || event.altKey) return
          if (!ranged && !leaving) return
          const tip = sel?.kind === 'cells' ? sel.rect : { r0: here.row, c0: here.col, r1: here.row, c1: here.col }
          const next = {
            r0: tip.r0,
            c0: tip.c0,
            r1: Math.max(0, Math.min(rowCount - 1, tip.r1 + arrow.row)),
            c1: Math.max(0, Math.min(colCount - 1, tip.c1 + arrow.col)),
          }
          event.preventDefault()
          event.stopPropagation()
          setSel({ kind: 'cells', rect: next })
          return
        }
        if (ranged) setSel({ kind: 'cells', rect: { r0: here.row, c0: here.col, r1: here.row, c1: here.col } })
        if (!leaving) return

        let row = here.row + arrow.row
        let col = here.col + arrow.col
        if (col < 0) {
          col = colCount - 1
          row -= 1
        } else if (col >= colCount) {
          col = 0
          row += 1
        }
        if (row < 0 || row >= rowCount) return
        event.preventDefault()
        event.stopPropagation()
        goTo(row, col, arrow.back && arrow.col !== 0 ? 'end' : 'start')
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [frame, scroll, editable, sel, setSel, latest, apply, replaceTable, focusCell, runHistory, caretCell, atTextEdge])
}
