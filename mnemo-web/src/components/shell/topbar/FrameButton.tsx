import { type ButtonHTMLAttributes, forwardRef } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Tooltip } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

interface FrameButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> {
  icon: string
  label: string
  chord?: string | null
  pressed?: boolean
  strokeWidth?: number
}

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
