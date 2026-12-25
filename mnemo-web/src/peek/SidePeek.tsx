import "./side-peek.css"

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react"

import { getSnapshot, redo, undo } from "@/databases/history"
import { useRowSteps } from "@/databases/row/row-order"
import { historyKey } from "@/databases/table/history-keys"
import { useT } from "@/i18n/useT"
import { isMac } from "@/keybinds/chord"
import { startEdgeResize, widthFromArrowKey } from "@/lib/edge-resize"
import { holdFocusReturn, isInMenu } from "@/lib/return-focus"
import { cn } from "@/lib/utils"
import { Z_LAYERS } from "@/lib/z-layers"

import { PEEK_BAR_INSET, PEEK_CARD_GAP } from "./bar-inset"
import { FoldTab } from "./FoldTab"
import { PeekBody } from "./PeekBody"
import { PeekHeader } from "./PeekHeader"
import { escapeContextOf, escapeShouldClosePeek, isEditableElement } from "./escape"
import { overlayWidth } from "./overlay-geometry"
import {
  dockedTooNarrow,
  PEEK_DEFAULT_WIDTH,
  PEEK_MAX_WIDTH,
  PEEK_MIN_WIDTH,
  setPeekFlush,
  usePeekStore,
} from "./store"
import { usePeekSubject } from "./usePeekSubject"

