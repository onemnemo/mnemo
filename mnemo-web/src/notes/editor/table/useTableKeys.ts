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

/**
 * The four arrows as one step each, plus which end of the cell's text they leave
 * from. Written once so the two axes cannot drift: the sideways pair shipped
 * unhandled, and the outline stayed behind every time the caret crossed a cell
 * boundary left or right.
 */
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
  /** The live node, for a handler bound once. */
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

/**
 * Bound on the document, in the capture phase, and not on the table.
 *
 * The caret lives in ProseMirror's own contentEditable root, so that is where a
 * keystroke fires; the table's frame is a *descendant* of it and never sees the
 * event at all. Bound there, every key below was dead in the running editor and
 * ProseMirror's fallback took the arrows, which walks the cells in document
 * order: up landed one cell to the left and down one cell to the right.
 *
 * Capture rather than bubble, because ProseMirror's own handler sits on a
 * deeper element and would otherwise act first. That makes the gate strict on
 * purpose: this editor's subtree, this table's caret, and only the keys the
 * table actually owns. Everything else falls through untouched.
 */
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
      // This editor's subtree: the root the caret is in contains the table. Or the
      // table's own chrome, where focus rests after a handle's menu closes.
      const target = event.target
      if (!(target instanceof Node) || !(target.contains(frame) || scroll.contains(target))) return

      const table = latest.current
      const rowCount = tableRows(table).length
      const colCount = columnCount(table)
      const here = caretCell()

      /**
       * The caret is this table's licence to answer a key, and every table in the
       * note is asked about every keystroke, because the gate above can only test
       * that the event came from *an* editor containing this one.
       *
       * Without this, a row left selected went on owning Backspace after the caret
       * had moved to another block entirely: pressing it in a code block wiped a
       * row of a table further up the page instead of deleting a character. Escape
       * was swallowed the same way. So a caret that is not in this table takes the
       * paint with it, and the key falls through untouched to whatever the caret
       * is actually in.
       */
      if (!here) {
        if (sel) setSel(null)
        return
      }

      // Copy, cut or paste with cells held. The paint is chrome state, invisible to
      // the editor's own clipboard, so a copy writes the grid here as tab separated
      // text and an HTML table, the two a spreadsheet reads. A single cell is left
      // to the ordinary text copy; only a real rectangle is a grid.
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
          // A held run took focus out of the editor, so the editor never hears the
          // key. Put the caret back and run the history command directly.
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
          // A held run has taken focus out of the editor, and a paste goes to the
          // focused element. Putting the caret in the run's first cell, with focus,
          // before the key's own paste runs is what lets it land there.
          const rect = selRect(sel, table)
          const single = sel.kind === 'cells' && isSingleCell(rect)
          if (!single || !frame.closest('.ProseMirror')?.contains(document.activeElement)) {
            focusCell(rect.r0, rect.c0, { edge: 'end' })
          }
          return
        }
      }

      if (event.key === 'Escape') {
        // Escape steps out one level at a time: text, then cells, then the block,
        // which is the editor's Escape and not ours.
        if (!sel) return
        event.stopPropagation()
        setSel(null)
        return
      }

      // A range of cells is a selection the caret is not in, so the key that
      // would delete a character empties the range instead. A single cell is left
      // to ProseMirror: there the caret is the selection.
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
          // Tab off the last cell grows the table, which is how a table gets
          // typed rather than built.
          replaceTable(insertRows(table, rowCount, 1), { caret: { row, col: 0 } })
          setSel({ kind: 'cells', rect: { r0: row, c0: 0, r1: row, c1: 0 } })
          return
        }
        goTo(row, col)
        return
      }

      const arrow = ARROWS[event.key]
      if (arrow) {
        // Only from the ends of the cell's own text, so the cell is walked before
        // the grid is. The two axes ask different things because they *are*
        // different questions: up and down ask the layout (endOfTextblock), since a
        // wrapped or multi-line cell has lines the document knows nothing about;
        // left and right ask the document, which is exact, where the DOM would
        // answer about the text node the caret is in and jump a column out of the
        // middle of a sentence with a bold word in it.
        const leaving =
          arrow.col === 0
            ? atTextEdge(arrow.row < 0 ? 'up' : 'down')
            : arrow.back
              ? here.atStart
              : here.atEnd
        const held = sel?.kind === 'cells' ? normalizeRect(sel.rect) : null
        const ranged = held !== null && !isSingleCell(held)

        if (event.shiftKey) {
          // Within a cell Shift extends a text selection, which is ProseMirror's to
          // grow. From the edge of its text it extends a range of cells instead, and
          // once there is a range every press grows it.
          // Word and line selection stay native.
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
        // A plain arrow ends a range of cells, back to the cell the caret is in.
        if (ranged) setSel({ kind: 'cells', rect: { r0: here.row, c0: here.col, r1: here.row, c1: here.col } })
        if (!leaving) return

        let row = here.row + arrow.row
        let col = here.col + arrow.col
        // Sideways off one end continues on the next row along, which is where the
        // caret was going anyway. Taking the key is only so the outline goes too:
        // left it to ProseMirror, the caret moved and the black cell stayed put,
        // which is the one thing the outline exists not to do.
        if (col < 0) {
          col = colCount - 1
          row -= 1
        } else if (col >= colCount) {
          col = 0
          row += 1
        }
        // Off the grid entirely: the caret is leaving the table, and getting out
        // is ProseMirror's business.
        if (row < 0 || row >= rowCount) return
        event.preventDefault()
        event.stopPropagation()
        // Arriving from the right lands on the right, so the next press walks the
        // text of the cell just entered rather than leaving it again.
        goTo(row, col, arrow.back && arrow.col !== 0 ? 'end' : 'start')
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [frame, scroll, editable, sel, setSel, latest, apply, replaceTable, focusCell, runHistory, caretCell, atTextEdge])
}
