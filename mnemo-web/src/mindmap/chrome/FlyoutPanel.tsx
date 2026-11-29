import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"

import { cn } from "@/lib/utils"

import { FLYOUT_GAP, flyoutSide } from "./anchor"

export interface FlyoutPanelProps {
  children: ReactNode
  onClose: () => void
  className?: string
}

// The owning control must be relative.
export function FlyoutPanel({ children, onClose, className }: FlyoutPanelProps) {
  const panel = useRef<HTMLDivElement>(null)
  const [side, setSide] = useState<"above" | "below">("above")

  // Runs before paint so the panel never shows on the wrong side.
  useLayoutEffect(() => {
    const choose = () => {
      const node = panel.current
      const control = node?.offsetParent
      if (!node || !control) {
        return
      }
      // Pane bounds are used since a panel can sit behind the header.
      const bounds = node.closest("[data-mm-pane]")?.getBoundingClientRect()
      const rect = control.getBoundingClientRect()
      // A selection bar is drawn shrunk at low zoom so its panel scales with it.
      const scale = control instanceof HTMLElement && control.offsetHeight > 0 ? rect.height / control.offsetHeight : 1
      setSide(flyoutSide(rect, bounds ?? { top: 0, bottom: window.innerHeight }, node.offsetHeight * scale))
    }

    choose()
    // A short window can take the room away under an open panel.
    window.addEventListener("resize", choose)
    return () => window.removeEventListener("resize", choose)
  }, [])

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (panel.current?.contains(event.target as Node)) return
      onClose()
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      // Escape closes the panel and stops there. The canvas selection is kept.
      event.stopPropagation()
      onClose()
    }

    // Capture phase so these run before the canvas.
    window.addEventListener("pointerdown", onPointerDown, true)
    window.addEventListener("keydown", onKeyDown, true)
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true)
      window.removeEventListener("keydown", onKeyDown, true)
    }
  }, [onClose])

  return (
    <div
      ref={panel}
      className={cn(
        "pointer-events-auto absolute left-1/2 z-50 -translate-x-1/2 rounded-2xl bg-surface-float p-2 shadow-float animate-pop-in",
        className,
      )}
      style={
        side === "above"
          ? { bottom: `calc(100% + ${FLYOUT_GAP}px)` }
          : { top: `calc(100% + ${FLYOUT_GAP}px)` }
      }
      onPointerDown={(event) => event.stopPropagation()}
    >
      {children}
    </div>
  )
}
