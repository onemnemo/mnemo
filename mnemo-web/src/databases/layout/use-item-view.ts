/**
 * What a board and a list share: the active item, the keys over it, ticks from clicks and keys, a title
 * being renamed and one value being edited. The view draws the items; this decides what happens to them.
 */

import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type RefObject } from "react"

import { isMac } from "@/keybinds/chord"
import { isComposingKey } from "@/lib/composing"
import { openExternally } from "@/lib/external"

import type { Property } from "../model/schema"
import { CellEditingContext } from "../table/cell-editing"
import { editKindOf } from "../table/cell-keys"
import type { RowOps } from "../table/row-menu"
import { extendRange, toggleId } from "../table/row-select"
import { reduceItemKey, type ItemEffect, type ItemKeyInput } from "./item-keys"
import { editableProperties } from "./item-values"
import { useKeyMenu } from "./use-key-menu"

export interface ItemViewOptions {
  containerRef: RefObject<HTMLElement | null>
  /**
   * The items of each column in the order shown; a list has one column. An item is a row id where every row shows
   * once. A view that shows a row in several groups names each place apart and gives `rowIdOf`.
   */
  columns: readonly (readonly string[])[]
  /** Must be stable, and also answer for an item that has left the view. */
  rowIdOf?: (item: string) => string
  topOf: (item: string) => number
  editable: boolean
  ops: RowOps | null
  selection: ReadonlySet<string>
  onSelectionChange: (next: ReadonlySet<string>) => void
  onOpenRow: (rowId: string) => void
  onSetTitle: (rowId: string, title: string) => void
  /** The row open in the side peek, which is the active one while it shows. */
  peeked: string | null
  titleOf: (rowId: string) => string | undefined
  /** Brings an item into view, mounted or not. */
  reveal: (item: string) => void
  /** A row made a moment ago whose title starts editing once it shows. */
  pendingEdit: string | null
  onEditStarted: () => void
  /** Opens a row's menu, for the menu key and Shift+F10. */
  onMenu: (item: string) => void
  /** Every live property, for Edit property in an item's menu. */
  allProperties: readonly Property[]
}

export interface ItemView {
  active: string | null
  renaming: string | null
  /** The item, its row and the property whose editor is open. */
  editing: { item: string; rowId: string; propertyId: string } | null
  /** What Edit property lists: nothing in a read-only view. */
  editingProperties: readonly Property[]
  startRename: (item: string) => void
  /** Ends the rename, writing the title when it changed. `refocus` hands the keys back to the view. */
  finishRename: (title: string, refocus: boolean) => void
  /** Opens the editor of one value. A box has nothing to open, so it is ticked or unticked. */
  editProperty: (item: string, propertyId: string) => void
  finishEdit: (refocus: boolean) => void
  /** A press on an item: Primary ticks it, Shift ticks up to it, a plain one opens it or the link under the pointer. */
  pressItem: (item: string, event: MouseEvent) => void
  /** The handlers of the view's own element, which holds the keys. */
  gridProps: {
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
    onFocus: (event: FocusEvent<HTMLElement>) => void
    onPointerDown: (event: PointerEvent<HTMLElement>) => void
  }
  /** Hands the keys back to the view after a row menu they opened, unless the chosen item took the focus. */
  onMenuClosed: (event: Event) => void
}

function keyInputOf(event: KeyboardEvent): ItemKeyInput {
  return {
    key: event.key,
    shift: event.shiftKey,
    primary: isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey,
    other: event.altKey || (isMac ? event.ctrlKey : event.metaKey),
  }
}

const sameId = (item: string) => item

