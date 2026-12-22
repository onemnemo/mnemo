import { useEffect, useRef, type HTMLAttributes, type ReactNode } from "react"
import { createPortal } from "react-dom"

import { AppIcon } from "@/components/icon/AppIcon"
import { DIALOG_WIDTH, DIALOG_XL_STYLE, type DialogSize } from "@/components/ui/dialog-size"
import { isComposingKey } from "@/lib/composing"
import { usePageCover } from "@/lib/modal"
import { holdFocusReturn } from "@/lib/return-focus"
import { cn } from "@/lib/utils"
import { Z_LAYERS } from "@/lib/z-layers"

interface ModalBaseProps {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  eyebrow?: ReactNode
  headerExtra?: ReactNode
  headerRight?: ReactNode
  /** A rule under a one-line header, for a dialog whose body has panes of its own. */
  divided?: boolean
  footer?: ReactNode
  dismissOnBackdrop?: boolean
  onBackdropClick?: () => void
  /** Stays mounted but fades and ignores input while another dialog is open. */
  suspended?: boolean
  /** The caller must then supply a way to close. */
  bare?: boolean
  size?: DialogSize
  maxHeight?: string
  /** For drag and drop on the whole dialog since a body-only target is easy to miss. */
  surface?: HTMLAttributes<HTMLDivElement>
  /** True while something inside answers Escape itself so the dialog leaves the press alone. */
  escapeHandledInside?: () => boolean
  children: ReactNode
  className?: string
}

// A dialog whose footer holds the only way out leaves the close button off.
type ModalCloseControl =
  | {
      closeButton?: true
      closeLabel: string
    }
  | { closeButton: false; closeLabel?: undefined }

type ModalProps = ModalBaseProps & ModalCloseControl

