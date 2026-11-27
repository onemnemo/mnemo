import { type ButtonHTMLAttributes, forwardRef } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Tooltip } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

interface FrameButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> {
  icon: string
  /** Accessible label, and the tooltip's text. */
  label: string
  /** A canonical chord drawn as keycaps in the tooltip, for a control with a shortcut. */
  chord?: string | null
  /** Renders as held down, for the controls that toggle something. */
  pressed?: boolean
  strokeWidth?: number
}

/**
 * A control in the window frame.
 *
 * Its own component rather than the shared IconButton because the frame's
 * treatment is deliberately quieter than a module's: larger target, softer
 * corner, and a hover fill that reads against the sidebar rather than the canvas.
 */
export const FrameButton = forwardRef<HTMLButtonElement, FrameButtonProps>(function FrameButton(
  { icon, label, chord, pressed, strokeWidth = 1.7, className, ...props },
  ref,
) {
  return (
    <Tooltip label={label} chord={chord}>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        className={cn(
          "grid size-8 shrink-0 place-items-center self-center rounded-lg transition-colors",
          pressed ? "bg-frame-active text-ink" : "text-ink-2 hover:bg-frame-hover hover:text-ink",
          className,
        )}
        style={{ transitionDuration: "var(--duration-fast)" }}
        {...props}
      >
        <AppIcon name={icon} size={16} strokeWidth={strokeWidth} />
      </button>
    </Tooltip>
  )
})
