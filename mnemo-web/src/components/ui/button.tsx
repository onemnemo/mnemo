import type { ButtonHTMLAttributes, ReactNode, Ref } from "react"
import { Slot } from "radix-ui"

import { cn } from "@/lib/utils"

import { DISABLED, FOCUS, PRESS } from "./interaction"

export type ButtonVariant = "solid" | "outline" | "quiet" | "ghost" | "danger" | "danger-solid"

export type ButtonSize = "sm" | "md" | "lg"

const VARIANTS: Record<ButtonVariant, string> = {
  solid: "bg-solid text-solid-fg hover:bg-solid-hover active:bg-solid-hover",
  outline: "text-ink shadow-[0_0_0_1px_var(--line)] hover:bg-frame-hover active:bg-frame-active",
  quiet: "bg-frame-hover text-ink-2 hover:bg-frame-active hover:text-ink",
  ghost: "text-ink-2 hover:bg-frame-hover hover:text-ink active:bg-frame-active",
  danger: "text-danger hover:bg-danger-wash active:bg-danger-wash",
  "danger-solid": "bg-danger-solid text-danger-solid-fg hover:bg-danger-solid-hover active:bg-danger-solid-hover",
}

const SIZES: Record<ButtonSize, string> = {
  sm: "h-7 gap-1.5 rounded-md px-2.5 text-[13px]",
  md: "h-8 gap-2 rounded-md px-3 text-[14px]",
  lg: "h-10 gap-2 rounded-md px-4 text-[14px]",
}

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: ButtonSize
  icon?: ReactNode
  trailing?: ReactNode
  loading?: boolean
  asChild?: boolean
  ref?: Ref<HTMLButtonElement>
}

export function Button({
  variant = "solid",
  size = "md",
  icon,
  trailing,
  loading = false,
  asChild = false,
  className,
  children,
  onClick,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      type={asChild ? undefined : "button"}
      data-slot="button"
      aria-busy={loading || undefined}
      // Not disabled because focus must stay on the button.
      onClick={loading ? (event) => event.preventDefault() : onClick}
      className={cn(
        "relative inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap",
        "font-semibold tracking-[-0.006em]",
        "transition-[background-color,color,box-shadow,transform] duration-[var(--duration-fast)]",
        "[&_svg]:pointer-events-none [&_svg]:shrink-0",
        FOCUS,
        DISABLED,
        PRESS,
        loading && "cursor-progress",
        SIZES[size],
        VARIANTS[variant],
        className,
      )}
      {...props}
    >
      {/* Slot needs exactly one element child. */}
      {asChild ? (
        children
      ) : (
        <>
          {loading && !icon ? <BusyDot size={size === "lg" ? 16 : 14} overlay /> : null}
          {loading && icon ? <BusyDot size={size === "lg" ? 16 : 14} /> : icon}
          {loading && !icon ? (
            <span className="inline-flex items-center gap-[inherit] opacity-0">
              {children}
              {trailing}
            </span>
          ) : (
            <>
              {children}
              {trailing}
            </>
          )}
        </>
      )}
    </Comp>
  )
}

function BusyDot({ size, overlay }: { size: number; overlay?: boolean }) {
  const spinner = (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className="animate-spin motion-reduce:animate-none" aria-hidden>
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
      <path d="M14 8a6 6 0 0 0-6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
  return overlay ? <span className="absolute inset-0 grid place-items-center">{spinner}</span> : spinner
}
