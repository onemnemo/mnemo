import { useLayoutEffect, useRef, useState } from "react"
import type { FocusEvent, KeyboardEvent, ReactNode } from "react"

import { createTabStopStore, TabStopContext } from "./tab-stop"
import { treeKeyAction, type NavItem } from "./tree-keys"

const ITEM = '[role="treeitem"][data-tree-key]'

// A click between rows must not scroll so only keyboard focus counts.
function keyboardFocused(element: EventTarget): boolean {
  try {
    return (element as HTMLElement).matches(":focus-visible")
  } catch {
    return true
  }
}

// Keys typed into a field or menu inside a row belong to that control.
export function TreeNav({
  label,
  keys,
  fallbackKey,
  onToggle,
  items,
  onFocusRow,
  onExtend,
  isDrawn,
  children,
}: {
  label: string
  keys: readonly string[]
  fallbackKey: string | null
  onToggle: (kind: string, id: string) => void
  items: readonly NavItem[]
  onFocusRow: (key: string) => void
  onExtend?: (from: string, to: string) => void
  isDrawn: (key: string) => boolean
  children: ReactNode
}) {
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const tabKey = activeKey !== null && keys.includes(activeKey) ? activeKey : fallbackKey
  const [store] = useState(() => createTabStopStore(tabKey))
  useLayoutEffect(() => store.set(tabKey), [store, tabKey])

  const treeRef = useRef<HTMLDivElement>(null)
  const focusedKey = useRef<string | null>(null)
  const rescuing = useRef(false)

  // A removed focused row would drop focus to the page. Focus moves to the tree instead.
  useLayoutEffect(() => {
    const tree = treeRef.current
    const key = focusedKey.current
    if (!tree) return
    if (tabKey !== null && isDrawn(tabKey) && document.activeElement === tree) {
      Array.from(tree.querySelectorAll<HTMLElement>(ITEM))
        .find((element) => element.dataset.treeKey === tabKey)
        ?.focus({ preventScroll: true })
      return
    }
    if (key === null || isDrawn(key)) return
    const active = document.activeElement
    if (active && active !== document.body) return
    rescuing.current = true
    tree.focus({ preventScroll: true })
    rescuing.current = false
  })

  const onFocus = (event: FocusEvent<HTMLDivElement>) => {
    const key = (event.target as HTMLElement).dataset?.treeKey
    if ((event.target as HTMLElement).getAttribute("role") === "treeitem" && key) {
      focusedKey.current = key
      setActiveKey(key)
    } else if (event.target === event.currentTarget) {
      focusedKey.current = null
      if (tabKey !== null && !rescuing.current && keyboardFocused(event.target)) onFocusRow(tabKey)
    }
  }

  // Unmounting rows fire no blur. A blur seen here is real.
  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    const target = event.target
    queueMicrotask(() => {
      if (target.isConnected && focusedKey.current === (target as HTMLElement).dataset?.treeKey) focusedKey.current = null
    })
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const fromTree = target === event.currentTarget
    if (fromTree ? tabKey === null : target.getAttribute("role") !== "treeitem") return
    const from = fromTree ? tabKey : (target.dataset.treeKey ?? "")
    const action = treeKeyAction(items, from ?? "", event.key)
    if (!action || (fromTree && action.type !== "focus")) return
    event.preventDefault()
    if (action.type === "focus") {
      onFocusRow(action.key)
      if (event.shiftKey && from) onExtend?.(from, action.key)
    } else {
      onToggle(target.dataset.rowKind ?? "", target.dataset.rowId ?? "")
    }
  }

  return (
    <TabStopContext.Provider value={store}>
      <div
        role="tree"
        aria-label={label}
        aria-multiselectable={onExtend ? true : undefined}
        tabIndex={tabKey !== null && !isDrawn(tabKey) ? 0 : undefined}
        ref={treeRef}
        className="outline-none"
        onFocus={onFocus}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
    </TabStopContext.Provider>
  )
}