// The trap is paused while a menu opened from inside is up since that portals outside.
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  eyebrow,
  headerExtra,
  headerRight,
  divided = false,
  footer,
  closeButton = true,
  closeLabel,
  dismissOnBackdrop = true,
  onBackdropClick,
  suspended = false,
  bare = false,
  size = "lg",
  maxHeight,
  surface,
  escapeHandledInside,
  children,
  className,
}: ModalProps) {
  const surfaceRef = useRef<HTMLDivElement | null>(null)
  usePageCover(open)

  // Portals lose their open order so the DOM cannot say which dialog is on top. Escape reads this number instead.
  useEffect(() => {
    if (!open) return
    lastOpenOrder += 1
    surfaceRef.current?.setAttribute("data-open-order", String(lastOpenOrder))
  }, [open])

  useEffect(() => {
    if (!open) return
    function onKeyDown(event: KeyboardEvent) {
      if (suspended) return
      if (event.key === "Tab") {
        trapTab(surfaceRef.current, event)
        return
      }

      if (event.key !== "Escape" || isComposingKey(event)) return
      // Runs in the capture phase so without this check the dialog would close under an open layer.
      if (layerOpenOutside(surfaceRef.current)) return
      if (escapeHandledInside?.()) return
      // Stops the press here so a page that also answers Escape does not act on it.
      event.stopPropagation()
      onClose()
    }
    document.addEventListener("keydown", onKeyDown, true)
    return () => document.removeEventListener("keydown", onKeyDown, true)
  }, [open, onClose, suspended, escapeHandledInside])

  // Read on open since focus has moved by the time the dialog closes.
  useEffect(() => {
    if (!open) return
    const surface = surfaceRef.current
    const returnFocus = holdFocusReturn(surface)
    if (surface && !surface.contains(document.activeElement)) (tabbable(surface)[0] ?? surface).focus()
    return returnFocus
  }, [open])

  // The queued dialog host has no trigger. Focus is remembered at suspend and restored on resume.
  const focusedBeforeSuspend = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const surface = surfaceRef.current
    if (!open || !surface) return
    if (suspended) {
      const active = document.activeElement
      focusedBeforeSuspend.current = active instanceof HTMLElement && surface.contains(active) ? active : null
      return
    }
    const remembered = focusedBeforeSuspend.current
    focusedBeforeSuspend.current = null
    if (!remembered) return
    // Runs in a later task. The other dialog has moved focus by then.
    const timer = window.setTimeout(() => {
      if (remembered.isConnected && !surface.contains(document.activeElement)) remembered.focus()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [open, suspended])

  if (!open) return null

  return createPortal(
    <div
      aria-hidden={suspended || undefined}
      className="fixed inset-0 flex items-center justify-center p-8 transition-opacity"
      style={{
        zIndex: Z_LAYERS.modal,
        transitionDuration: "var(--duration-normal)",
        opacity: suspended ? 0 : undefined,
        pointerEvents: suspended ? "none" : undefined,
      }}
    >
      <div
        className="animate-scrim-in absolute inset-0 bg-scrim"
        onClick={dismissOnBackdrop ? (onBackdropClick ?? onClose) : undefined}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-state="open"
        ref={surfaceRef}
        tabIndex={-1}
        style={
          size !== "xl"
            ? { width: DIALOG_WIDTH[size], maxHeight: maxHeight ?? "min(680px, 88vh)" }
            : maxHeight
              ? { ...DIALOG_XL_STYLE, height: undefined, maxHeight }
              : DIALOG_XL_STYLE
        }
        {...surface}
        className={cn(
          "animate-dialog-in relative flex max-w-full flex-col overflow-hidden rounded-dialog bg-surface-float shadow-pop",
          className,
        )}
      >
        {!bare && (
          <header
            className={cn(
              "flex shrink-0 gap-3",
              divided ? "h-[52px] items-center justify-between border-b border-line-soft pl-5 pr-3" : "px-5 pb-3 pt-4",
              !divided && (headerExtra || headerRight ? "items-center" : "items-start justify-between"),
            )}
          >
            <div className={cn("min-w-0", headerExtra && "shrink-0")}>
              {eyebrow && <div className="mb-3">{eyebrow}</div>}
              <h2 className="whitespace-nowrap text-[15px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
              {subtitle && <p className="mt-0.5 truncate text-[12.5px] text-ink-3">{subtitle}</p>}
            </div>
            {headerExtra}
            {(headerExtra || headerRight) && <div className="flex-1" />}
            {headerRight}
            {closeButton && (
              <button
                type="button"
                onClick={onClose}
                aria-label={closeLabel}
                className="grid size-7 shrink-0 place-items-center rounded-md text-ink-3 transition-colors hover:bg-frame-hover hover:text-ink"
                style={{ transitionDuration: "var(--duration-fast)" }}
              >
                <AppIcon name="x" size={16} strokeWidth={1.8} />
              </button>
            )}
          </header>
        )}

        <div className="flex min-h-0 flex-1">{children}</div>

        {footer && (
          <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-line-soft px-5 py-3">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body,
  )
}

// A visible layer counts as open. Radix removes closed menus, and the note editor hides its own. Another dialog counts only if it opened later.
function layerOpenOutside(surface: HTMLElement | null): boolean {
  const layers = document.querySelectorAll<HTMLElement>('[role="dialog"],[role="menu"],[role="listbox"]')
  const own = Number(surface?.dataset.openOrder ?? 0)
  return [...layers].some((layer) => {
    if (surface?.contains(layer) || layer.closest("[data-hidden], [hidden]")) return false
    if (typeof layer.checkVisibility === "function" && !layer.checkVisibility()) return false
    const order = layer.dataset.openOrder
    return order === undefined || Number(order) > own
  })
}

let lastOpenOrder = 0

function tabbable(root: HTMLElement): HTMLElement[] {
  const candidates = root.querySelectorAll<HTMLElement>(
    'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])',
  )
  return [...candidates].filter(
    (element) => !element.hasAttribute("disabled") && element.getAttribute("aria-hidden") !== "true",
  )
}

// Focus outside the dialog is left alone since pulling it back would make a portalled menu unreachable by keyboard.
function trapTab(surface: HTMLElement | null, event: KeyboardEvent): void {
  if (!surface) return
  const active = document.activeElement
  if (!(active instanceof HTMLElement) || !surface.contains(active)) return

  const stops = tabbable(surface)
  if (stops.length === 0) return

  const first = stops[0]
  const last = stops[stops.length - 1]
  if (!event.shiftKey && active === last) {
    event.preventDefault()
    first.focus()
  } else if (event.shiftKey && active === first) {
    event.preventDefault()
    last.focus()
  }
}
