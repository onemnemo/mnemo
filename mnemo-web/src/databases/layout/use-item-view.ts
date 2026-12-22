/**
 * What a board and a list share: the active item, the keys over it, ticks from clicks and keys, a title
 * being renamed and one value being edited. The view draws the items; this decides what happens to them.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type RefObject } from "react"

import { isMac } from "@/keybinds/chord"
import { isComposingKey } from "@/lib/composing"

import type { RowOps } from "../table/row-menu"
import { extendRange, toggleId } from "../table/row-select"
import { reduceItemKey, type ItemEffect, type ItemKeyInput } from "./item-keys"
import { useKeyMenu } from "./use-key-menu"

export interface ItemViewOptions {
  containerRef: RefObject<HTMLElement | null>
  /** Row ids of each column in the order shown; a list has one column. */
  columns: readonly (readonly string[])[]
  topOf: (rowId: string) => number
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
  reveal: (rowId: string) => void
  /** A row made a moment ago whose title starts editing once it shows. */
  pendingEdit: string | null
  onEditStarted: () => void
  /** Opens a row's menu, for the menu key and Shift+F10. */
  onMenu: (rowId: string) => void
}

export interface ItemView {
  active: string | null
  renaming: string | null
  /** The row and property whose editor is open. */
  editing: { rowId: string; propertyId: string } | null
  startRename: (rowId: string) => void
  /** Ends the rename, writing the title when it changed. `refocus` hands the keys back to the view. */
  finishRename: (title: string, refocus: boolean) => void
  startEdit: (rowId: string, propertyId: string) => void
  finishEdit: (refocus: boolean) => void
  /** A press on an item: Primary ticks it, Shift ticks up to it, a plain one opens it. */
  pressItem: (rowId: string, event: MouseEvent) => void
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
  onFocus: (event: FocusEvent<HTMLElement>) => void
  /** Hands the keys back to the view after a row menu they opened, unless the chosen item took the focus. */
  onMenuClosed: (event: Event) => void
  focusView: () => void
  /** Takes the keys for a press in the view, without making an item active. */
  focusFromPress: () => void
}

function keyInputOf(event: KeyboardEvent): ItemKeyInput {
  return {
    key: event.key,
    shift: event.shiftKey,
    primary: isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey,
    other: event.altKey || (isMac ? event.ctrlKey : event.metaKey),
  }
}

