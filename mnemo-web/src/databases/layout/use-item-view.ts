/** The state and key handling shared by the board and the list. */

import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type RefObject } from "react"

import { isMac } from "@/keybinds/chord"
import { isComposingKey } from "@/lib/composing"
import { openExternally } from "@/lib/external"

import type { Property } from "../model/schema"
import { CellEditingContext } from "../table/cell-editing"
import { editKindOf } from "../table/cell-keys"
import { isPrimary } from "../table/history-keys"
import type { RowOps } from "../table/row-menu"
import { extendRange, toggleId } from "../table/row-select"
import { reduceItemKey, type ItemEffect, type ItemKeyInput } from "./item-keys"
import { editableProperties } from "./item-values"
import { useKeyMenu } from "./use-key-menu"

export interface ItemViewOptions {
  containerRef: RefObject<HTMLElement | null>
  /**
   * One list of items per column. A list view has one column.
   * An item is a row id unless a view shows a row in several groups. Then `rowIdOf` maps it back.
   */
  columns: readonly (readonly string[])[]
  /** Must be stable. It must also work for an item that is no longer in the view. */
  rowIdOf?: (item: string) => string
  topOf: (item: string) => number
  editable: boolean
  ops: RowOps | null
  selection: ReadonlySet<string>
  onSelectionChange: (next: ReadonlySet<string>) => void
  onOpenRow: (rowId: string) => void
  onSetTitle: (rowId: string, title: string) => void
  /** The row open in the side peek. It is the active item while open. */
  peeked: string | null
  titleOf: (rowId: string) => string | undefined
  /** Must also work for an item that is not mounted. */
  reveal: (item: string) => void
  /** A newly added row. Its title starts editing once it is shown. */
  pendingEdit: string | null
  onEditStarted: () => void
  /** Called for the menu key and Shift+F10. */
  onMenu: (item: string) => void
  allProperties: readonly Property[]
}

export interface ItemView {
  active: string | null
  renaming: string | null
  editing: { item: string; rowId: string; propertyId: string } | null
  /** Empty in a read-only view. */
  editingProperties: readonly Property[]
  startRename: (item: string) => void
  /** Writes the title only if it changed. `refocus` moves focus back to the view. */
  finishRename: (title: string, refocus: boolean) => void
  /** Checkboxes have no editor and are toggled instead. */
  editProperty: (item: string, propertyId: string) => void
  finishEdit: (refocus: boolean) => void
  /** Ctrl or Cmd click selects. Shift click selects a range. A plain click opens the item or the link under the pointer. */
  pressItem: (item: string, event: MouseEvent) => void
  /** Handlers for the view's root element. Keyboard focus stays on it. */
  gridProps: {
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
    onFocus: (event: FocusEvent<HTMLElement>) => void
    onPointerDown: (event: PointerEvent<HTMLElement>) => void
  }
  /** Moves focus back to the view after a keyboard-opened row menu closes. Skipped if the chosen item moved focus. */
  onMenuClosed: (event: Event) => void
}

function keyInputOf(event: KeyboardEvent): ItemKeyInput {
  return {
    key: event.key,
    shift: event.shiftKey,
    primary: isPrimary(event),
    other: event.altKey || (isMac ? event.ctrlKey : event.metaKey),
  }
}

const sameId = (item: string) => item

export function useItemView(options: ItemViewOptions): ItemView {
  const cellEditing = useContext(CellEditingContext)
  // The cell writes change with every row. Reading them only on edit lets cards and rows skip redrawing.
  const live = useRef({ ...options, cellEditing })
  live.current = { ...options, cellEditing }
  const [active, setActiveState] = useState<string | null>(null)
  const activeRef = useRef<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ item: string; propertyId: string } | null>(null)
  const anchor = useRef<string | null>(null)
  // The item a row was opened from. It becomes active again when focus returns from the peek.
  const openedFrom = useRef<string | null>(null)

  const setActive = useCallback((item: string | null) => {
    activeRef.current = item
    setActiveState(item)
  }, [])

  const { rowIdOf = sameId } = options
  const itemOf = useCallback((rowId: string) => live.current.columns.flat().find((item) => rowIdOf(item) === rowId), [rowIdOf])
  /** A changed value can move a row to another group. This finds the row's item there. */
  const shownItem = useCallback(
    (item: string | null): string | null => {
      if (item === null || live.current.columns.some((column) => column.includes(item))) return item
      return itemOf(rowIdOf(item)) ?? null
    },
    [itemOf, rowIdOf],
  )

  const focusView = useCallback(() => live.current.containerRef.current?.focus({ preventScroll: true }), [])
  // Marks focus set by a click. `:focus-visible` can still match it after an earlier script focus.
  const pressed = useRef(false)
  const focusFromPress = useCallback(() => {
    const container = live.current.containerRef.current
    if (!container || document.activeElement === container) return
    pressed.current = true
    container.focus({ preventScroll: true })
    pressed.current = false
  }, [])

  const ticksTo = useCallback(
    (from: string | null, item: string): ReadonlySet<string> => {
      const { selection, columns } = live.current
      const start = shownItem(from)
      if (start === null) return toggleId(selection, rowIdOf(item))
      return new Set([...selection, ...[...extendRange(new Set(), columns.flat(), start, item)].map(rowIdOf)])
    },
    [shownItem, rowIdOf],
  )

  // The title when the rename began. An untouched field must not overwrite a rename made elsewhere.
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

  useEffect(() => {
    const pending = options.pendingEdit === null ? undefined : itemOf(options.pendingEdit)
    if (pending === undefined) return
    live.current.reveal(pending)
    startRename(pending)
    live.current.onEditStarted()
  }, [options.pendingEdit, options.columns, startRename, itemOf])

  // Clear the active item when it leaves the view.
  useEffect(() => {
    if (activeRef.current !== null && shownItem(activeRef.current) === null) setActive(null)
  }, [options.columns, setActive, shownItem])

  // Stepping through rows in the peek also moves the active item.
  useEffect(() => {
    const { peeked } = live.current
    if (peeked === null || live.current.titleOf(peeked) === undefined) return
    // A board row with no loaded card can be active. Making it active loads the card.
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
          // Move the active item to the next one that stays, or else the previous one.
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
    // Ignore keys typed in a title field, a button or a menu.
    if (event.target !== event.currentTarget || event.defaultPrevented) return
    if (isComposingKey(event)) return
    const { columns, topOf, editable, selection, ops, onMenu, reveal } = live.current
    // The row controls are not in the tab order. These keys open the active row's menu instead.
    const current = shownItem(activeRef.current)
    if (ops && current !== null && (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))) {
      event.preventDefault()
      event.stopPropagation()
      menuOpened()
      // The row may be scrolled out of view and not drawn. The menu needs it.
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

  // Stable so the items can skip redrawing.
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
    // Clear the note editor's selection. Otherwise text typed here goes into the editor.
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
    // A click anywhere in the view moves keyboard focus to it, as in a table's grid.
    if (event.target instanceof Element && !event.target.closest("input, [role='menu']")) focusFromPress()
  }

  // Keep an open editor while its row is in the view, even past the cards a column has loaded.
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
