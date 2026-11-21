import "./side-peek.css"

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react"

import { useT } from "@/i18n/useT"
import { startEdgeResize, widthFromArrowKey } from "@/lib/edge-resize"
import { cn } from "@/lib/utils"
import { Z_LAYERS } from "@/lib/z-layers"

import { PEEK_BAR_INSET, PEEK_CARD_GAP } from "./bar-inset"
import { FoldStrip, FoldTab } from "./FoldLook"
import { FOLD_STRIP_WIDTH, useFoldLook } from "./fold-look"
import { PeekBody } from "./PeekBody"
import { PeekHeader } from "./PeekHeader"
import { escapeContextOf, escapeShouldClosePeek } from "./escape"
import { overlayWidth } from "./overlay-geometry"
import { escapeClosesPeek, PEEK_DEFAULT_WIDTH, PEEK_MAX_WIDTH, PEEK_MIN_WIDTH, usePeekStore } from "./store"
import { usePeekSubject } from "./usePeekSubject"

/** The side peek: one item, read only, floating over the page or docked beside it. */
export function SidePeek({ barInset = 0 }: { barInset?: number }) {
  const t = useT()
  const item = usePeekStore((s) => s.item)
  const nonce = usePeekStore((s) => s.nonce)
  const width = usePeekStore((s) => s.width)
  const placement = usePeekStore((s) => s.placement)
  const collapsed = usePeekStore((s) => s.collapsed)
  const look = useFoldLook()

  const subject = usePeekSubject(item)
  const panel = useRef<HTMLElement | null>(null)
  const endDrag = useRef<(() => void) | null>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const holdsFocus = useRef(false)
  const lastTop = useRef(0)
  const [row, setRow] = useState(0)
  const [dragging, setDragging] = useState(false)

  const open = item !== null
  const docked = placement === "docked"
  const asTab = collapsed && look === "tab"
  const asStrip = collapsed && look === "strip"

  useEffect(() => () => endDrag.current?.(), [])

  // Folding hands focus to the tab or strip and showing hands it back to the panel.
  const wasCollapsed = useRef(collapsed)
  useEffect(() => {
    if (wasCollapsed.current === collapsed) return
    wasCollapsed.current = collapsed
    if (!open) return
    const node = panel.current
    const target = collapsed ? node?.parentElement?.querySelector<HTMLElement>("[data-peek-fold]") : node
    target?.focus()
  }, [collapsed, open])

  // Focus moves in on open and back out on close, but only if the panel still holds it.
  useEffect(() => {
    if (!open) return
    const node = panel.current
    const active = document.activeElement
    returnFocus.current = active instanceof HTMLElement ? active : null
    node?.focus()
    holdsFocus.current = true
    const onFocusIn = () => {
      holdsFocus.current = Boolean(node?.contains(document.activeElement))
    }
    document.addEventListener("focusin", onFocusIn)

    return () => {
      document.removeEventListener("focusin", onFocusIn)
      const target = returnFocus.current
      const held = holdsFocus.current
      returnFocus.current = null
      holdsFocus.current = false
      if (held && target?.isConnected) target.focus()
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      const node = panel.current
      const inside = Boolean(
        node && (node.contains(event.target as Node | null) || node.contains(document.activeElement)),
      )
      if (!escapeShouldClosePeek(escapeContextOf(event, escapeClosesPeek(inside)))) return
      event.preventDefault()
      usePeekStore.getState().closePeek()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [open])

  // A floating peek leaves a strip of page or takes the whole row, which CSS cannot say.
  useLayoutEffect(() => {
    const parent = panel.current?.parentElement
    if (!parent || !open || docked) return
    setRow(parent.getBoundingClientRect().width)
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry !== undefined) setRow(entry.contentRect.width)
    })
    observer.observe(parent)
    return () => observer.disconnect()
  }, [open, docked])

  const expanded = docked ? width : overlayWidth(row === 0 ? 0 : row - 2 * PEEK_CARD_GAP, width)
  const shown = asStrip ? FOLD_STRIP_WIDTH : expanded
  const inset = open && !docked && !asTab ? shown + 2 * PEEK_CARD_GAP : 0

  useLayoutEffect(() => {
    const parent = panel.current?.parentElement
    if (!parent) return
    parent.style.setProperty(PEEK_BAR_INSET, `${inset}px`)
    return () => {
      parent.style.removeProperty(PEEK_BAR_INSET)
    }
  }, [inset, open])

  // The folded document is display none, so the scroll offset is put back by hand on show.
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
    setDragging(true)
    const end = () => {
      setDragging(false)
      window.removeEventListener("pointerup", end)
      window.removeEventListener("pointercancel", end)
      endDrag.current?.()
    }
    window.addEventListener("pointerup", end)
    window.addEventListener("pointercancel", end)
    endDrag.current = startEdgeResize({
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
    width: shown,
    ...(docked ? {} : { zIndex: Z_LAYERS.peek, ["--peek-card-gap" as string]: `${PEEK_CARD_GAP}px` }),
  }
  const show = () => usePeekStore.getState().toggleCollapsed()
  const foldSubject = { title: subject.title, emoji: subject.emoji, kind: item.kind } as const

  return (
    <>
      <aside
        ref={panel}
        role="complementary"
        aria-label={t("App", "PeekLabel")}
        data-peek={placement}
        tabIndex={-1}
        style={style}
        onScrollCapture={(event) => {
          const target = event.target
          if (!collapsed && target instanceof HTMLElement && target.hasAttribute("data-peek-scroll")) {
            lastTop.current = target.scrollTop
          }
        }}
        className={cn(
          "flex flex-col outline-none",
          docked ? "relative shrink-0 border-l border-line-soft bg-canvas" : "peek-floating",
          asStrip && "overflow-hidden bg-frame",
          asTab && "hidden",
        )}
      >
        {asStrip ? (
          <FoldStrip subject={foldSubject} onShow={show} onClose={() => usePeekStore.getState().closePeek()} />
        ) : null}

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
          <PeekHeader onOpenFull={subject.openFull} />
          <PeekBody head={subject.head} key={`${item.kind}:${"id" in item ? item.id : ""}:${nonce}`} item={item} refresh={nonce} />
        </div>
      </aside>
      {asTab ? <FoldTab subject={foldSubject} barInset={barInset} onShow={show} /> : null}
    </>
  )
}