export function useItemView(options: ItemViewOptions): ItemView {
  const live = useRef(options)
  live.current = options
  const [active, setActiveState] = useState<string | null>(null)
  const activeRef = useRef<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ rowId: string; propertyId: string } | null>(null)
  const anchor = useRef<string | null>(null)
  // The item a row was opened from, active again when focus comes back from the peek.
  const openedFrom = useRef<string | null>(null)

  const setActive = useCallback((rowId: string | null) => {
    activeRef.current = rowId
    setActiveState(rowId)
  }, [])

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

  const order = () => live.current.columns.flat()

  // The title as the rename began, so a field left untouched never writes over a rename from elsewhere.
  const renamedFrom = useRef("")
  const startRename = useCallback(
    (rowId: string) => {
      if (!live.current.editable) return
      renamedFrom.current = live.current.titleOf(rowId) ?? ""
      setActive(rowId)
      setEditing(null)
      setRenaming(rowId)
    },
    [setActive],
  )

  const finishRename = useCallback(
    (title: string, refocus: boolean) => {
      const rowId = renamingRef.current
      if (rowId === null) return
      renamingRef.current = null
      setRenaming(null)
      const before = live.current.titleOf(rowId)
      const next = title.trim()
      if (before !== undefined && next !== renamedFrom.current.trim() && next !== before.trim()) live.current.onSetTitle(rowId, next)
      if (refocus) focusView()
    },
    [focusView],
  )
  const renamingRef = useRef<string | null>(null)
  renamingRef.current = renaming

  const startEdit = useCallback(
    (rowId: string, propertyId: string) => {
      if (!live.current.editable) return
      setActive(rowId)
      setRenaming(null)
      setEditing({ rowId, propertyId })
    },
    [setActive],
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
    const pending = options.pendingEdit
    if (pending === null || !options.columns.some((column) => column.includes(pending))) return
    live.current.reveal(pending)
    startRename(pending)
    live.current.onEditStarted()
  }, [options.pendingEdit, options.columns, startRename])

  // An active item that left the view takes nothing with it.
  useEffect(() => {
    const current = activeRef.current
    if (current !== null && !options.columns.some((column) => column.includes(current))) setActive(null)
  }, [options.columns, setActive])

  // Stepping in the peek takes the active item along.
  useEffect(() => {
    const { peeked } = live.current
    if (peeked === null || live.current.titleOf(peeked) === undefined) return
    openedFrom.current = peeked
    if (activeRef.current !== peeked) setActive(peeked)
  }, [options.peeked, setActive])

  useLayoutEffect(() => {
    if (active !== null) live.current.reveal(active)
  }, [active])

  const runEffects = (effects: readonly ItemEffect[]) => {
    const { selection, onSelectionChange, ops, onOpenRow } = live.current
    for (const effect of effects) {
      switch (effect.kind) {
        case "open":
          openedFrom.current = effect.rowId
          onOpenRow(effect.rowId)
          break
        case "rename":
          startRename(effect.rowId)
          break
        case "tick":
          anchor.current = effect.rowId
          onSelectionChange(toggleId(selection, effect.rowId))
          break
        case "tick-range":
          onSelectionChange(extendRange(new Set([...selection, effect.from]), order(), effect.from, effect.to))
          anchor.current = effect.to
          break
        case "tick-all":
          onSelectionChange(new Set(order()))
          break
        case "clear-ticks":
          onSelectionChange(new Set())
          break
        case "trash": {
          if (!ops) break
          const ids = effect.rowId === null ? [...selection] : [effect.rowId]
          // The keys go on from the item after the ones that leave, or the one before.
          const gone = new Set(ids)
          const column = live.current.columns.find((items) => items.includes(activeRef.current ?? ""))
          if (column && activeRef.current !== null && gone.has(activeRef.current)) {
            const at = column.indexOf(activeRef.current)
            const next = column.slice(at + 1).find((id) => !gone.has(id)) ?? column.slice(0, at).reverse().find((id) => !gone.has(id)) ?? null
            setActive(next)
          }
          ops.trash(ids)
          break
        }
        case "duplicate":
          ops?.duplicate(effect.rowId)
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
    if (ops && activeRef.current !== null && (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))) {
      event.preventDefault()
      event.stopPropagation()
      menuOpened()
      // The menu hangs on the row, which may have been scrolled out of the drawn ones.
      reveal(activeRef.current)
      onMenu(activeRef.current)
      return
    }
    const result = reduceItemKey({ active: activeRef.current }, keyInputOf(event), {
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
    if (result.state.active !== activeRef.current) setActive(result.state.active)
    runEffects(result.effects)
  }

  // Stable, so the items it is passed to can skip drawing again.
  const pressItem = useCallback(
    (rowId: string, event: MouseEvent) => {
      const { selection, onSelectionChange, editable, ops, onOpenRow, columns } = live.current
      const primary = isMac ? event.metaKey : event.ctrlKey
      setActive(rowId)
      if (editable && ops && event.shiftKey) {
        onSelectionChange(extendRange(selection, columns.flat(), anchor.current ?? activeRef.current, rowId))
        anchor.current = rowId
        return
      }
      if (editable && ops && primary) {
        anchor.current = rowId
        onSelectionChange(toggleId(selection, rowId))
        return
      }
      openedFrom.current = rowId
      onOpenRow(rowId)
    },
    [setActive],
  )

  const onFocus = (event: FocusEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return
    // The note's selection leaves the editor, which would otherwise take text typed here.
    window.getSelection()?.removeAllRanges()
    const returning = openedFrom.current
    openedFrom.current = null
    if (returning !== null && live.current.columns.some((column) => column.includes(returning))) {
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

  return { active, renaming, editing, startRename, finishRename, startEdit, finishEdit, pressItem, onKeyDown, onFocus, onMenuClosed, focusView, focusFromPress }
}
