import { useEffect, type Dispatch, type SetStateAction } from 'react'

import { readClipMeta } from '../../clipboard/read-clipboard'
import { isMultiCell, parseClipboardGrid } from '../../clipboard/table-grid'
import { isSingleCell, normalizeRect } from './model'
import type { Sel, TableCaret } from './table-selection'

interface TablePasteOptions {
  frame: HTMLElement
  editable: boolean
  setSel: Dispatch<SetStateAction<Sel | null>>
  caretCell: () => TableCaret | null
}

export function useTablePaste({ frame, editable, setSel, caretCell }: TablePasteOptions): void {
  useEffect(() => {
    if (!editable) return
    const onPaste = (event: ClipboardEvent): void => {
      const data = event.clipboardData
      const target = event.target
      if (!data || !(target instanceof Node) || !(target.contains(frame) || frame.contains(target))) return
      const here = caretCell()
      if (!here) return
      const parsed = readClipMeta(data) ? null : parseClipboardGrid(data)
      if (!parsed || !isMultiCell(parsed.grid)) {
        setSel((prev) =>
          prev && !(prev.kind === 'cells' && isSingleCell(normalizeRect(prev.rect)))
            ? { kind: 'cells', rect: { r0: here.row, c0: here.col, r1: here.row, c1: here.col } }
            : prev,
        )
        return
      }
      const width = parsed.grid.reduce((widest, row) => Math.max(widest, row.length), 0)
      setSel({
        kind: 'cells',
        rect: { r0: here.row, c0: here.col, r1: here.row + parsed.grid.length - 1, c1: here.col + width - 1 },
      })
    }
    document.addEventListener('paste', onPaste, true)
    return () => document.removeEventListener('paste', onPaste, true)
  }, [frame, editable, setSel, caretCell])
}