export function useItemView(options: ItemViewOptions): ItemView {
  const cellEditing = useContext(CellEditingContext)
  // The cell writes change with every row, so they are read when a value is edited. A card or a row skips drawing again.
  const live = useRef({ ...options, cellEditing })
  live.current = { ...options, cellEditing }
  const [active, setActiveState] = useState<string | null>(null)
  const activeRef = useRef<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ item: string; propertyId: string } | null>(null)
  const anchor = useRef<string | null>(null)
  // The item a row was opened from, active again when focus comes back from the peek.
  const openedFrom = useRef<string | null>(null)

  const setActive = useCallback((item: string | null) => {
    activeRef.current = item
    setActiveState(item)
  }, [])

  const { rowIdOf = sameId } = options
  const itemOf = useCallback((rowId: string) => live.current.columns.flat().find((item) => rowIdOf(item) === rowId), [rowIdOf])
  /** The item while it shows, or its row in another group, since a changed value moves a row. */
  const shownItem = useCallback(
    (item: string | null): string | null => {
      if (item === null || live.current.columns.some((column) => column.includes(item))) return item
      return itemOf(rowIdOf(item)) ?? null
    },
    [itemOf, rowIdOf],
  )

  const focusView = useCallback(() => live.current.containerRef.current?.focus({ preventScroll: true }), [])
  // A focus a press gave the view is not a keyboard one, whatever :focus-visible says after a script focus.
  const pressed = useRef(false)
  const focusFromPress = useCallback(() => {
    const container = live.current.containerRef.current
    if (!container || document.activeElement === container) return
    pressed.current = true
    container.focus({ preventScroll: true })
    pressed.current = false
  }, [])

  /** The selection with every row from the anchor to the item ticked, or the row alone toggled when the anchor is gone. */
  const ticksTo = useCallback(
    (from: string | null, item: string): ReadonlySet<string> => {
      const { selection, columns } = live.current
      const start = shownItem(from)
      if (start === null) return toggleId(selection, rowIdOf(item))
      return new Set([...selection, ...[...extendRange(new Set(), columns.flat(), start, item)].map(rowIdOf)])
    },
    [shownItem, rowIdOf],
  )

  // The title as the rename began, so a field left untouched never writes over a rename from elsewhere.
  const renamedFrom = useRef("")
  const startRename = useCallback(
    (item: string) => {
      if (!live.current.editable) return
      renamedFrom.current = live.current.titleOf(rowIdOf(item)) ?? ""
      setActive(item)
      setEditing(null)
      setRenaming(item)
    },
    [setActive, rowIdOf],
  )

  const finishRename = useCallback(
    (title: string, refocus: boolean) => {
      if (renamingRef.current === null) return
      const rowId = rowIdOf(renamingRef.current)
      renamingRef.current = null
      setRenaming(null)
      const before = live.current.titleOf(rowId)
      const next = title.trim()
      if (before !== undefined && next !== renamedFrom.current.trim() && next !== before.trim()) live.current.onSetTitle(rowId, next)
      if (refocus) focusView()
    },
    [focusView, rowIdOf],
  )
  const renamingRef = useRef<string | null>(null)
  renamingRef.current = renaming

  const { allProperties } = options
  const canEditValues = cellEditing !== null
  const editingProperties = useMemo(() => editableProperties(canEditValues ? allProperties : []), [canEditValues, allProperties])
  const editProperty = useCallback(
    (item: string, propertyId: string) => {
      const { cellEditing: editingCells, allProperties: known, editable } = live.current
      const property = known.find((each) => each.id === propertyId)
      if (!property || !editingCells) return
      if (editKindOf(property) === "toggle") {
        editingCells.writes.toggle(rowIdOf(item), propertyId)
        return
      }
      if (!editable) return
      setActive(item)
      setRenaming(null)
      setEditing({ item, propertyId })
    },
    [setActive, rowIdOf],
  )
  const finishEdit = useCallback(
    (refocus: boolean) => {
      setEditing(null)
      if (refocus) focusView()
    },
    [focusView],
  )

  // A row added a moment ago starts with its title open.
  useEffect(() => {
    const pending = options.pendingEdit === null ? undefined : itemOf(options.pendingEdit)
    if (pending === undefined) return
    live.current.reveal(pending)
    startRename(pending)
    live.current.onEditStarted()
  }, [options.pendingEdit, options.columns, startRename, itemOf])

  // An active item that left the view takes nothing with it.
  useEffect(() => {
    if (activeRef.current !== null && shownItem(activeRef.current) === null) setActive(null)
  }, [options.columns, setActive, shownItem])

  // Stepping in the peek takes the active item along.
  useEffect(() => {
    const { peeked } = live.current
    if (peeked === null || live.current.titleOf(peeked) === undefined) return
    // A row a board has not loaded a card for yet is active too, which brings the card in.
    if (activeRef.current === null || rowIdOf(activeRef.current) !== peeked) setActive(itemOf(peeked) ?? peeked)
    openedFrom.current = activeRef.current
  }, [options.peeked, setActive, itemOf, rowIdOf])

  useLayoutEffect(() => {
    if (active !== null) live.current.reveal(active)
  }, [active])

  const runEffects = (effects: readonly ItemEffect[]) => {
    const { selection, onSelectionChange, ops, onOpenRow } = live.current
    for (const effect of effects) {
      switch (effect.kind) {
        case "open":
          openedFrom.current = effect.item
          onOpenRow(rowIdOf(effect.item))
          break
        case "rename":
          startRename(effect.item)
          break
        case "tick":
          anchor.current = effect.item
          onSelectionChange(toggleId(selection, rowIdOf(effect.item)))
          break
        case "tick-range":
          onSelectionChange(ticksTo(effect.from, effect.to))
          anchor.current = effect.to
          break
        case "tick-all":
          onSelectionChange(new Set(live.current.columns.flat().map(rowIdOf)))
          break
        case "clear-ticks":
          onSelectionChange(new Set())
          break
        case "trash": {
          if (!ops) break
          const ids = effect.item === null ? [...selection] : [rowIdOf(effect.item)]
          // The keys go on from the item after the ones that leave, or the one before.
          const gone = new Set(ids)
          const current = shownItem(activeRef.current)
          const column = live.current.columns.find((items) => items.includes(current ?? ""))
          if (column && current !== null && gone.has(rowIdOf(current))) {
            const at = column.indexOf(current)
            const stays = (item: string) => !gone.has(rowIdOf(item))
            const next = column.slice(at + 1).find(stays) ?? column.slice(0, at).reverse().find(stays) ?? null
            setActive(next)
          }
          ops.trash(ids)
          break
        }
        case "duplicate":
          ops?.duplicate(rowIdOf(effect.item))
          break
      }
    }
  }

  const { opened: menuOpened, onMenuClosed } = useKeyMenu(focusView)

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    // Keys typed in a title field, a button or a menu stay theirs.
    if (event.target !== event.currentTarget || event.defaultPrevented) return
    if (isComposingKey(event)) return
    const { columns, topOf, editable, selection, ops, onMenu, reveal } = live.current
    // The row controls are out of the tab order, so these keys open the active row's menu.
    const current = shownItem(activeRef.current)
    if (ops && current !== null && (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))) {
      event.preventDefault()
      event.stopPropagation()
      menuOpened()
      // The menu hangs on the row, which may have been scrolled out of the drawn ones.
      reveal(current)
      onMenu(current)
      return
    }
    const result = reduceItemKey({ active: current }, keyInputOf(event), {
      columns,
      topOf,
      editable: editable && ops !== null,
      ticked: selection.size > 0,
    })
    if (!result.handled) {
      if (event.key === "Escape") live.current.containerRef.current?.blur()
      return
    }
    event.preventDefault()
    event.stopPropagation()
    if (result.state.active !== current) setActive(result.state.active)
    runEffects(result.effects)
  }

  // Stable, so the items it is passed to can skip drawing again.
  const pressItem = useCallback(
    (item: string, event: MouseEvent) => {
      const { selection, onSelectionChange, editable, ops, onOpenRow } = live.current
      const primary = isMac ? event.metaKey : event.ctrlKey
      setActive(item)
      if (editable && ops && event.shiftKey) {
        onSelectionChange(ticksTo(anchor.current ?? item, item))
        anchor.current = item
        return
      }
      if (editable && ops && primary) {
        anchor.current = item
        onSelectionChange(toggleId(selection, rowIdOf(item)))
        return
      }
      const link = event.target instanceof Element ? event.target.closest("[data-cell-link]")?.getAttribute("data-cell-link") : null
      if (link) {
        openExternally(link)
        return
      }
      openedFrom.current = item
      onOpenRow(rowIdOf(item))
    },
    [setActive, ticksTo, rowIdOf],
  )

  const onFocus = (event: FocusEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return
    // The note's selection leaves the editor, which would otherwise take text typed here.
    window.getSelection()?.removeAllRanges()
    const returning = shownItem(openedFrom.current)
    openedFrom.current = null
    if (returning !== null) {
      setActive(returning)
      return
    }
    if (activeRef.current !== null || pressed.current) return
    let keyboard = false
    try {
      keyboard = event.currentTarget.matches(":focus-visible")
    } catch {
      keyboard = false
    }
    if (!keyboard) return
    const first = live.current.columns.find((column) => column.length > 0)?.[0] ?? null
    setActive(first)
  }

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    // The keys belong to the view after a press anywhere in it, as they do to a table's grid.
    if (event.target instanceof Element && !event.target.closest("input, [role='menu']")) focusFromPress()
  }

  // An open editor stays while its row is in the view, even past the cards a column has loaded.
  const editingItem = editing && (shownItem(editing.item) ?? editing.item)
  const shownEdit = editing && editingItem ? { item: editingItem, rowId: rowIdOf(editingItem), propertyId: editing.propertyId } : null
  return {
    active: shownItem(active),
    renaming: shownItem(renaming),
    editing: shownEdit,
    editingProperties,
    startRename,
    finishRename,
    editProperty,
    finishEdit,
    pressItem,
    gridProps: { onKeyDown, onFocus, onPointerDown },
    onMenuClosed,
  }
}
