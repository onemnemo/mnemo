import { useEffect, useRef, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { Z_LAYERS } from "@/lib/z-layers"
import { type Toast, type ToastType, useToastStore } from "@/stores/toast"

const GLYPH: Record<ToastType, { icon: string; className: string; spin?: boolean }> = {
  info: { icon: "info", className: "text-accent-ink" },
  success: { icon: "check", className: "text-accent-fg" },
  warning: { icon: "triangle-alert", className: "text-[var(--state-learn)]" },
  action: { icon: "info", className: "text-accent-ink" },
  progress: { icon: "loader-circle", className: "text-ink-3", spin: true },
}

function Glyph({ type }: { type: ToastType }) {
  const glyph = GLYPH[type] ?? GLYPH.info
  return (
    <AppIcon
      name={glyph.icon}
      size={16}
      strokeWidth={type === "success" ? 2.2 : 1.9}
      className={cn(glyph.className, glyph.spin && "animate-spin")}
    />
  )
}

function ToastRow({ toast, paused }: { toast: Toast; paused: boolean }) {
  const t = useT()
  const dismiss = useToastStore((s) => s.dismiss)
  const drainRef = useRef<HTMLSpanElement>(null)
  const [leaving, setLeaving] = useState(false)

  const sticky = toast.durationMs <= 0
  const showsDrain = !sticky && (toast.primary != null || toast.secondary != null)

  useEffect(() => {
    if (sticky) return
    const animation = drainRef.current?.animate([{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], {
      duration: toast.durationMs,
      easing: "linear",
      fill: "forwards",
    })
    if (!animation) return

    // The animation is the clock since a separate timer would keep running while paused.
    animation.finished.then(() => dismiss(toast.id)).catch(() => {})
    return () => animation.cancel()
  }, [toast.id, toast.durationMs, toast.revision, sticky, dismiss])

  useEffect(() => {
    const animation = drainRef.current?.getAnimations()[0]
    if (!animation) return
    if (paused) animation.pause()
    else animation.play()
  }, [paused])

  function close(): void {
    setLeaving(true)
    toast.onDismissed?.()
    window.setTimeout(() => dismiss(toast.id), 180)
  }

  function runAction(action: NonNullable<Toast["primary"]>): void {
    action.onClick()
    if (action.dismissAfter !== false) dismiss(toast.id)
  }

  return (
    // The gap is padding on this row so it collapses with the row instead of jumping.
    <div
      className="grid w-full max-w-[460px] transition-[grid-template-rows,opacity] ease-out"
      style={{
        gridTemplateRows: leaving ? "0fr" : "1fr",
        opacity: leaving ? 0 : 1,
        transitionDuration: "var(--duration-normal)",
      }}
    >
      <div className={cn("min-h-0 pt-2", leaving && "overflow-hidden")}>
        <div
          role="status"
          className={cn(
            "animate-toast-in group/toast pointer-events-auto relative flex items-start gap-2.5",
            "overflow-hidden rounded-pop bg-surface-float py-3 pl-3 pr-2 shadow-pop transition-transform",
            leaving && "scale-[0.97]",
          )}
          style={{ transitionDuration: "var(--duration-normal)" }}
        >
          <span className={cn("grid size-7 shrink-0 place-items-center rounded-full", toast.type === "success" ? "bg-accent" : "bg-frame-hover")}>
            <Glyph type={toast.type} />
          </span>

          <div className="min-w-0 flex-1 self-center py-px">
            <p className="text-[13.5px] font-medium leading-[18px] text-ink">{toast.title}</p>
            {toast.description && <p className="mt-0.5 text-[12.5px] leading-[17px] text-ink-3">{toast.description}</p>}
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            {toast.secondary && (
              <button
                type="button"
                onClick={() => runAction(toast.secondary!)}
                className="h-7 rounded-md px-2.5 text-[12.5px] font-medium text-ink-2 transition-colors hover:bg-frame-hover hover:text-ink"
              >
                {toast.secondary.label}
              </button>
            )}
            {toast.primary && (
              <button
                type="button"
                onClick={() => runAction(toast.primary!)}
                className="h-7 rounded-md bg-frame-hover px-2.5 text-[12.5px] font-medium text-ink transition-colors hover:bg-frame-active"
              >
                {toast.primary.label}
              </button>
            )}
            <button
              type="button"
              onClick={close}
              aria-label={t("Common", "Close")}
              className={cn(
                "grid size-7 place-items-center rounded-md text-ink-3 transition-[opacity,color,background-color]",
                "hover:bg-frame-hover hover:text-ink",
                // Only sticky toasts keep a visible close button.
                sticky ? "opacity-100" : "opacity-0 focus-visible:opacity-100 group-hover/toast:opacity-100",
              )}
            >
              <AppIcon name="x" size={14} strokeWidth={2} />
            </button>
          </div>

          <span
            ref={drainRef}
            aria-hidden
            className={cn(
              "absolute inset-x-0 bottom-0 h-[1.5px] origin-left",
              showsDrain ? "bg-ink/15" : "bg-transparent",
            )}
          />
        </div>
      </div>
    </div>
  )
}

// The stack lives in the canvas region so it never negotiates with the sidebar or title bar.
export function ToastHost() {
  const t = useT()
  const toasts = useToastStore((s) => s.toasts)
  const [held, setHeld] = useState(false)

  if (!toasts.length) return null

  return (
    <div
      // The empty column above the stack must let clicks through to the canvas.
      role="region"
      data-toast-region
      aria-label={t("App", "NotificationsLabel")}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center px-4 pb-4"
      style={{ zIndex: Z_LAYERS.toast }}
    >
      {toasts.map((toast) => (
        <ToastRow key={toast.id} toast={toast} paused={held} />
      ))}
    </div>
  )
}