export function SidePeek({ barInset = 0 }: { barInset?: number }) {
  const t = useT()
  const item = usePeekStore((s) => s.item)
  const nonce = usePeekStore((s) => s.nonce)
  const width = usePeekStore((s) => s.width)
  const storedPlacement = usePeekStore((s) => s.placement)
  const collapsed = usePeekStore((s) => s.collapsed)

  const subject = usePeekSubject(item)
  const steps = useRowSteps(item)
  const panel = useRef<HTMLElement | null>(null)
  const endDrag = useRef<(() => void) | null>(null)
  const returnFocus = useRef<(() => void) | null>(null)
  const holdsFocus = useRef(false)
  const lastTop = useRef(0)
  const [dragging, setDragging] = useState(false)
  const dragNarrow = useRef<boolean | null>(null)

  const open = item !== null
  const [row, setRow] = useState(0)
  // A window too narrow for a page column floats a stored dock.
  const tooNarrow = dragNarrow.current ?? dockedTooNarrow(row, width)
  const docked = storedPlacement === "docked" && !tooNarrow
  const forcedFloat = storedPlacement === "docked" && tooNarrow
  const placement = docked ? "docked" : "overlay"

  useEffect(() => () => endDrag.current?.(), [])

  const wasCollapsed = useRef(collapsed)
  useEffect(() => {
    if (wasCollapsed.current === collapsed) return
    wasCollapsed.current = collapsed
    if (!open) return
    const node = panel.current
    const target = collapsed ? node?.parentElement?.querySelector<HTMLElement>("[data-peek-fold]") : node
    target?.focus()
  }, [collapsed, open])

  useEffect(() => {
    if (!open) return
    const node = panel.current
    returnFocus.current = holdFocusReturn(node)
    node?.focus({ preventScroll: true })
    holdsFocus.current = true
    const onFocusIn = (event: FocusEvent) => {
      if (isInMenu(event.target)) return
      holdsFocus.current = Boolean(node?.contains(document.activeElement))
    }
    document.addEventListener("focusin", onFocusIn)

    return () => {
      document.removeEventListener("focusin", onFocusIn)
      const giveBack = returnFocus.current
      const held = holdsFocus.current
      returnFocus.current = null
      holdsFocus.current = false
      if (held) giveBack?.()
    }
  }, [open])

  // A field saves its typed text on blur. Removing the field does not blur it.
  useEffect(() => {
    setPeekFlush(() => {
      const active = document.activeElement
      if (active instanceof HTMLElement && active !== panel.current && panel.current?.contains(active) && isEditableElement(active)) active.blur()
    })
    return () => setPeekFlush(null)
  }, [])

  // A swap remounts the body so a focused panel takes focus back for Alt+Left.
  useEffect(() => {
    if (holdsFocus.current && document.activeElement === document.body) panel.current?.focus()
  }, [nonce])

  // Another row opened from a view takes focus as the first one did.
  useEffect(() => {
    const { item: shown } = usePeekStore.getState()
    const active = document.activeElement
    if (shown?.kind !== "note" || !shown.row || shown.stepped || panel.current?.contains(active)) return
    if (active instanceof HTMLElement && active !== document.body) returnFocus.current = holdFocusReturn(panel.current)
    panel.current?.focus({ preventScroll: true })
  }, [nonce])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      const node = panel.current
      const inside = Boolean(
        node && (node.contains(event.target as Node | null) || node.contains(document.activeElement)),
      )
      if (!escapeShouldClosePeek(escapeContextOf(event, !usePeekStore.getState().collapsed && (!docked || inside)))) return
      event.preventDefault()
      usePeekStore.getState().closePeek()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [open, docked])

  useEffect(() => {
    if (open && !subject.loading) usePeekStore.getState().setTitle(subject.title)
  }, [open, subject.title, subject.loading])

  useLayoutEffect(() => {
    const parent = panel.current?.parentElement
    if (!parent || !open) return
    setRow(parent.getBoundingClientRect().width)
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry !== undefined) setRow(entry.contentRect.width)
    })
    observer.observe(parent)
    return () => observer.disconnect()
  }, [open])

  const expanded = docked ? width : overlayWidth(row === 0 ? 0 : row - 2 * PEEK_CARD_GAP, width)
  const inset = open && !docked && !collapsed ? expanded + 2 * PEEK_CARD_GAP : 0

  useLayoutEffect(() => {
    const parent = panel.current?.parentElement
    if (!parent) return
    parent.style.setProperty(PEEK_BAR_INSET, `${inset}px`)
    return () => {
      parent.style.removeProperty(PEEK_BAR_INSET)
    }
  }, [inset, open])

  // A folded document has display none and loses its scroll offset. The offset is restored here.
  useLayoutEffect(() => {
    if (collapsed || !open) return
    const scroller = panel.current?.querySelector<HTMLElement>("[data-peek-scroll]")
    if (scroller) scroller.scrollTop = lastTop.current
  }, [collapsed, open])

  if (!item) return null

  const startResize = (event: React.PointerEvent) => {
    event.preventDefault()
    const box = panel.current?.getBoundingClientRect()
    if (!box) return
    dragNarrow.current = tooNarrow
    setDragging(true)
    const end = () => {
      dragNarrow.current = null
      setDragging(false)
      window.removeEventListener("pointerup", end)
      window.removeEventListener("pointercancel", end)
      endDrag.current?.()
    }
    window.addEventListener("pointerup", end)
    window.addEventListener("pointercancel", end)
    endDrag.current = startEdgeResize({
      pointerId: event.pointerId,
      anchor: box.right,
      growth: "left",
      onWidth: (px) => usePeekStore.getState().setWidth(px),
    })
  }

  const onSeparatorKeyDown = (event: React.KeyboardEvent) => {
    const next = widthFromArrowKey(event.key, width, "left")
    if (next === null) return
    usePeekStore.getState().setWidth(next)
    event.preventDefault()
  }

  const style: CSSProperties = {
    width: expanded,
    ...(docked ? {} : { zIndex: Z_LAYERS.peek, ["--peek-card-gap" as string]: `${PEEK_CARD_GAP}px` }),
  }
  const show = () => usePeekStore.getState().toggleCollapsed()

  return (
    <>
      <aside
        ref={panel}
        role="complementary"
        aria-label={t("App", "PeekLabel")}
        data-peek={placement}
        tabIndex={-1}
        style={style}
        onKeyDownCapture={(event) => {
          // Handled in the capture phase because the page's editor starts a new line with the same keys.
          if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return
          if (!subject.openFull || event.key !== "Enter" || event.altKey || event.shiftKey || !(isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)) return
          event.preventDefault()
          event.stopPropagation()
          subject.openFull()
        }}
        onKeyDown={(event) => {
          // Keys from a menu or panel opened here bubble through this handler and are left to them.
          if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return
          // The page's editor has handled it.
          if (event.defaultPrevented) return
          const typing = isEditableElement(event.target instanceof Element ? event.target : null)
          const direction = subject.databaseId ? historyKey(event) : null
          if (subject.databaseId && direction !== null) {
            event.preventDefault()
            event.stopPropagation()
            const { canUndo, canRedo } = getSnapshot(subject.databaseId)
            if (direction === "undo" && canUndo) void undo(subject.databaseId)
            if (direction === "redo" && canRedo) void redo(subject.databaseId)
            return
          }
          if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
          if (steps && (event.code === "KeyK" || event.code === "KeyJ")) {
            // Option types a character on a Mac.
            if (isMac && typing) return
            event.preventDefault()
            event.stopPropagation()
            const to = event.code === "KeyK" ? steps.previous : steps.next
            if (to !== null) usePeekStore.getState().stepPeek(to)
            return
          }
          if (event.key !== "ArrowLeft" || typing) return
          if (usePeekStore.getState().back.length === 0) return
          event.preventDefault()
          event.stopPropagation()
          usePeekStore.getState().goBack()
        }}
        onScrollCapture={(event) => {
          const target = event.target
          if (!collapsed && target instanceof HTMLElement && target.hasAttribute("data-peek-scroll")) {
            lastTop.current = target.scrollTop
          }
        }}
        className={cn(
          "flex flex-col outline-none",
          docked ? "relative shrink-0 border-l border-line-soft bg-canvas" : "peek-floating",
          collapsed && "hidden",
        )}
      >
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t("App", "PeekResize")}
          aria-valuenow={expanded}
          aria-valuemin={PEEK_MIN_WIDTH}
          aria-valuemax={PEEK_MAX_WIDTH}
          tabIndex={0}
          onPointerDown={startResize}
          onDoubleClick={() => usePeekStore.getState().setWidth(PEEK_DEFAULT_WIDTH)}
          onKeyDown={onSeparatorKeyDown}
          className={cn(
            "group absolute top-0 -left-[3px] z-10 h-full w-[7px] cursor-col-resize outline-none",
            collapsed && "hidden",
          )}
        >
          <span
            className={cn(
              "absolute inset-y-0 left-[2px] w-[2px] bg-accent opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100",
              dragging && "opacity-100",
            )}
          />
        </div>

        <div className={cn("flex min-h-0 flex-1 flex-col overflow-hidden rounded-[inherit]", collapsed && "hidden")}>
          <PeekHeader title={subject.title} loading={subject.loading} emoji={subject.emoji} kind={item.kind} database={subject.isDatabase} onOpenFull={subject.openFull} steps={steps} docked={docked} forcedFloat={forcedFloat} />
          <PeekBody head={subject.head} databaseId={subject.databaseId} key={`${item.kind}:${item.id}:${nonce}`} item={item} refresh={nonce} />
        </div>
      </aside>
      {collapsed ? <FoldTab title={subject.title} emoji={subject.emoji} kind={item.kind} database={subject.isDatabase} barInset={barInset} onShow={show} /> : null}
    </>
  )
}
