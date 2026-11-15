import { type ButtonHTMLAttributes, forwardRef } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { cn } from "@/lib/utils"

import { DISABLED, FOCUS, PRESS } from "./interaction"

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> {
  icon: string
  iconSize?: number
  /** Accessible label; also the tooltip. */
  label: string
}

/** Quiet square icon button (sidebar collapse, topbar bell, etc.): rests at ink-3, lifts to a chip on hover. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, iconSize = 16, label, className, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-md p-1.5 text-ink-3",
        "transition-[background-color,color,transform] duration-[var(--duration-fast)]",
        "hover:bg-frame-hover hover:text-ink active:bg-frame-active",
        "data-[state=open]:bg-frame-hover data-[state=open]:text-ink",
        FOCUS,
        DISABLED,
        PRESS,
        className,
      )}
      {...props}
    >
      <AppIcon name={icon} size={iconSize} />
    </button>
  )
})
